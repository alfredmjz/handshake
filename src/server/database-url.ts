export function databaseUrl(role: "app" | "api", env: Record<string, string | undefined>, local = false) {
	const value = env["HANDSHAKE_" + role.toUpperCase() + "_DATABASE_URL"];
	if (!value) throw Error("Missing Handshake database URL");
	const url = new URL(value);
	const production = !local && env.VERCEL_ENV === "production";
	if (url.hostname.endsWith(".neon.tech")) {
		const expected = production ? "handshake_" + role : "handshake_dev_" + role;
		if (url.username !== expected) throw Error("Wrong Handshake database role for this environment");
	}
	return value;
}
