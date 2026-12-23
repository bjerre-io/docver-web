import { load as get } from '#lib/server/api.js';
import type { Bead } from '#lib/beads.js';
import type { PageServerLoad } from './$types';

// The project board (docver changes/bead-boards.md, 6): every bead of the set's
// databases, linked or not, and the documents' titles for the lanes.
export const load: PageServerLoad = async (event) => {
	const s = encodeURIComponent(event.params.set);
	const [beads, docs] = await Promise.all([
		get<{ beads: Bead[] }>(event, `/sets/${s}/beads?linked=any`).then((d) => d.beads, () => [] as Bead[]),
		get<{ docs: { path: string; title?: string }[] }>(event, `/docs?set=${s}&limit=500`).then((d) => d.docs, () => [])
	]);
	return { beads, titles: Object.fromEntries(docs.filter((d) => d.title).map((d) => [d.path, d.title!])) as Record<string, string> };
};
