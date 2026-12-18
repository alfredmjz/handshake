import { SQL } from "bun";
import { databaseUrl } from "../src/server/database-url";

export async function identity(url: string, role: string) {
	const sql = new SQL({ url, prepare: false, connectionTimeout: 10 });
	try {
		const [row] = await sql`select current_user as username, current_setting('neon.branch_id',true) as branch`;
		const ready = await checkAccess(sql, role);
		return { username: String(row.username), branch: String(row.branch), ready };
	} finally {
		await sql.close();
	}
}

// Check access as the deployed login. A grant alone cannot detect a missing row policy.
async function checkAccess(sql: SQL, role: string) {
	if (role === "api") {
		const [row] =
			await sql`select bool_and(coalesce(has_function_privilege(current_user,to_regprocedure(f),'execute'),false)) as ok
 from unnest(array['api.v1_me(text)','api.v1_groups(text)','api.v1_expenses(text,uuid,date)','api.v1_confirmed_expenses(text)']) f`;
		return row.ok === true;
	}
	const [row] = await sql`select bool_and(has_table_privilege(current_user,t,privilege) and
 (not row_security_active(t) or exists(select from pg_policies p where p.schemaname='auth'
 and p.tablename=split_part(t,'.',2) and p.cmd='ALL' and p.permissive='PERMISSIVE'
 and p.qual='true' and coalesce(p.with_check,p.qual)='true'
 and exists(select from unnest(p.roles) r where r='handshake_app' and pg_has_role(current_user,r,'USAGE'))))) as ok
 from unnest(array['auth.users','auth.sessions','auth.codes']) t
 cross join unnest(array['SELECT','INSERT','UPDATE','DELETE']) privilege
 where t<>'auth.users' or privilege<>'DELETE'`;
	return row.ok === true;
}

export async function verifyBranches(env: Record<string, string | undefined>, stage: string, probe = identity) {
	if (!["production", "preview", "development"].includes(stage)) throw Error("Unknown deployment environment");
	const expected = stage === "production" ? "br-holy-pond-am3v85qo" : "br-wispy-hat-amrrdfvv";
	const destination = env.VITE_PHOLIO_ORIGIN;
	if (
		destination &&
		(!URL.canParse(destination) || new URL(destination).origin !== destination || !destination.startsWith("https://"))
	)
		throw Error("VITE_PHOLIO_ORIGIN must be an exact HTTPS origin.");
	for (const role of ["app", "api"] as const) {
		const url = databaseUrl(role, { ...env, VERCEL_ENV: stage });
		const { hostname, username } = new URL(url);
		if (!hostname.endsWith(".neon.tech")) throw Error("Expected a Neon database");
		const actual = await probe(url, role).catch(() => {
			throw Error("Unable to verify Handshake " + role + " connection");
		});
		if (actual.username !== username || actual.branch !== expected)
			throw Error("Unexpected Handshake " + role + " database identity for " + stage);
		if (!actual.ready)
			throw Error(
				role === "api"
					? "Check Handshake spending functions and grants for migrations 022–023."
					: "Check Handshake sign-in table permissions and row policies."
			);
	}
}
if (import.meta.main) {
	await verifyBranches(process.env, process.env.VERCEL_ENV ?? (process.env.VERCEL ? "" : "development"));
	console.log("Both Handshake database identities verified");
}
