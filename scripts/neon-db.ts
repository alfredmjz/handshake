import { readdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const read = (path: string) => readFileSync(path, "utf8");
function run(sql: string) {
	const result = spawnSync("psql", ["-X", "-w", "-qAt", "-v", "ON_ERROR_STOP=1"], {
		input: sql,
		encoding: "utf8",
		maxBuffer: 16e6,
	});
	if (result.error) throw result.error;
	if (result.status !== 0) {
		console.error(result.stderr.slice(-1200));
		process.exit(1);
	}
	return result.stdout;
}
if (process.argv[2] === "install") {
	const migrations = readdirSync("supabase/migrations")
		.filter((f) => f.endsWith(".sql"))
		.sort();
	const sql = migrations
		.map((file) => {
			const source = read("supabase/migrations/" + file);
			const body = !["020_baseline.sql", "021_profile_pictures.sql"].includes(file)
				? source
				: source
						.replace(
							/^.*(?:supabase_vault|supabase_realtime|pg_stat_statements|uuid-ossp|ALTER DEFAULT PRIVILEGES FOR ROLE "postgres"|GRANT USAGE ON SCHEMA "public" TO "postgres").*$/gm,
							""
						)
						.replace(/OWNER TO "?postgres"?/g, "OWNER TO CURRENT_USER")
						.replace(/FOR ROLE postgres/g, "FOR ROLE CURRENT_USER");
			return `SELECT NOT EXISTS(SELECT FROM auth.migrations WHERE name='${file}') AS pending \\gset
\\if :pending
${body}
RESET search_path;
RESET row_security;
RESET check_function_bodies;
INSERT INTO auth.migrations VALUES ('${file}');
\\endif`;
		})
		.join("\n");
	run(
		"BEGIN;\n" +
			read("neon/auth.sql") +
			"\nCREATE TABLE IF NOT EXISTS auth.migrations(name text PRIMARY KEY);\n" +
			sql +
			"\nCOMMIT;"
	);
	console.log("Schema installed");
} else {
	const dir = "supabase/tests/";
	const files = readdirSync(dir).filter((f) => f.endsWith(".test.sql"));
	let failed = false;
	for (const file of files) {
		const sql = read(dir + file)
			.replace(/^\\ir (\S+)/gm, (_, name) => read(dir + name))
			.replace("TO postgres WITH", "TO CURRENT_USER WITH");
		const output = run("SET search_path=public,extensions;\n" + sql);
		const count = output.match(/^ok \d+/gm)?.length ?? 0;
		console.log(file, count);
		if (!count || /^not ok|^# Looks like/m.test(output) || !output.includes("1.." + count)) {
			console.error(
				output
					.split("\n")
					.filter((s) => /^(not ok|#|1\.\.)/.test(s))
					.slice(0, 12)
			);
			failed = true;
		}
	}
	if (failed) process.exit(1);
}
