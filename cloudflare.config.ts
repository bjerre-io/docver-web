// docver-web on Cloudflare Workers (SvelteKit with @sveltejs/adapter-cloudflare).
// Secrets, set from files in /dev/shm: OIDC_CLIENT_SECRET, SESSION_KEY (base64 of 32 bytes).
// API is a service binding to api-auth: a plain fetch() to a Worker route in the same
// zone is refused (error 1042). IMAGES is read only by this code (served at /a/).
import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "docver-web",
		compatibilityDate: "2026-12-01",
		compatibilityFlags: [
			"nodejs_als",
		],
		workersDev: false,
		previewUrls: false,
		observability: {
			enabled: true,
		},
		domains: [
			"design.bjerre.io",
		],
		env: {
			ISSUER: bindings.text("https://auth.bjerre.io/auth/v1/"),
			OIDC_CLIENT_ID: bindings.text("docver-web"),
			API_BASE: bindings.text("https://api.bjerre.io/docver/api"),
			PUBLIC_URL: bindings.text("https://design.bjerre.io"),
			READ_GROUP: bindings.text("docs"),
			WRITE_GROUP: bindings.text("docs-write"),
			ACCEPT_GROUP: bindings.text("docs-accept"),
			OIDC_CLIENT_SECRET: bindings.secret(),
			SESSION_KEY: bindings.secret(),
			// Local development against a docver dev backend (DOCVER_DEV=1 vite dev); never
			// in a production build.
			...(process.env.DOCVER_DEV === "1"
				? {
						API_DIRECT: bindings.text(process.env.API_DIRECT ?? ""),
						DEV_TOKEN: bindings.text(process.env.DEV_TOKEN ?? ""),
						PUBLIC_URL: bindings.text("http://localhost:5173"),
					}
				: {}),
			IMAGES: bindings.r2({
				name: "docver-assets",
			}),
			API: bindings.worker({
				worker: "api-auth",
			}),
			ASSETS: bindings.assets(),
		},
	},
});
