import { fail } from '@sveltejs/kit';
import { ApiError, api, load as get, post } from '#lib/server/api.js';
import type { Actions, PageServerLoad } from './$types';

// Personal tokens (docver changes/agent-runs.md, 4. Transcripts): for the plugin's
// SessionEnd hook, which can't sign in with Rauthy. A token is shown once.
export const load: PageServerLoad = async (event) => {
	const r = await get<{ tokens: any[] }>(event, '/tokens');
	return { tokens: r.tokens };
};

export const actions: Actions = {
	create: async (event) => {
		const name = String((await event.request.formData()).get('name') ?? '').trim();
		try {
			const t = (await post(event, '/tokens', { name })) as { id: number; name: string; token: string };
			return { created: { name: t.name, token: t.token } };
		} catch (e) {
			if (e instanceof ApiError) return fail(e.status, { error: e.message, name });
			throw e;
		}
	},
	revoke: async (event) => {
		const id = Number((await event.request.formData()).get('id'));
		try {
			await api(event, `/tokens/${id}/revoke`, { method: 'POST' });
		} catch (e) {
			if (e instanceof ApiError) return fail(e.status, { error: e.message });
			throw e;
		}
		return { revoked: id };
	}
};
