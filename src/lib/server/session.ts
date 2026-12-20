// The session: an encrypted (JWE, dir + A256GCM), HttpOnly cookie that holds the
// user's tokens. No server-side store. Cookies are split in 3.8 KB chunks, since
// Rauthy's access and refresh tokens together come close to one cookie's 4 KB.
import { EncryptJWT, jwtDecrypt, base64url } from 'jose';
import type { Cookies } from '@sveltejs/kit';

export interface User {
	sub: string;
	email: string;
	/** The Forgejo username docver acts as: the email's local part. */
	username: string;
	name: string;
	groups: string[];
	canWrite: boolean;
	canAccept: boolean;
}

export interface Session {
	user: User;
	access: string;
	/** Access token expiry, seconds since the epoch. */
	exp: number;
	refresh?: string;
}

const NAME = 'docver_session';
const CHUNK = 3800;
const MAX_CHUNKS = 4;
const LIFETIME = 60 * 60 * 24 * 30; // the cookie; the refresh token decides really

function keyFrom(b64: string): Uint8Array {
	if (!b64) throw new Error('SESSION_KEY is not set');
	const k = Uint8Array.from(atob(b64.trim()), (c) => c.charCodeAt(0));
	if (k.length !== 32) throw new Error('SESSION_KEY must be 32 bytes, base64');
	return k;
}

export async function seal(data: object, key: string, ttl: number): Promise<string> {
	return new EncryptJWT({ d: data })
		.setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
		.setIssuedAt()
		.setExpirationTime(`${ttl}s`)
		.encrypt(keyFrom(key));
}

export async function unseal<T>(jwe: string, key: string): Promise<T | null> {
	try {
		const { payload } = await jwtDecrypt(jwe, keyFrom(key));
		return (payload.d as T) ?? null;
	} catch {
		return null;
	}
}

const cookieOpts = (secure: boolean) => ({ path: '/', httpOnly: true, sameSite: 'lax' as const, secure });

export async function readSession(cookies: Cookies, key: string): Promise<Session | null> {
	let jwe = '';
	for (let i = 0; i < MAX_CHUNKS; i++) {
		const part = cookies.get(`${NAME}.${i}`);
		if (!part) break;
		jwe += part;
	}
	return jwe ? unseal<Session>(jwe, key) : null;
}

export async function writeSession(cookies: Cookies, key: string, s: Session, secure = true) {
	const jwe = await seal(s, key, LIFETIME);
	const parts = jwe.match(new RegExp(`.{1,${CHUNK}}`, 'g')) ?? [];
	if (parts.length > MAX_CHUNKS) throw new Error('session too large');
	parts.forEach((p, i) => cookies.set(`${NAME}.${i}`, p, { ...cookieOpts(secure), maxAge: LIFETIME }));
	for (let i = parts.length; i < MAX_CHUNKS; i++) {
		if (cookies.get(`${NAME}.${i}`)) cookies.delete(`${NAME}.${i}`, cookieOpts(secure));
	}
}

export function clearSession(cookies: Cookies, secure = true) {
	for (let i = 0; i < MAX_CHUNKS; i++) {
		if (cookies.get(`${NAME}.${i}`)) cookies.delete(`${NAME}.${i}`, cookieOpts(secure));
	}
}

/** Random URL-safe string (state, nonce, PKCE verifier). */
export function random(bytes = 32): string {
	return base64url.encode(crypto.getRandomValues(new Uint8Array(bytes)));
}
