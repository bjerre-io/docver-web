import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			// Registered by the root layout, in production builds only, so the dev server
			// and the e2e suite run without one (changes/installable-app.md 2).
			serviceWorker: { register: false }
		})
	],
	test: { include: ['src/**/*.test.ts'], environment: 'node' }
});
