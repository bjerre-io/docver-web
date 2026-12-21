import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { api, ApiError } from '#lib/server/api.js';
import { render } from '#lib/render/index.js';

// A share link: one document, readable and open to comments from anyone with the
// link (docver checks the token; nobody is signed in here).
const NAME = 'guest_name';

export const load: PageServerLoad = async (event) => {
	const t = encodeURIComponent(event.params.token);
	try {
		const [doc, c] = await Promise.all([
			api<{ set_title: string; path: string; title: string; content: string; commit: string; expires_at: string }>(event, `/shared/${t}`),
			api<{ threads: any[] }>(event, `/shared/${t}/comments`)
		]);
		return { doc, html: render(doc.content, { path: doc.path }).html, threads: c.threads, name: event.cookies.get(NAME) ?? '' };
	} catch (e) {
		if (e instanceof ApiError && e.status === 404) error(404, "This link doesn't work: it was revoked, has expired, or is mistyped.");
		throw e;
	}
};

function remember(event: Parameters<Actions['comment']>[0], name: string) {
	event.cookies.set(NAME, name, { path: '/shared', httpOnly: true, sameSite: 'lax', secure: event.url.protocol === 'https:', maxAge: 60 * 60 * 24 * 365 });
}

export const actions: Actions = {
	comment: async (event) => {
		const f = await event.request.formData();
		const name = String(f.get('name') ?? '').trim();
		const body = String(f.get('body') ?? '');
		try {
			await api(event, `/shared/${encodeURIComponent(event.params.token)}/comments`, {
				method: 'POST',
				body: JSON.stringify({ name, body, quote: String(f.get('quote') ?? ''), prefix: String(f.get('prefix') ?? ''), suffix: String(f.get('suffix') ?? ''), commit: String(f.get('commit') ?? '') })
			});
		} catch (e) {
			if (e instanceof ApiError) return fail(e.status, { error: e.message, body });
			throw e;
		}
		remember(event, name);
		return { ok: true };
	},
	reply: async (event) => {
		const f = await event.request.formData();
		const name = String(f.get('name') ?? '').trim();
		const body = String(f.get('body') ?? '');
		const id = Number(f.get('thread'));
		try {
			await api(event, `/shared/${encodeURIComponent(event.params.token)}/comments/${id}/replies`, { method: 'POST', body: JSON.stringify({ name, body }) });
		} catch (e) {
			if (e instanceof ApiError) return fail(e.status, { error: e.message, body, thread: id });
			throw e;
		}
		remember(event, name);
		return { ok: true };
	}
};
