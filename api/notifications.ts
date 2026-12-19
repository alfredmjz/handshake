import { SQL } from "bun";
import { databaseUrl } from "../src/server/database-url";
import { dispatch, notificationConfig, verified } from "../src/server/notifications";

let sql: SQL | undefined;
export async function POST(req: Request) {
	const config = notificationConfig(process.env);
	if (!config || !(await verified(req, config))) return new Response(null, { status: 401 });
	sql ??= new SQL({ url: databaseUrl("app", process.env), prepare: false, max: 5, idleTimeout: 20 });
	await dispatch(sql, config);
	return new Response(null, { status: 204 });
}
