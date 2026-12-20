import { redirect } from '@sveltejs/kit';
import { env } from '#lib/server/env.js';
import { authorizeURL } from '#lib/server/oidc.js';
import { random, seal } from '#lib/server/session.js';
import type { RequestHandler } from './$types';

// Starts sign-in. state, nonce, the PKCE verifier and where to go back to are kept in
// a short-lived encrypted cookie on /auth.
export const GET: RequestHandler = async ({ url, cookies }) => {
	let next = url.searchParams.get('next') ?? '/';
	if (!next.startsWith('/') || next.startsWith('//')) next = '/';
	const flow = { state: random(), nonce: random(), verifier: random(48), next };
	cookies.set('docver_oidc', await seal(flow, env.SESSION_KEY, 600), {
		path: '/auth',
		httpOnly: true,
		sameSite: 'lax',
		secure: url.protocol === 'https:',
		maxAge: 600
	});
	throw redirect(303, await authorizeURL(env, flow.state, flow.nonce, flow.verifier), { external: [new URL(env.ISSUER).origin] });
};
