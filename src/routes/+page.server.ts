import { load as get } from '#lib/server/api.js';
import type { PageServerLoad } from './$types';

// The library: documents across all sets, searchable; changes waiting on me below.
export const load: PageServerLoad = async (event) => {
	const p = event.url.searchParams;
	const q = { q: p.get('q') ?? '', kind: p.get('kind') ?? '', status: p.get('status') ?? '' };
	const qs = new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString();
	const [docs, curated, open] = await Promise.all([
		get<{ docs: any[] }>(event, `/docs?limit=${qs ? 200 : 30}${qs ? '&' + qs : ''}`),
		qs ? Promise.resolve({ docs: [] }) : get<{ docs: any[] }>(event, '/docs?status=curated&limit=20'),
		get<{ changes: any[] }>(event, '/changes')
	]);
	const me = event.locals.user!.username;
	return {
		q,
		searched: !!qs,
		docs: docs.docs,
		curated: curated.docs,
		// Changes waiting for someone: in review or approved, opened by someone else.
		waiting: open.changes.filter((c) => (c.state === 'in_review' || c.state === 'approved') && c.opened_by !== me)
	};
};
