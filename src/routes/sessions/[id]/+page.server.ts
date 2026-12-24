import { ApiError, api, load as get } from '#lib/server/api.js';
import type { PageServerLoad } from './$types';

// One agent session (docver changes/agent-runs.md, 4. Seen in docver-web): its index,
// the beads it worked and what each cost, and, for its owner, the transcript.
export const load: PageServerLoad = async (event) => {
	const id = encodeURIComponent(event.params.id);
	const session = await get<any>(event, `/sessions/${id}`);
	let items: any[] | null = null;
	let why = '';
	if (session.has_transcript) {
		try {
			items = (await api<{ items: any[] }>(event, `/sessions/${id}/transcript`)).items;
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			why = e.status === 404 ? 'Only the person who ran this session can read its transcript.' : e.message;
		}
	} else {
		why = session.index_only
			? 'Its repository uploads the index only (no text): cost and beads, no transcript.'
			: 'No transcript is kept for this session (not uploaded, or more than a year old).';
	}
	return { session, items, why };
};
