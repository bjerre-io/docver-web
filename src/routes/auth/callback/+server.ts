import { error, redirect } from '@sveltejs/kit';
import { env } from '#lib/server/env.js';
import { finish, NotAllowed } from '#lib/server/oidc.js';
import { unseal, writeSession } from '#lib/server/session.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const secure = url.protocol === 'https:';
	const raw = cookies.get('docver_oidc');
	cookies.delete('docver_oidc', { path: '/auth', secure });
	const flow = raw ? await unseal<{ state: string; nonce: string; verifier: string; next: string }>(raw, env.SESSION_KEY) : null;
	if (url.searchParams.get('error')) throw error(401, `Sign-in failed: ${url.searchParams.get('error_description') ?? url.searchParams.get('error')}`);
	const code = url.searchParams.get('code');
	if (!flow || !code || url.searchParams.get('state') !== flow.state) {
		throw redirect(303, '/auth/login'); // expired or replayed: start again
	}
	try {
		const s = await finish(env, code, flow.verifier, flow.nonce);
		await writeSession(cookies, env.SESSION_KEY, s, secure);
	} catch (e) {
		if (e instanceof NotAllowed) throw error(403, `Your account isn't in the group "${env.READ_GROUP}" that design docs need.`);
		console.error('sign-in', e);
		throw error(502, 'Sign-in failed. Try again.');
	}
	throw redirect(303, flow.next || '/');
};
