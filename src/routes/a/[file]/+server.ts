import { error } from '@sveltejs/kit';
import { env } from '#lib/server/env.js';
import type { RequestHandler } from './$types';

// Images at fixed URLs: /a/<sha256>.<ext>, from R2. Public on purpose (the URL works
// wherever the Markdown goes); the 64-hex name can't be guessed. Never listed.
const NAME = /^[0-9a-f]{64}\.(png|jpg|webp|gif|svg)$/;
const TYPES: Record<string, string> = {
	png: 'image/png',
	jpg: 'image/jpeg',
	webp: 'image/webp',
	gif: 'image/gif',
	svg: 'image/svg+xml'
};

export const GET: RequestHandler = async ({ params, request }) => {
	const m = NAME.exec(params.file);
	if (!m) throw error(404, 'Not found');
	const bucket = env.IMAGES;
	if (!bucket) throw error(503, 'Image storage is not bound');
	const etag = `"${params.file.slice(0, 64)}"`;
	const headers = new Headers({
		'content-type': TYPES[m[1]],
		'cache-control': 'public, max-age=31536000, immutable',
		'x-content-type-options': 'nosniff',
		etag,
		'cross-origin-resource-policy': 'cross-origin'
	});
	if (m[1] === 'svg') headers.set('content-security-policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'");
	if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
	const obj = await bucket.get(params.file);
	if (!obj) throw error(404, 'Not found');
	headers.set('content-length', String(obj.size));
	return new Response(obj.body as unknown as BodyInit, { headers });
};
