import { expect, test } from "bun:test";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { generateVAPIDKeys } from "web-push";
import { acceptedNudge, deliver, notificationConfig, validEndpoint, verified, wake } from "../src/server/notifications";

const keys = generateVAPIDKeys();
const env = {
	VERCEL_ENV: "production",
	HANDSHAKE_ORIGIN: "https://app.example.test",
	QSTASH_TOKEN: "test",
	QSTASH_CURRENT_SIGNING_KEY: "current",
	QSTASH_NEXT_SIGNING_KEY: "next",
	RESEND_API_KEY: "mail",
	VAPID_PUBLIC_KEY: keys.publicKey,
	VAPID_PRIVATE_KEY: keys.privateKey,
	VAPID_SUBJECT: "mailto:test@example.test",
};
const config = notificationConfig(env)!;
const job = {
	eligible: true,
	group_id: crypto.randomUUID(),
	target_id: crypto.randomUUID(),
	job_id: crypto.randomUUID(),
	attempt: 1,
	email: "test@example.test",
	endpoint: null,
	auth_key: randomBytes(16).toString("base64url"),
	p256dh: generateVAPIDKeys().publicKey,
};

test("only applied nudges wake the dispatcher, with no ledger data", async () => {
	const mutations = [
		{ type: "nudge.send", id: "a" },
		{ type: "payment.record", id: "b" },
	];
	expect(acceptedNudge(mutations, { applied: ["b"] })).toBeFalse();
	expect(acceptedNudge(mutations, { applied: ["a"] })).toBeTrue();
	await wake(config, async (url, init) => {
		expect(url).toBe("https://qstash.upstash.io/v2/publish/https://app.example.test/api/notifications");
		expect(init.body).toBe("{}");
		return new Response();
	});
});
test("preview and unsigned or invalid callbacks are disabled", async () => {
	expect(notificationConfig({ ...env, VERCEL_ENV: "preview" })).toBeNull();
	expect(await verified(new Request(config.callback), config)).toBeFalse();
	expect(await verified(new Request(config.callback, { headers: { "Upstash-Signature": "bad" } }), config)).toBeFalse();
});
test("signed QStash requests match the exact callback and raw body during key rotation", async () => {
	const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
	for (const key of [config.currentSigningKey, config.nextSigningKey]) {
		const payload = encode({
			iss: "Upstash",
			sub: config.callback,
			exp: Math.floor(Date.now() / 1000) + 30,
			body: createHash("sha256").update("{}").digest("base64url"),
		});
		const input = encode({ alg: "HS256", typ: "JWT" }) + "." + payload;
		const signature = input + "." + createHmac("sha256", key).update(input).digest("base64url");
		const request = (body: string) =>
			new Request(config.callback, { method: "POST", body, headers: { "Upstash-Signature": signature } });
		expect(await verified(request("{}"), config)).toBeTrue();
		expect(await verified(request("changed"), config)).toBeFalse();
		expect(await verified(request("{}"), { ...config, callback: config.callback + "/other" })).toBeFalse();
	}
});
test("stale nudges are suppressed and email retries use a stable idempotency key", async () => {
	expect(
		await deliver({ ...job, eligible: false }, config, async () => {
			throw Error("unexpected send");
		})
	).toBe("done");
	for (const attempt of [1, 2]) {
		expect(
			await deliver({ ...job, attempt }, config, async (url, init) => {
				expect(url).toBe("https://api.resend.com/emails");
				expect(new Headers(init.headers).get("Idempotency-Key")).toBe("nudge/" + job.job_id);
				expect(JSON.parse(String(init.body)).text).toContain("/groups/" + job.group_id + "?tab=balances");
				return new Response(null, { status: attempt === 1 ? 429 : 200 });
			})
		).toBe(attempt === 1 ? "retry" : "done");
	}
});
test("push uses an encrypted payload and prunes expired endpoints", async () => {
	const endpoint = "https://fcm.googleapis.com/fcm/send/test";
	for (const status of [201, 410, 503]) {
		const outcome = await deliver({ ...job, email: null, endpoint }, config, async (url, init) => {
			expect(url).toBe(endpoint);
			expect(init.redirect).toBe("error");
			expect(new Headers(init.headers).get("Content-Encoding")).toBe("aes128gcm");
			expect(new TextDecoder().decode(init.body as Uint8Array)).not.toContain(job.group_id);
			return new Response(null, { status });
		});
		expect(outcome).toBe(status === 201 ? "done" : status === 410 ? "expired" : "retry");
	}
});
test("browser subscriptions cannot direct requests to arbitrary servers", () => {
	for (const url of [
		"http://fcm.googleapis.com/send",
		"https://fcm.googleapis.com.example.test",
		"https://127.0.0.1",
		"https://web.push.apple.com:123",
		"invalid",
	])
		expect(validEndpoint(url)).toBeFalse();
	expect(validEndpoint("https://updates.push.services.mozilla.com/wpush/v2/test")).toBeTrue();
});
