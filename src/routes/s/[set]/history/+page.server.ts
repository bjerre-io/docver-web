import { load as get } from '#lib/server/api.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const ref = event.url.searchParams.get('ref') || 'main';
	const path = event.url.searchParams.get('path') || '';
	const q = new URLSearchParams({ ref, limit: '100' });
	if (path) q.set('path', path);
	const h = await get<any>(event, `/sets/${encodeURIComponent(event.params.set)}/history?${q}`);
	return { ref, path, commits: Array.isArray(h) ? h : (h.commits ?? []) };
};
