import { SQL } from "bun";
import { databaseUrl } from "../src/server/database-url";

async function identity(url: string) {
	const sql = new SQL({ url, prepare: false, connectionTimeout: 10 });
	try {
		const [row] = await sql`select current_user as username, current_setting('neon.branch_id',true) as branch`;
		return row as { username: string; branch: string };
	} finally {
		await sql.close();
	}
}

export async function verifyBranches(env: Record<string, string | undefined>, stage: string, probe = identity) {
	if (!["production", "preview", "development"].includes(stage)) throw Error("Unknown deployment environment");
	const expected = stage === "production" ? "br-holy-pond-am3v85qo" : "br-wispy-hat-amrrdfvv";
	for (const role of ["app", "api"] as const) {
		const url = databaseUrl(role, { ...env, VERCEL_ENV: stage });
		const { hostname, username } = new URL(url);
		if (!hostname.endsWith(".neon.tech")) throw Error("Expected a Neon database");
		const actual = await probe(url).catch(() => {
			throw Error("Unable to verify Handshake " + role + " connection");
		});
		if (actual.username !== username || actual.branch !== expected)
			throw Error("Unexpected Handshake " + role + " database identity for " + stage);
	}
}
if (import.meta.main) {
	await verifyBranches(process.env, process.env.VERCEL_ENV ?? (process.env.VERCEL ? "" : "development"));
	console.log("Both Handshake database identities verified");
}
