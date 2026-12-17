import assert from "node:assert/strict";
import { SQL } from "bun";
import { createHandler } from "../src/server/handshake";

import { verifyBranches } from "./verify-branches";

const url = process.env.HANDSHAKE_APP_DATABASE_URL!;
if (!url || process.env.HANDSHAKE_TEST_HOST !== new URL(url).hostname)
	throw Error("Set HANDSHAKE_TEST_HOST to your test database host");
if (new URL(url).hostname.endsWith(".neon.tech")) await verifyBranches(process.env, "development");
const sql = new SQL({ url, prepare: false });
let deliveries = 0;
const inbox = new Map<string, { code: string; link?: string }>();
const handle = createHandler(sql, crypto.randomUUID(), async (email, code, link) => {
	deliveries++;
	inbox.set(email, { code, link });
	if (inbox.has(next) && email !== next) throw Error("Simulated lost acknowledgement");
});
let access = "";
async function call(op: string, args = {}, failure = false) {
	const res = await handle(
		new Request("http://localhost", {
			method: "POST",
			headers: { authorization: "Bearer " + access },
			body: JSON.stringify({ op, args }),
		})
	);
	const body = (await res.json()) as any;
	assert.equal(res.ok, !failure, op + " " + body.code);
	return failure ? body.code : body.data;
}
const email = crypto.randomUUID() + "@handshake.test";
const next = "new-" + email;
try {
	assert.equal(await call("pull_changes", { p_cursors: {} }, true), "session_not_found");
	assert.equal(await call("preview_code", { p_code: "!" }, true), "HS404");
	const guest = await call("guest");
	access = guest.access;
	await call("change", { email });
	const pending = await call("change", { email });
	assert.ok(pending.resume && pending.retryAfter > 0 && pending.retryAfter <= 60);
	assert.equal((await call("change", { email: next })).resume, false);
	assert.equal(deliveries, 1);
	await call("confirm", { email, code: "wrong" }, true);
	const member = await call("confirm", { email, code: inbox.get(email)!.code });
	assert.equal(member.id, guest.user.id);
	assert.equal(member.is_anonymous, false);
	await call("name", { name: "Test" });
	await call("change", { email: next }, true);
	await call("confirm", { email: next, code: inbox.get(next)!.code }, true);
	await call("confirm", { email: next, code: inbox.get(next)!.code, current: inbox.get(email)!.code });
	await call("logout");
	await call("me", {}, true);
	await call("send", { email: next });
	const before = deliveries;
	const retry = await call("send", { email: next.toUpperCase() });
	assert.ok(retry.resume && retry.retryAfter > 0 && retry.retryAfter <= 60);
	assert.equal(deliveries, before);
	if (process.argv.includes("--wait-for-resend")) {
		const original = inbox.get(next)!.link;
		await Bun.sleep(60_000);
		await call("send", { email: next });
		assert.equal(deliveries, before + 1);
		assert.notEqual(inbox.get(next)!.link, original);
		await call("verify", { link: original }, true);
		console.log("Resend after one minute passed, previous link rejected");
	}
	const link = inbox.get(next)!.link;
	const active = await call("verify", { link });
	assert.equal(active.user.id, member.id);
	access = active.access;
	await call("verify", { email: next, code: inbox.get(next)!.code }, true);
	assert.deepEqual((await call("push_changes", { p_mutations: [] })).applied, []);
	assert.deepEqual((await call("pull_changes", { p_cursors: {} })).group_ids, []);
	await call("delete_account");
	await call("me", {}, true);
	console.log("Session, guest, email, sync and deletion checks passed");
} finally {
	await sql.close();
}
