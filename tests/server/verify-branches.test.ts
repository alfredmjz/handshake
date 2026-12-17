import { expect, test } from "bun:test";
import { verifyBranches } from "../../scripts/verify-branches";

for (const stage of ["production", "preview", "development"]) {
	test(stage + " checks both branch identities even with matching role names", async () => {
		const prod = stage === "production";
		const url = (role: string) => "postgres://handshake_" + (prod ? "" : "dev_") + role + "@example.neon.tech/db";
		const env = { HANDSHAKE_APP_DATABASE_URL: url("app"), HANDSHAKE_API_DATABASE_URL: url("api") };
		const branch = prod ? "br-holy-pond-am3v85qo" : "br-wispy-hat-amrrdfvv";
		const probe = async (value: string) => ({ username: new URL(value).username, branch });
		await verifyBranches(env, stage, probe);
		for (const role of ["app", "api"])
			await expect(
				verifyBranches(env, stage, async (value) => ({
					...(await probe(value)),
					branch: value === url(role) ? "clone" : branch,
				}))
			).rejects.toThrow("Unexpected Handshake " + role);
		await expect(verifyBranches(env, stage, async () => ({ username: "other", branch }))).rejects.toThrow("identity");
	});
}
