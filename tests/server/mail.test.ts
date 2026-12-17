import { expect, test } from "bun:test";
import { verificationMailer } from "../../src/server/handshake";

const config = {
	HANDSHAKE_DEV_MAIL_KEY: "dev-key",
	RESEND_API_KEY: "server-key",
	HANDSHAKE_FROM: "Handshake <mail@example.test>",
	HANDSHAKE_ORIGIN: "https://example.test",
};
for (const local of [true, false]) {
	test(
		"verification email uses the Handshake sender and " + (local ? "development" : "server") + " credentials",
		async () => {
			const send = verificationMailer(local, config, async (_, init) => {
				expect(new Headers(init.headers).get("authorization")).toBe(local ? "Bearer dev-key" : "Bearer server-key");
				const message = JSON.parse(String(init.body));
				expect(message.from).toBe("Handshake <noreply@handshake-app.ca>");
				expect(message.to).toEqual(["me@example.test"]);
				expect(message.html).toContain("12345678");
				expect(message.html).toContain("https://example.test/sign-in/link?token_hash=token");
				expect(message.html).not.toContain("{{");
				return Response.json({ id: "sent" });
			});
			await send("me@example.test", "12345678", "token");
		}
	);
}
for (const [status, message, expected] of [
	[403, "You can only send testing emails to your own email address", "test sender"],
	[403, "domain is not verified", "verified domain"],
	[401, "invalid key", "API key"],
	[429, "rate limit", "Too many"],
] as const) {
	test("explains email rejection: " + expected, async () => {
		const send = verificationMailer(true, config, async () => Response.json({ message }, { status }));
		await expect(send("me@example.test", "12345678")).rejects.toThrow(expected);
	});
}
test("uses the Handshake sender without a local override", async () => {
	const send = verificationMailer(true, { RESEND_API_KEY: "test" }, async (_, init) => {
		expect(JSON.parse(String(init.body)).from).toBe("Handshake <noreply@handshake-app.ca>");
		return Response.json({ id: "sent" });
	});
	await send("me@example.test", "12345678");
});

test("preview links return to the sending deployment even with a configured production origin", async () => {
	const send = verificationMailer(
		false,
		{ ...config, VERCEL_ENV: "preview", VERCEL_URL: "handshake-example.vercel.app" },
		async (_, init) => {
			const message = JSON.parse(String(init.body));
			expect(message.html).toContain("https://handshake-example.vercel.app/sign-in/link?");
			expect(message.text).not.toContain(config.HANDSHAKE_ORIGIN);
			return Response.json({ id: "sent" });
		}
	);
	await send("me@example.test", "12345678", "token");
});

test("only retries the failed recipient with the same delivery key and message", async () => {
	const requests: RequestInit[] = [];
	const send = verificationMailer(false, config, async (_, init) => {
		requests.push(init);
		return new Response(null, { status: requests.length === 2 ? 503 : 200 });
	});
	await send("new@example.test", "12345678");
	await send("old@example.test", "87654321");
	expect(requests).toHaveLength(3);
	const keys = requests.map((r) => new Headers(r.headers).get("Idempotency-Key"));
	expect(keys[1]).toBeTruthy();
	expect(keys[0]).not.toBe(keys[1]);
	expect(keys[1]).toBe(keys[2]);
	expect(requests[1].body).toBe(requests[2].body);
});
test("limits retries when delivery cannot be confirmed", async () => {
	let attempts = 0;
	const send = verificationMailer(false, config, async () => {
		attempts++;
		throw Error("offline");
	});
	await expect(send("me@example.test", "12345678")).rejects.toThrow("uncertain");
	expect(attempts).toBe(2);
});
