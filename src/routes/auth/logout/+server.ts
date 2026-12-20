import { redirect } from '@sveltejs/kit';
import { env } from '#lib/server/env.js';
import { clearSession } from '#lib/server/session.js';
import { logoutURL } from '#lib/server/oidc.js';
import type { RequestHandler } from './$types';

// POST only (a form), so a link elsewhere can't sign you out.
export const POST: RequestHandler = async ({ url, cookies }) => {
	clearSession(cookies, url.protocol === 'https:');
	throw redirect(303, await logoutURL(env), { external: [new URL(env.ISSUER).origin] });
};
