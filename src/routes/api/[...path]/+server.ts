import type { RequestHandler } from './$types';
import { apiRaw, enc } from '#lib/server/api.js';

// The browser's way to docver (drafts, uploads, commits from the editor): same-origin
// requests only, forwarded with the session's token. docver decides what is allowed.
const FORWARD = ['content-type', 'if-match', 'if-none-match', 'idempotency-key'];
const BACK = ['content-type', 'etag', 'idempotent-replayed'];

const proxy: RequestHandler = async (event) => {
	const { request, url, params } = event;
	const site = request.headers.get('sec-fetch-site');
	const origin = request.headers.get('origin');
	if ((site && site !== 'same-origin') || (request.method !== 'GET' && origin !== url.origin)) {
		return Response.json({ status: 403, title: 'Forbidden', detail: 'cross-site request' }, { status: 403 });
	}
	if (!params.path.startsWith('v1/')) return Response.json({ status: 404, title: 'Not found' }, { status: 404 });
	const headers = new Headers();
	for (const h of FORWARD) {
		const v = request.headers.get(h);
		if (v) headers.set(h, v);
	}
	const init: RequestInit = { method: request.method, headers };
	if (request.method !== 'GET' && request.method !== 'HEAD') init.body = await request.arrayBuffer();
	const r = await apiRaw(event, '/' + enc(params.path.slice(3)) + url.search, init);
	const out = new Headers({ 'cache-control': 'private, no-store' });
	for (const h of BACK) {
		const v = r.headers.get(h);
		if (v) out.set(h, v);
	}
	return new Response(r.body, { status: r.status, headers: out });
};

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const DELETE = proxy;
export const PATCH = proxy;
