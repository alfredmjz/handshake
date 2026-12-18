import { expect, test } from "bun:test";
import { verifyBranches } from "../../scripts/verify-branches";

for (const stage of ["production", "preview", "development"]) {
	test(stage + " checks both branch identities even with matching role names", async () => {
		const prod = stage === "production";
		const url = (role: string) => "postgres://handshake_" + (prod ? "" : "dev_") + role + "@example.neon.tech/db";
		const env = { HANDSHAKE_APP_DATABASE_URL: url("app"), HANDSHAKE_API_DATABASE_URL: url("api") };
		const branch = prod ? "br-holy-pond-am3v85qo" : "br-wispy-hat-amrrdfvv";
		const probe = async (value: string) => ({ username: new URL(value).username, branch, ready: true });
		await verifyBranches(env, stage, probe);
		await expect(
			verifyBranches({ ...env, VITE_PHOLIO_ORIGIN: "https://example.test/path" }, stage, probe)
		).rejects.toThrow("VITE_PHOLIO_ORIGIN");
		for (const failure of ["app", "api"]) {
			await expect(
				verifyBranches(env, stage, async (value, role) => ({ ...(await probe(value)), ready: role !== failure }))
			).rejects.toThrow(failure === "app" ? "row policies" : "spending functions");
		}
		for (const role of ["app", "api"])
			await expect(
				verifyBranches(env, stage, async (value) => ({
					...(await probe(value)),
					branch: value === url(role) ? "clone" : branch,
				}))
			).rejects.toThrow("Unexpected Handshake " + role);
		await expect(verifyBranches(env, stage, async () => ({ username: "other", branch, ready: true }))).rejects.toThrow(
			"identity"
		);
	});
}
