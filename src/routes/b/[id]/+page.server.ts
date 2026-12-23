import { error, redirect } from '@sveltejs/kit';
import { load as get } from '#lib/server/api.js';
import { databaseFor, isBeadID, type BeadDetail, type BeadPrefix } from '#lib/beads.js';
import { editURL } from '#lib/format.js';
import type { PageServerLoad } from './$types';

// /b/<id>: a bead's short link (docver changes/bead-boards.md, 3). It lands on the
// document and section its spec points at, with the bead open in the right panel; a
// bead pointing nowhere in docver is shown on its own.
export const load: PageServerLoad = async (event) => {
	const id = event.params.id.trim();
	if (!isBeadID(id)) throw error(404, `${id} isn't a bead id`);
	const { prefixes } = await get<{ prefixes: BeadPrefix[] }>(event, '/beads/prefixes');
	const database = databaseFor(id, prefixes);
	if (!database) throw error(404, `No beads database has the prefix of ${id}`);
	const bead = await get<BeadDetail>(event, `/beads/${encodeURIComponent(database)}/${encodeURIComponent(id)}`);
	const rank = { spec: 0, source: 1, related: 2 } as const;
	const ref = [...bead.refs].sort((a, b) => rank[a.role] - rank[b.role])[0];
	if (ref) throw redirect(303, `${editURL(ref.set, 'main', ref.path)}?bead=${encodeURIComponent(bead.id)}${ref.section ? '#' + ref.section : ''}`);
	return { bead };
};
