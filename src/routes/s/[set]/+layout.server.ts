import { load as get } from '#lib/server/api.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async (event) => {
	const set = await get<any>(event, `/sets/${encodeURIComponent(event.params.set)}`);
	// Remembered so that / reopens this set.
	event.cookies.set('docver_set', set.slug, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 365 });
	return { set };
};
