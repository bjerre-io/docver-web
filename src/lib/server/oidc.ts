// Sign-in with Rauthy: authorization code + PKCE, as the confidential client
// docver-web. The app keeps the user's access token and forwards it to docver.
import { createRemoteJWKSet, jwtVerify, base64url, decodeJwt } from 'jose';
import type { Session, User } from './session.js';
import type { AppEnv as Env } from './env.js';

interface Discovery {
	issuer: string;
	authorization_endpoint: string;
	token_endpoint: string;
	jwks_uri: string;
	end_session_endpoint?: string;
}

let discovery: Promise<Discovery> | null = null;
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

export function discover(env: Env): Promise<Discovery> {
	discovery ??= fetch(env.ISSUER.replace(/\/?$/, '/') + '.well-known/openid-configuration').then(async (r) => {
		if (!r.ok) {
			discovery = null;
			throw new Error(`OIDC discovery: ${r.status}`);
		}
		return r.json() as Promise<Discovery>;
	});
	return discovery;
}

export async function challenge(verifier: string): Promise<string> {
	const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
	return base64url.encode(new Uint8Array(h));
}

export function redirectURI(env: Env) {
	return env.PUBLIC_URL.replace(/\/$/, '') + '/auth/callback';
}

export async function authorizeURL(env: Env, state: string, nonce: string, verifier: string) {
	const d = await discover(env);
	const u = new URL(d.authorization_endpoint);
	u.search = new URLSearchParams({
		response_type: 'code',
		client_id: env.OIDC_CLIENT_ID,
		redirect_uri: redirectURI(env),
		scope: 'openid email profile groups',
		state,
		nonce,
		code_challenge: await challenge(verifier),
		code_challenge_method: 'S256'
	}).toString();
	return u.toString();
}

interface TokenResponse {
	access_token: string;
	id_token?: string;
	refresh_token?: string;
	expires_in?: number;
}

async function tokenRequest(env: Env, body: Record<string, string>): Promise<TokenResponse> {
	const d = await discover(env);
	const r = await fetch(d.token_endpoint, {
		method: 'POST',
		headers: {
			'content-type': 'application/x-www-form-urlencoded',
			authorization: 'Basic ' + btoa(`${encodeURIComponent(env.OIDC_CLIENT_ID)}:${encodeURIComponent(env.OIDC_CLIENT_SECRET)}`)
		},
		body: new URLSearchParams(body)
	});
	if (!r.ok) throw new Error(`token endpoint: ${r.status}`);
	return r.json();
}

export class NotAllowed extends Error {}

function userFrom(env: Env, claims: Record<string, unknown>): User {
	const groups = Array.isArray(claims.groups) ? (claims.groups as string[]) : [];
	const email = String(claims.email ?? '');
	if (!groups.includes(env.READ_GROUP)) throw new NotAllowed(`not in the group ${env.READ_GROUP}`);
	return {
		sub: String(claims.sub),
		email,
		username: email.split('@')[0],
		name: String(claims.name ?? claims.preferred_username ?? email),
		groups,
		canWrite: groups.includes(env.WRITE_GROUP),
		canAccept: groups.includes(env.ACCEPT_GROUP)
	};
}

function expiry(t: TokenResponse): number {
	try {
		const exp = decodeJwt(t.access_token).exp;
		if (exp) return exp;
	} catch {
		/* opaque token */
	}
	return Math.floor(Date.now() / 1000) + (t.expires_in ?? 300);
}

/** Exchanges the code and checks the ID token (issuer, audience, nonce, group). */
export async function finish(env: Env, code: string, verifier: string, nonce: string): Promise<Session> {
	const t = await tokenRequest(env, {
		grant_type: 'authorization_code',
		code,
		redirect_uri: redirectURI(env),
		code_verifier: verifier
	});
	if (!t.id_token) throw new Error('no id_token');
	const d = await discover(env);
	jwks ??= createRemoteJWKSet(new URL(d.jwks_uri));
	const { payload } = await jwtVerify(t.id_token, jwks, { issuer: d.issuer, audience: env.OIDC_CLIENT_ID });
	if (payload.nonce !== nonce) throw new Error('nonce mismatch');
	return { user: userFrom(env, payload), access: t.access_token, exp: expiry(t), refresh: t.refresh_token };
}

/** A new access token from the refresh token; the user's groups are read again. */
export async function refresh(env: Env, s: Session): Promise<Session> {
	if (!s.refresh) throw new Error('no refresh token');
	const t = await tokenRequest(env, { grant_type: 'refresh_token', refresh_token: s.refresh });
	let user = s.user;
	if (t.id_token) user = userFrom(env, decodeJwt(t.id_token)); // fresh from the token endpoint over TLS
	return { user, access: t.access_token, exp: expiry(t), refresh: t.refresh_token ?? s.refresh };
}

export async function logoutURL(env: Env): Promise<string> {
	const d = await discover(env);
	if (!d.end_session_endpoint) return env.PUBLIC_URL;
	const u = new URL(d.end_session_endpoint);
	u.searchParams.set('client_id', env.OIDC_CLIENT_ID);
	u.searchParams.set('post_logout_redirect_uri', env.PUBLIC_URL.replace(/\/$/, '') + '/');
	return u.toString();
}
