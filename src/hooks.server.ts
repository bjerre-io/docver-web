import { redirect } from '@sveltejs/kit';
import { env } from '#lib/server/env.js';
import type { Handle } from '@sveltejs/kit/hooks';
import { readSession, writeSession, clearSession } from '#lib/server/session.js';
import { refresh } from '#lib/server/oidc.js';

// Paths that work without signing in: sign-in itself, share links (the token is the
// permission, checked by docver) and the images (public on
// purpose, so the fixed URLs resolve anywhere; see the design).
const open = (p: string) => p.startsWith('/auth/') || p.startsWith('/a/') || p.startsWith('/shared/');

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.user = null;
	event.locals.token = null;
	const path = event.url.pathname;
	const secure = event.url.protocol === 'https:';

	// Development only (vite dev; removed from production builds): sign in with a
	// token from .dev.vars instead of Rauthy.
	if (import.meta.env.DEV && env.DEV_TOKEN && !open(path)) {
		const claims = JSON.parse(atob(env.DEV_TOKEN.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
		const groups: string[] = claims.groups ?? [];
		event.locals.user = {
			sub: claims.sub,
			email: claims.email,
			username: String(claims.email).split('@')[0],
			name: String(claims.email),
			groups,
			canWrite: groups.includes(env.WRITE_GROUP),
			canAccept: groups.includes(env.ACCEPT_GROUP)
		};
		event.locals.token = env.DEV_TOKEN;
	} else if (!open(path)) {
		let s = await readSession(event.cookies, env.SESSION_KEY);
		if (s && s.exp - 60 < Date.now() / 1000) {
			try {
				s = await refresh(env, s);
				await writeSession(event.cookies, env.SESSION_KEY, s, secure);
			} catch {
				s = null;
				clearSession(event.cookies, secure);
			}
		}
		if (!s) {
			if (path.startsWith('/api/')) {
				return Response.json({ status: 401, title: 'Unauthorized', detail: 'sign in again' }, { status: 401 });
			}
			throw redirect(303, '/auth/login?next=' + encodeURIComponent(path + event.url.search));
		}
		event.locals.user = s.user;
		event.locals.token = s.access;
	}

	const res = await resolve(event);
	res.headers.set('x-content-type-options', 'nosniff');
	res.headers.set('referrer-policy', 'same-origin');
	if (!path.startsWith('/a/')) res.headers.set('x-frame-options', 'DENY');
	return res;
};
