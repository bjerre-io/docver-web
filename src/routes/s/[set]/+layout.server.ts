import { load as get } from '#lib/server/api.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async (event) => ({
	set: await get<any>(event, `/sets/${encodeURIComponent(event.params.set)}`)
});
