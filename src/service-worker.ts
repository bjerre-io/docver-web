/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
/// <reference types="@sveltejs/kit" />
// The installed app's service worker (changes/installable-app.md 2): it caches the app
// shell only. Documents, beads and everything else under /api/ and /auth/ always come
// from the network, because a stale document is exactly what live updates exist to
// avoid; offline, navigations get an honest offline page instead.
import { self as sw } from '$app/service-worker';
import { immutable, assets } from '$app/manifest';
import { version } from '$app/env';
const CACHE = `shell-${version}`;
const OFFLINE = '/offline.html';
// The build's hashed files and the static files (icons, manifest, offline page).
// SvelteKit 3 gives them relative to the base ('_app/immutable/...'); requests are absolute.
const abs = (f: { path: string }) => (f.path.startsWith('/') ? f.path : '/' + f.path);
const SHELL = [...immutable.map(abs), ...assets.map(abs).filter((f) => f !== '/robots.txt')];
const shell = new Set(SHELL);

sw.addEventListener('install', (e) => {
	e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
	// No skipWaiting here: a new version waits until the page asks (the "new version
	// ready" bar), so a deploy never swaps code under an open editor.
});

sw.addEventListener('activate', (e) => {
	e.waitUntil(
		caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
	);
});

sw.addEventListener('message', (e) => {
	if (e.data === 'activate') sw.skipWaiting();
});

sw.addEventListener('fetch', (e) => {
	const req = e.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== sw.location.origin) return;
	const p = url.pathname;
	if (p.startsWith('/api/') || p.startsWith('/auth/') || p.startsWith('/a/') || p.startsWith('/shared/')) return;

	if (shell.has(p)) {
		e.respondWith(caches.match(p).then((hit) => hit ?? fetch(req)));
		return;
	}
	if (req.mode === 'navigate') {
		e.respondWith(
			fetch(req).catch(async () => (await caches.match(OFFLINE)) ?? new Response('Offline', { status: 503 }))
		);
	}
	// Anything else (SvelteKit's __data.json, ...) goes to the network untouched.
});
