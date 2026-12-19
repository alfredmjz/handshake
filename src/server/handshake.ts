import { readFileSync } from "node:fs";
import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import { SQL } from "bun";
import { databaseUrl } from "./database-url";
import { acceptedNudge, notificationConfig, preferences, wake } from "./notifications";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const token = () => randomBytes(32).toString("hex");
const digits = () => String(randomInt(100000000)).padStart(8, "0");
type Input = Record<string, string>;
type Mail = (email: string, code: string, link?: string) => Promise<void>;
class Failure extends Error {
	constructor(
		message: string,
		readonly code = "invalid"
	) {
		super(message);
	}
}

async function rpc(tx: SQL, op: string, a: Input) {
	switch (op) {
		case "push_changes":
			return tx`select public.push_changes(${JSON.stringify(a.p_mutations)}::text::jsonb) as value`;
		case "pull_changes":
			return tx`select public.pull_changes(${JSON.stringify(a.p_cursors)}::text::jsonb) as value`;
		case "preview_group":
			return tx`select public.preview_group(${a.p_code}) as value`;
		case "preview_code":
			return tx`select public.preview_code(${a.p_code}) as value`;
		case "return_with_code":
			return tx`select public.return_with_code(${a.p_code}) as value`;
		case "join_with_code":
			return tx`select public.join_with_code(${a.p_code},${a.p_claim_member_id}::uuid,${a.p_display_name},${a.p_personal_code}) as value`;
		case "set_my_picture":
			return tx`select public.set_my_picture(${a.p_picture}) as value`;
		case "connect_pholio":
			return tx`select public.create_api_token('Pholio') as value`;
		case "connections":
			return tx`select public.list_api_tokens() as value`;
		case "disconnect_pholio":
			return tx`select public.revoke_api_token(${a.id}::uuid) as value`;
		case "delete_account":
			if (a.confirmation !== "Delete") throw new Failure("Type Delete to confirm.");
			return tx`select public.delete_account() as value`;
		default:
			throw new Failure("Unknown operation");
	}
}

export function createHandler(
	sql: SQL,
	secret: string,
	mail: Mail,
	local = false,
	notifications: ReturnType<typeof notificationConfig> = null
) {
	if (!secret) throw Error("Missing code secret");
	const digest = (...parts: string[]) => createHmac("sha256", secret).update(JSON.stringify(parts)).digest("hex");
	return async function handle(req: Request) {
		const origin = req.headers.get("origin") ?? "";
		const headers: Record<string, string> = { "Cache-Control": "no-store" };
		if (["capacitor://localhost", "https://localhost"].includes(origin)) {
			headers["Access-Control-Allow-Origin"] = origin;
			headers["Access-Control-Allow-Headers"] = "authorization, content-type";
			headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
		}
		if (req.method === "OPTIONS") return new Response(null, { headers });
		try {
			const { op, args: a = {} } = (await req.json()) as { op: string; args: Input };
			const key = hash(req.headers.get("authorization") ?? "");
			const email = String(a.email ?? "")
				.trim()
				.toLowerCase();
			const result = await sql.begin(async (tx) => {
				const [user] =
					await tx`select u.id,email,is_anonymous,raw_user_meta_data as user_metadata from auth.sessions s join auth.users u on u.id=s.user_id where digest=${key} and expires>now()`;
				async function session(id: string) {
					const access = token();
					await tx`insert into auth.sessions(digest,user_id) values(${hash("Bearer " + access)},${id})`;
					const [account] =
						await tx`select id,email,is_anonymous,raw_user_meta_data as user_metadata from auth.users where id=${id}`;
					return { access, user: account };
				}
				async function login(address: string) {
					const [row] =
						await tx`insert into auth.users(email) values(${address}) on conflict(email) do update set email=excluded.email returning id`;
					return session(row.id);
				}
				if (local && op === "dev" && ["owner@handshake.test", "payee@handshake.test"].includes(email))
					return login(email);
				if (op === "guest") {
					const [row] = await tx`insert into auth.users(is_anonymous) values(true) returning id`;
					return session(row.id);
				}
				if (op === "logout") {
					await tx`delete from auth.sessions where digest=${key}`;
					return null;
				}
				const change = op === "change" || op === "confirm";
				if (!user && !["send", "verify", "preview_group", "preview_code"].includes(op))
					throw new Failure("Sign in again", "session_not_found");
				if (op === "notifications") return preferences(tx, notifications, user, key, a);
				const target = change ? "change:" + user.id : "login:" + email;
				if (op === "send" || op === "change") {
					if (
						!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) ||
						email.length > 254 ||
						(email === user?.email && change)
					)
						throw new Failure("Check your email address");
					const code = digits(),
						current = change && user.email ? digits() : "",
						link = change ? null : token();
					const [sent] =
						await tx`insert into auth.codes(target,email,digest,link,change_for) values(${target},${email},${digest(target, email, code, current)},${link ? hash(link) : null},${change ? user.id : null})
 on conflict(target) do update set email=excluded.email,digest=excluded.digest,link=excluded.link,attempts=0,issued=now() where auth.codes.issued<=now()-interval '60 seconds' returning target`;
					if (!sent) {
						const [pending] =
							await tx`select ceil(extract(epoch from issued + interval '60 seconds' - now()))::int as seconds, email, attempts from auth.codes where target=${target}`;
						return { retryAfter: pending.seconds, resume: pending.email === email && pending.attempts < 5 };
					}
					return async () => {
						await mail(email, code, link ?? undefined);
						if (current) await mail(user.email, current);
					};
				}
				if (op === "verify" || op === "confirm") {
					const [row] =
						a.link && !change
							? await tx`delete from auth.codes where link=${hash(a.link)} and issued>now()-interval '1 hour' and attempts<5 returning email`
							: await tx`delete from auth.codes where target=${target} and digest=${digest(target, email, a.code, change ? (a.current ?? "") : "")} and issued>now()-interval '1 hour' and attempts<5 returning email`;
					if (!row) {
						if (!a.link || change)
							await tx`update auth.codes set attempts=attempts+1 where target=${target} and attempts<5`;
						return new Failure("Invalid or expired code");
					}
					if (!change) return login(row.email);
					await tx`update auth.users set email=${email},is_anonymous=false where id=${user.id}`;
					await tx`delete from auth.sessions where user_id=${user.id} and digest<>${key}`;
					await tx`delete from auth.codes where target in (${"login:" + email},${"login:" + user.email})`;
					user.email = email;
					user.is_anonymous = false;
				}
				if (op === "me")
					await tx`update auth.sessions set expires=now()+interval '90 days' where digest=${key} and expires<now()+interval '60 days'`;
				if (op === "me" || op === "confirm" || op === "name") {
					if (op === "name") {
						const name = String(a.name).trim();
						if (!name || name.length > 60) throw new Failure("Check your name");
						await tx`update auth.users set raw_user_meta_data=jsonb_build_object('display_name',${name}::text) where id=${user.id}`;
						user.user_metadata = { display_name: name };
					}
					if (op !== "confirm") return user;
				}
				if (user) {
					const claims = JSON.stringify({ sub: user.id, is_anonymous: user.is_anonymous, role: "authenticated" });
					await tx`select set_config('request.jwt.claims',${claims},true)`;
					await tx`set local role authenticated`;
				} else await tx`set local role anon`;
				if (op === "confirm") {
					await tx`select public.upgrade_guest()`;
					return user;
				}
				const [row] = await rpc(tx, op, a);
				return row.value ?? null;
			});
			if (result instanceof Failure) throw result;
			if (notifications && op === "push_changes" && acceptedNudge(a.p_mutations, result)) {
				await wake(notifications).catch(() => console.warn("Nudge delivery deferred to the recovery schedule"));
			}
			// Deliver only after the code is committed, outside the database transaction.
			if (typeof result === "function") {
				await result();
				return Response.json({ data: null }, { headers });
			}
			return Response.json({ data: result }, { headers });
		} catch (e) {
			const db = e as { errno?: string; message: string };
			const code = e instanceof Failure ? e.code : (db.errno ?? "server");
			const message =
				e instanceof Failure || String(code).startsWith("HS")
					? db.message
					: code === "23505"
						? "That email is already in use"
						: "Couldn't complete the request";
			return Response.json({ code, message }, { status: 400, headers });
		}
	};
}

export function verificationMailer(
	local: boolean,
	mail: Record<string, string | undefined>,
	post: (url: string, init: RequestInit) => Promise<Response> = fetch
): Mail {
	return async (email, code, link) => {
		const base =
			!local && mail.VERCEL_ENV === "preview"
				? mail.VERCEL_URL
					? "https://" + mail.VERCEL_URL
					: ""
				: (mail.HANDSHAKE_ORIGIN ?? (local ? "http://localhost:5173" : ""));
		const devKey = local && mail.HANDSHAKE_DEV_MAIL_KEY;
		if (devKey && mail.HANDSHAKE_DEV_MAIL_RECIPIENT && email !== mail.HANDSHAKE_DEV_MAIL_RECIPIENT.trim().toLowerCase())
			throw new Failure("This development server only sends codes to its configured test address.");
		const key = devKey || mail.RESEND_API_KEY;
		if (!base || !key) throw new Failure("Email is not configured");
		const text =
			"Your Handshake verification code is " +
			code +
			(link ? "\n\nSign in at " + base + "/sign-in/link?type=email&token_hash=" + link : "");
		const template = link
			? readFileSync("src/server/templates/sign-in-code.html", "utf8")
			: readFileSync("src/server/templates/email-change-code.html", "utf8");
		const html = template
			.replaceAll("{{ .Token }}", code)
			.replaceAll("{{ .TokenHash }}", link ?? "")
			.replaceAll("{{ .SiteURL }}", base);
		const message = {
			method: "POST",
			headers: { "Idempotency-Key": token(), Authorization: "Bearer " + key, "Content-Type": "application/json" },
			body: JSON.stringify({
				from: "Handshake <noreply@handshake-app.ca>",
				to: [email],
				subject: "Your Handshake code",
				text,
				html,
			}),
		};
		const deliver = () =>
			post("https://api.resend.com/emails", { ...message, signal: AbortSignal.timeout(5000) }).catch(() => null);
		let response = await deliver();
		if (!response || response.status >= 500) {
			await new Promise((resolve) => setTimeout(resolve, 300));
			response = await deliver();
		}
		if (!response) throw new Failure("Email delivery is uncertain. Wait a minute before requesting new codes.");
		if (!response.ok) {
			const detail = (await response.json().catch(() => null)) as { message?: string } | null;
			if (response.status === 429) throw new Failure("Too many emails requested. Try again in a minute.");
			if (response.status === 401) throw new Failure("The email service rejected the server's API key.");
			if (response.status === 403 && /testing emails|own email address/i.test(detail?.message ?? ""))
				throw new Failure("The test sender can only email the Resend account owner. Set a verified sender.");
			if (response.status === 403)
				throw new Failure("The email service refused this sender. Check the verified domain.");
			throw new Failure("Couldn't send the email. Try again later.");
		}
	};
}

export function fromEnv(local = false, env: Record<string, string | undefined> = process.env) {
	const url = databaseUrl("app", env, local);
	return createHandler(
		new SQL({ url, prepare: false, max: 5, idleTimeout: 20 }),
		env.HANDSHAKE_CODE_SECRET!,
		verificationMailer(local, env),
		local && env.HANDSHAKE_DEV_ACCOUNTS === "1" && new URL(url).hostname === "127.0.0.1",
		local ? null : notificationConfig(env)
	);
}
