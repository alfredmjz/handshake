import { expect, test } from "bun:test";
import { dinnerWorld, get, IDS, TOKENS } from "./dinner";

const path = `/api/v1/groups/${IDS.banff}/expenses`;

test("bill date and category follow the member's share, independent of payments", async () => {
	const { handle, fixture } = await dinnerWorld();
	const bill = fixture.entries.get(IDS.dinner)!;
	bill.category = "food";
	const request = () => handle(get(path + "?month=2026-11", TOKENS.jo));
	expect(await (await request()).json()).toEqual({
		expenses: [{ id: IDS.dinner, description: "Bill", entryDate: "2026-11-04", amountCents: 333, category: "food" }],
	});
	bill.entryDate = "2026-12-01";
	expect(await (await request()).json()).toEqual({ expenses: [] });
	bill.entryDate = "2026-11-30";
	bill.deletedAt = "2026-12-01T00:00:00Z";
	expect(await (await request()).json()).toEqual({ expenses: [] });
});

test("expense requests require one valid month and group access", async () => {
	const { handle } = await dinnerWorld();
	for (const month of ["", "0000-01", "2026-00", "2026-13", "2026-1", "2026-11&month=2026-12"]) {
		expect((await handle(get(path + "?month=" + month))).status).toBe(400);
	}
	expect((await handle(get(path))).status).toBe(400);
	expect((await handle(get(path + "?month=2026-11", null))).status).toBe(401);
	expect((await handle(get(path.replace(IDS.banff, IDS.kims) + "?month=2026-11"))).status).toBe(404);
});
