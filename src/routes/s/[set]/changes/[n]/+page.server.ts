import { fail, redirect } from '@sveltejs/kit';
import { ApiError, load as get, post, enc } from '#lib/server/api.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const s = encodeURIComponent(event.params.set);
	const change = await get<any>(event, `/sets/${s}/changes/${Number(event.params.n)}`);
	const open = !['accepted', 'abandoned'].includes(change.state);
	// What the change does to main; "since round k" compares that round's tag to the head.
	const since = event.url.searchParams.get('since');
	const base = since ?? 'main';
	let cmp: any = null;
	if (open) {
		cmp = await get<any>(event, `/sets/${s}/compare/${enc(base)}...${enc(change.branch)}`).catch(() => null);
	} else if (change.state === 'accepted') {
		// The acceptance before this one on main (docver refuses ~ in refs).
		const tag = `accepted/${change.number}`;
		const { events } = await get<{ events: any[] }>(event, `/sets/${s}/timeline`);
		const accepted = events.filter((e) => e.tag.startsWith('accepted/')).sort((a, b) => a.at.localeCompare(b.at));
		const i = accepted.findIndex((e) => e.tag === tag);
		if (i > 0) cmp = await get<any>(event, `/sets/${s}/compare/${enc(accepted[i - 1].tag)}...${enc(tag)}`).catch(() => null);
	}
	return { change, cmp, since };
};

async function act(event: Parameters<Actions[string]>[0], path: string, body: unknown) {
	try {
		return { ok: true as const, value: await post(event, `/sets/${encodeURIComponent(event.params.set)}/changes/${Number(event.params.n)}${path}`, body) };
	} catch (e) {
		if (e instanceof ApiError) return { ok: false as const, res: fail(e.status, { error: e.message }) };
		throw e;
	}
}

export const actions: Actions = {
	round: async (event) => {
		const f = await event.request.formData();
		const r = await act(event, '/rounds', { note: String(f.get('note') ?? '') });
		return r.ok ? { done: 'Submitted a review round.' } : r.res;
	},
	review: async (event) => {
		const f = await event.request.formData();
		const r = await act(event, '/reviews', {
			verdict: String(f.get('verdict')),
			body: String(f.get('body') ?? ''),
			head_sha: String(f.get('head_sha'))
		});
		return r.ok ? { done: 'Review recorded.' } : r.res;
	},
	comment: async (event) => {
		const f = await event.request.formData();
		const r = await act(event, '/comments', {
			path: String(f.get('path')),
			line: Number(f.get('line')),
			body: String(f.get('body') ?? '')
		});
		return r.ok ? { done: 'Comment posted.' } : r.res;
	},
	accept: async (event) => {
		const f = await event.request.formData();
		const r = await act(event, '/accept', { head_sha: String(f.get('head_sha')), message: String(f.get('message') ?? '') || undefined });
		if (!r.ok) return r.res;
		throw redirect(303, `/s/${event.params.set}/changes/${event.params.n}?accepted=1`);
	},
	abandon: async (event) => {
		const f = await event.request.formData();
		const r = await act(event, '/abandon', { reason: String(f.get('reason') ?? '') });
		return r.ok ? { done: 'Abandoned. The branch stays.' } : r.res;
	}
};
