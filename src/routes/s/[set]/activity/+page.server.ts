import { fail, redirect } from '@sveltejs/kit';
import { ApiError, load as get, post } from '#lib/server/api.js';
import { editURL } from '#lib/format.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const s = encodeURIComponent(event.params.set);
	const [timeline, branches, changes, tree, docs] = await Promise.all([
		get<{ events: any[] }>(event, `/sets/${s}/timeline`),
		get<{ branches: any[] }>(event, `/sets/${s}/branches`),
		get<{ changes: any[] }>(event, `/sets/${s}/changes`),
		get<any>(event, `/sets/${s}/tree?ref=main`),
		get<{ docs: any[] }>(event, `/docs?set=${s}&limit=500`)
	]);
	return { timeline: timeline.events, branches: branches.branches, changes: changes.changes, tree, library: docs.docs };
};

async function act<T>(fn: () => Promise<T>) {
	try {
		return { ok: true as const, value: await fn() };
	} catch (e) {
		if (e instanceof ApiError) return { ok: false as const, status: e.status, error: e.message };
		throw e;
	}
}

export const actions: Actions = {
	branch: async (event) => {
		const f = await event.request.formData();
		const type = String(f.get('type'));
		const slug = String(f.get('slug') ?? '').trim();
		const title = String(f.get('title') ?? '').trim();
		const r = await act(() =>
			post(event, `/sets/${encodeURIComponent(event.params.set)}/branches`, { type, slug, ...(title ? { title } : {}) })
		);
		if (!r.ok) return fail(r.status, { form: 'branch', error: r.error });
		throw redirect(303, editURL(event.params.set, (r.value as any).branch.name));
	},
	stage: async (event) => {
		const f = await event.request.formData();
		const r = await act(() =>
			post(event, `/sets/${encodeURIComponent(event.params.set)}/stages`, {
				stage: String(f.get('stage')),
				commit: String(f.get('commit')),
				note: String(f.get('note') ?? '')
			})
		);
		if (!r.ok) return fail(r.status, { form: 'stage', error: r.error });
		return { form: 'stage', done: `Tagged ${String(f.get('stage'))}.` };
	}
};
