import { error, redirect } from '@sveltejs/kit';
import { ApiError, api } from '#lib/server/api.js';
import type { PageServerLoad } from './$types';

// /lookup/design/142: the set, a list if several, or an offer to create one.
export const load: PageServerLoad = async (event) => {
	const { kind, n } = event.params;
	if (kind !== 'design' && kind !== 'devlog') throw error(404, 'Look up design or devlog numbers');
	const num = Number(n);
	if (!Number.isInteger(num) || num <= 0) throw error(400, 'Not a number');
	let sets: any[] = [];
	try {
		sets = (await api<{ sets: any[] }>(event, `/lookup?${kind}=${num}`)).sets;
	} catch (e) {
		if (!(e instanceof ApiError && e.status === 404)) throw e; // none yet: offer to create one
	}
	if (sets.length === 1) throw redirect(303, `/s/${sets[0].slug}`);
	return { kind, num, sets };
};
