import type { SQL } from "bun";
import { Receiver } from "@upstash/qstash";
import { generateRequestDetails } from "web-push";

type Env = Record<string, string | undefined>;
type Post = (url: string, init: RequestInit) => Promise<Response>;

export function notificationConfig(env: Env) {
	if (
		env.VERCEL_ENV !== "production" ||
		!env.QSTASH_TOKEN ||
		!env.QSTASH_CURRENT_SIGNING_KEY ||
		!env.QSTASH_NEXT_SIGNING_KEY ||
		!env.HANDSHAKE_ORIGIN?.startsWith("https://")
	)
		return null;
	if (!URL.canParse(env.HANDSHAKE_ORIGIN)) return null;
	const origin = new URL(env.HANDSHAKE_ORIGIN).origin;
	return {
		origin,
		callback: origin + "/api/notifications",
		token: env.QSTASH_TOKEN,
		base: env.QSTASH_URL?.replace(/\/$/, "") || "https://qstash.upstash.io",
		currentSigningKey: env.QSTASH_CURRENT_SIGNING_KEY,
		nextSigningKey: env.QSTASH_NEXT_SIGNING_KEY,
		resend: env.RESEND_API_KEY,
		vapid:
			env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT
				? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT }
				: null,
	};
}
type Config = NonNullable<ReturnType<typeof notificationConfig>>;

// The browser supplies this URL. Only post to known push services, never follow redirects.
export function validEndpoint(value: string) {
	if (typeof value !== "string" || value.length > 2048 || !URL.canParse(value)) return false;
	const u = new URL(value);
	return (
		u.protocol === "https:" &&
		!u.port &&
		!u.username &&
		!u.password &&
		!u.hash &&
		(["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(u.hostname) ||
			u.hostname.endsWith(".notify.windows.com") ||
			u.hostname.endsWith(".push.apple.com"))
	);
}

export async function preferences(
	tx: SQL,
	config: Config | null,
	user: { id: string; email: string | null },
	digest: string,
	args: Record<string, string>
) {
	if (!config) return { email: false, emailAvailable: false, publicKey: null, target: null };
	switch (args.action) {
		case "email-on":
			if (!user.email || !config.resend) throw Error("Unavailable");
			await tx`insert into auth.nudge_targets(user_id) values(${user.id}) on conflict do nothing`;
			break;
		case "email-off":
			await tx`delete from auth.nudge_targets where user_id=${user.id} and session_digest is null`;
			break;
		case "push-on": {
			const { endpoint, p256dh, auth } = args;
			if (!config.vapid || !validEndpoint(endpoint) || !/^[\w-]{87}$/.test(p256dh) || !/^[\w-]{22}$/.test(auth))
				throw Error("Invalid subscription");
			await tx`delete from auth.nudge_targets where session_digest=${digest} or endpoint=${endpoint}`;
			await tx`insert into auth.nudge_targets(user_id,session_digest,endpoint,p256dh,auth_key) values(${user.id},${digest},${endpoint},${p256dh},${auth})`;
			break;
		}
		case "push-off":
			await tx`delete from auth.nudge_targets where session_digest=${digest}`;
			break;
	}
	const [row] =
		await tx`select exists(select from auth.nudge_targets where user_id=${user.id} and session_digest is null) as email,
 (select id from auth.nudge_targets where session_digest=${digest} and endpoint=${args.endpoint ?? null}) as target`;
	return { ...row, emailAvailable: !!config.resend && !!user.email, publicKey: config.vapid?.publicKey ?? null };
}

export function acceptedNudge(mutations: unknown, result: unknown) {
	const applied = (result as { applied?: unknown })?.applied;
	return (
		Array.isArray(mutations) &&
		Array.isArray(applied) &&
		mutations.some((m) => m?.type === "nudge.send" && applied.includes(m.id))
	);
}

// No account or group data leaves the server in a queue message.
export async function wake(config: Config, post: Post = fetch) {
	const response = await post(config.base + "/v2/publish/" + config.callback, {
		method: "POST",
		headers: { Authorization: "Bearer " + config.token, "Upstash-Retries": "3", "Content-Type": "application/json" },
		body: "{}",
		redirect: "error",
		signal: AbortSignal.timeout(2000),
	});
	if (!response.ok) throw Error("Queue unavailable");
}

type Job = {
	job_id: string;
	attempt: number;
	target_id: string;
	group_id: string;
	email: string | null;
	endpoint: string | null;
	p256dh: string;
	auth_key: string;
	eligible: boolean;
};

export async function deliver(job: Job, config: Config, post: Post = fetch) {
	if (!job.eligible) return "done";
	const path = "/groups/" + job.group_id + "?tab=balances";
	const options: RequestInit = { method: "POST", redirect: "error", signal: AbortSignal.timeout(6000) };
	let response: Response;
	if (job.endpoint) {
		if (!validEndpoint(job.endpoint)) return "expired";
		if (!config.vapid) return "retry";
		const details = generateRequestDetails(
			{ endpoint: job.endpoint, keys: { p256dh: job.p256dh, auth: job.auth_key } },
			JSON.stringify({ group: job.group_id, tag: job.job_id, target: job.target_id }),
			{ TTL: 3600, topic: job.job_id.replaceAll("-", ""), vapidDetails: config.vapid }
		);
		response = await post(job.endpoint, {
			...options,
			headers: Object.fromEntries(Object.entries(details.headers).map(([k, v]) => [k, String(v)])),
			body: new Uint8Array(details.body),
		});
		if ([404, 410].includes(response.status)) return "expired";
	} else {
		if (!config.resend || !job.email) return "retry";
		response = await post("https://api.resend.com/emails", {
			...options,
			headers: {
				Authorization: "Bearer " + config.resend,
				"Content-Type": "application/json",
				"Idempotency-Key": "nudge/" + job.job_id,
			},
			body: JSON.stringify({
				from: "Handshake <noreply@handshake-app.ca>",
				to: [job.email],
				subject: "You received a nudge in Handshake",
				text:
					"Someone sent you a nudge. View your balance at " +
					config.origin +
					path +
					"\n\nManage nudge emails at " +
					config.origin +
					"/settings",
			}),
		});
	}
	return response.ok ? "done" : "retry";
}

export async function dispatch(sql: SQL, config: Config, post: Post = fetch) {
	const jobs = await sql<Job[]>`select * from auth.claim_nudges()`;
	await Promise.all(
		jobs.map(async (job) => {
			const outcome = await deliver(job, config, post).catch(() => "retry");
			if (outcome === "expired") await sql`delete from auth.nudge_targets where id=${job.target_id}`;
			else if (outcome === "retry" && job.attempt < 8) {
				await sql`update auth.nudge_jobs set due_at=now()+make_interval(secs=>${Math.min(3600, 30 * 2 ** job.attempt)}::int)
 where id=${job.job_id} and attempts=${job.attempt}`;
			} else {
				if (outcome === "retry") console.warn("Nudge delivery exhausted retries");
				await sql`delete from auth.nudge_jobs where id=${job.job_id} and attempts=${job.attempt}`;
			}
		})
	);
}

export async function verified(req: Request, config: Config) {
	const signature = req.headers.get("Upstash-Signature");
	if (!signature) return false;
	const receiver = new Receiver({ currentSigningKey: config.currentSigningKey, nextSigningKey: config.nextSigningKey });
	return receiver.verify({ signature, body: await req.text(), url: config.callback }).catch(() => false);
}
