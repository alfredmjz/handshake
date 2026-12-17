import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { parseEnv } from "node:util";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
	plugins: [
		react(),
		{
			name: "handshake-api",
			async configureServer(server) {
				const env = loadEnv(server.config.mode, server.config.envDir, [
					"HANDSHAKE_APP_DATABASE_URL",
					"HANDSHAKE_CODE_SECRET",
					"HANDSHAKE_FROM",
					"HANDSHAKE_DEV_MAIL_",
					"RESEND_API_KEY",
				]);
				// Bun retains the initial environment across Vite restarts. Read edited server settings from disk.
				const path = server.config.envDir + "/.env.local";
				if (existsSync(path)) {
					const local = parseEnv(readFileSync(path, "utf8"));
					for (const key of [
						"HANDSHAKE_APP_DATABASE_URL",
						"HANDSHAKE_CODE_SECRET",
						"HANDSHAKE_FROM",
						"RESEND_API_KEY",
						"HANDSHAKE_DEV_MAIL_KEY",
						"HANDSHAKE_DEV_MAIL_RECIPIENT",
					]) {
						if (local[key] !== undefined) env[key] = local[key];
					}
				}
				const { fromEnv } = await import("./src/server/handshake");
				let handler: ReturnType<typeof fromEnv>;
				server.middlewares.use("/api/handshake", async (req, res, next) => {
					try {
						handler ??= fromEnv(true, { ...process.env, ...env });
						const chunks: Buffer[] = [];
						for await (const chunk of req) chunks.push(chunk);
						const response = await handler(
							new Request("http://localhost/api/handshake", {
								method: "POST",
								headers: { authorization: req.headers.authorization ?? "" },
								body: Buffer.concat(chunks),
							})
						);
						res.writeHead(response.status, Object.fromEntries(response.headers));
						res.end(await response.text());
					} catch (e) {
						next(e);
					}
				});
			},
		},
		// Caches the app shell so the web version opens with no connection. The native app bundles the
		// same build, so it never needs the network to start.
		VitePWA({
			registerType: "autoUpdate",
			includeAssets: ["favicon.svg"],
			manifest: {
				name: "Handshake",
				short_name: "Handshake",
				description: "Track who owes who in your friend group and plan trips together.",
				theme_color: "#f8f7f4",
				background_color: "#f8f7f4",
				display: "standalone",
				icons: [{ src: "favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
			},
			workbox: {
				navigateFallback: "/index.html",
				// The API is served by the Vercel function, never by the app shell. The sign-in email's link
				// (EMAIL_LINK_PATH) loads the newest app from the network, not a shell cached before a deploy.
				navigateFallbackDenylist: [/^\/api\//, /^\/+sign-in\/+link/],
				globPatterns: ["**/*.{js,css,html,svg,woff2}"],
			},
		}),
	],
	resolve: {
		alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
	},
	server: { port: 5173, strictPort: true },
});
