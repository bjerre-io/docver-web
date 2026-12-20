// Calls to docver's JSON API as the signed-in user. In production through the service
// binding to api-auth (same-zone fetch to a route isn't allowed); in development to
// API_DIRECT.
import { error, type RequestEvent } from '@sveltejs/kit';
import { env } from '#lib/server/env.js';

export class ApiError extends Error {
	constructor(
		public status: number,
		public problem: Record<string, unknown>
	) {
		super(String(problem.detail ?? problem.title ?? `docver: ${status}`));
	}
}

export async function apiRaw(event: RequestEvent, path: string, init: RequestInit = {}): Promise<Response> {
	const headers = new Headers(init.headers);
	if (event.locals.token) headers.set('authorization', `Bearer ${event.locals.token}`);
	if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
	if (init.method && init.method !== 'GET' && !headers.has('idempotency-key')) {
		headers.set('idempotency-key', crypto.randomUUID());
	}
	if (env.API_DIRECT) return fetch(env.API_DIRECT.replace(/\/$/, '') + '/v1' + path, { ...init, headers });
	if (!env.API) throw error(500, 'the API service binding is missing');
	const req = new Request(env.API_BASE.replace(/\/$/, '') + '/v1' + path, { ...init, headers });
	return (await env.API.fetch(req as any)) as unknown as Response;
}

/** JSON call; a problem response becomes ApiError. */
export async function api<T = any>(event: RequestEvent, path: string, init: RequestInit = {}): Promise<T> {
	const r = await apiRaw(event, path, init);
	const text = await r.text();
	let body: any = null;
	try {
		body = text ? JSON.parse(text) : null;
	} catch {
		body = { detail: text.slice(0, 300) };
	}
	if (!r.ok) throw new ApiError(r.status, body ?? {});
	return body as T;
}

/** For load functions: an API failure becomes the page's error. */
export async function load<T = any>(event: RequestEvent, path: string): Promise<T> {
	try {
		return await api<T>(event, path);
	} catch (e) {
		if (e instanceof ApiError) throw error(e.status, e.message);
		throw e;
	}
}

export function post(event: RequestEvent, path: string, body: unknown, method = 'POST') {
	return api(event, path, { method, body: JSON.stringify(body) });
}

/** Path segment encoding that keeps / (refs and file paths have slashes). */
export const enc = (s: string) => s.split('/').map(encodeURIComponent).join('/');
