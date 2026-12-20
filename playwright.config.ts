// End-to-end tests of the editor against a docver dev backend and `vite dev`
// (see README: Development). Chromium comes from CHROMIUM, e.g. nixpkgs#chromium.
import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: 'e2e',
	timeout: 120_000,
	workers: 1,
	use: {
		baseURL: process.env.BASE_URL ?? 'http://localhost:5173',
		launchOptions: { executablePath: process.env.CHROMIUM || undefined },
		permissions: ['clipboard-read', 'clipboard-write'],
		trace: 'retain-on-failure'
	}
});
