import { expect, spyOn, test } from "bun:test";
import { syncOnce } from "@/lib/sync/engine";
import { neonTransport } from "@/lib/sync/neon-transport";
import { call, TransportError } from "@/lib/backend";

test("the transport distinguishes a lost connection, malformed responses and server refusals", async () => {
	const request = spyOn(globalThis, "fetch");
	try {
		request.mockRejectedValueOnce(new TypeError("Offline"));
		await expect(call("me")).rejects.toMatchObject({ code: "network" });
		for (const response of [new Response("<html>Unavailable</html>", { status: 502 }), Response.json({})]) {
			request.mockResolvedValueOnce(response);
			await expect(call("me")).rejects.toMatchObject({ code: "server" });
		}
		request.mockResolvedValueOnce(Response.json({ code: "HS404", message: "Expired" }, { status: 400 }));
		await expect(call("me")).rejects.toEqual(new TransportError("HS404", "Expired"));
		request.mockResolvedValueOnce(Response.json({ data: null }));
		await expect(call("logout")).resolves.toBeNull();
	} finally {
		request.mockRestore();
	}
});

test("a switch during the first push stops the remaining batches and preserves the queue", async () => {
	const request = spyOn(globalThis, "fetch");
	const abort = new AbortController();
	let active = true;
	try {
		const answer = Promise.withResolvers<Response>();
		request.mockReturnValueOnce(answer.promise);
		const queue = Array.from({ length: 51 }, (_, i) => ({
			type: "group.rename" as const,
			groupId: "g",
			name: "Trip",
			id: String(i),
			at: "2026-12-17T12:00:00Z",
		}));
		const run = syncOnce(
			{
				pendingMutations: async () => queue,
				removeMutations: async () => {
					throw Error("late removal");
				},
				cursors: async () => ({}),
				applyPull: async () => {
					throw Error("late pull");
				},
			},
			neonTransport("account-a", abort.signal, () => active)
		);
		await Promise.resolve();
		expect(new Headers(request.mock.calls[0][1]?.headers).get("authorization")).toBe("Bearer account-a");
		active = false;
		answer.resolve(Response.json({ data: { applied: ["0"], rejected: [] } }));
		await expect(run).rejects.toThrow("Sync stopped");
		expect(request).toHaveBeenCalledTimes(1);
	} finally {
		request.mockRestore();
	}
});

test("a delayed pull is ignored after cancellation even if fetch still resolves", async () => {
	const request = spyOn(globalThis, "fetch");
	const abort = new AbortController();
	try {
		const answer = Promise.withResolvers<Response>();
		request.mockReturnValueOnce(answer.promise);
		const pull = neonTransport("account-a", abort.signal, () => true).pull({});
		expect(request.mock.calls[0][1]?.signal).toBe(abort.signal);
		abort.abort();
		answer.resolve(Response.json({ data: { group_ids: [], changes: [] } }));
		await expect(pull).rejects.toThrow("Sync stopped");
	} finally {
		request.mockRestore();
	}
});
