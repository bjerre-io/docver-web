import { error } from '@sveltejs/kit';
import { load as get, enc } from '#lib/server/api.js';
import type { PageServerLoad } from './$types';

// /s/<set>/compare?base=review/7.1&head=review/7.2
export const load: PageServerLoad = async (event) => {
	const base = event.url.searchParams.get('base');
	const head = event.url.searchParams.get('head');
	if (!base || !head) throw error(400, 'compare needs base and head');
	const c = await get<any>(event, `/sets/${encodeURIComponent(event.params.set)}/compare/${enc(base)}...${enc(head)}`);
	return { cmp: c };
};
