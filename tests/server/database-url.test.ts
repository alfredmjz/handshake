import { test, expect } from "bun:test";
import { databaseUrl } from "../../src/server/database-url";
for (const role of ["app", "api"] as const) {
	for (const stage of ["production", "preview", "development", undefined]) {
		test(role + " connection isolation in " + (stage ?? "local"), () => {
			const read = (prefix: string) =>
				databaseUrl(role, {
					VERCEL_ENV: stage,
					["HANDSHAKE_" + role.toUpperCase() + "_DATABASE_URL"]:
						"postgresql://handshake_" + prefix + role + "@ep-example.neon.tech/db",
				});
			const prod = stage === "production";
			expect(() => read(prod ? "dev_" : "")).toThrow("Wrong Handshake database role");
			expect(read(prod ? "" : "dev_")).toContain("ep-example");
		});
	}
}
