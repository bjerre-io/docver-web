import { load as get } from '#lib/server/api.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const q = new URLSearchParams();
	for (const k of ['q', 'kind', 'stage', 'design', 'devlog', 'cursor']) {
		const v = event.url.searchParams.get(k);
		if (v) q.set(k, v);
	}
	q.set('limit', '50');
	const page = await get<{ sets: any[]; next_cursor?: string }>(event, `/sets?${q}`);
	return { ...page, filter: Object.fromEntries(event.url.searchParams) };
};
