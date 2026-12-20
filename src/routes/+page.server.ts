import { load as get } from '#lib/server/api.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const [mine, open, sets] = await Promise.all([
		get<{ changes: any[] }>(event, '/changes?mine=true'),
		get<{ changes: any[] }>(event, '/changes'),
		get<{ sets: any[] }>(event, '/sets?limit=15')
	]);
	const me = event.locals.user!.username;
	return {
		mine: mine.changes,
		// Waiting for someone: in review or approved, opened by someone else.
		waiting: open.changes.filter((c) => (c.state === 'in_review' || c.state === 'approved') && c.opened_by !== me),
		sets: sets.sets
	};
};
