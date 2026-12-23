import { load as get, enc } from '#lib/server/api.js';
import type { Bead, BeadPrefix } from '#lib/beads.js';
import { render, slugify } from '#lib/render/index.js';
import { viewURL } from '#lib/format.js';
import type { PageServerLoad } from './$types';

// Read view at any branch, tag or commit, rendered on the server.
export const load: PageServerLoad = async (event) => {
	const set = event.params.set;
	const s = encodeURIComponent(set);
	const ref = event.url.searchParams.get('ref') || 'main';
	const q = `ref=${encodeURIComponent(ref)}`;
	const [tree, branches, timeline] = await Promise.all([
		get<any>(event, `/sets/${s}/tree?${q}`),
		get<{ branches: any[] }>(event, `/sets/${s}/branches`),
		get<{ events: any[] }>(event, `/sets/${s}/timeline`)
	]);
	const paths: string[] = tree.files.map((f: any) => f.path);
	const path = event.params.path || paths.find((p) => p.endsWith('.md')) || '';
	const file = path ? await get<any>(event, `/sets/${s}/files/${enc(path)}?${q}`) : null;
	// Linked from: the library index is of main.
	const backlinks =
		path && ref === 'main' ? (await get<{ backlinks: any[] }>(event, `/sets/${s}/backlinks?path=${encodeURIComponent(path)}`)).backlinks.map((b) => ({
					...b,
					target_slug: b.target_heading ? slugify(b.target_heading) : ''
				}))
			: [];
	// Beads pointing here (main only, like the links); none when docver has no beads.
	const beads: Bead[] = path && ref === 'main' ? ((await get<{ beads: Bead[] }>(event, `/sets/${s}/beads?path=${encodeURIComponent(path)}`).catch(() => null))?.beads ?? []) : [];
	// Every bead of the set and the prefixes, for bead ids written in the text (linked
	// in the browser); none when docver has no beads.
	const [setBeads, prefixes] = await Promise.all([
		get<{ beads: Bead[] }>(event, `/sets/${s}/beads?linked=any`).then((d) => d.beads, () => [] as Bead[]),
		get<{ prefixes: BeadPrefix[] }>(event, '/beads/prefixes').then((d) => d.prefixes, () => [] as BeadPrefix[])
	]);
	const r = file ? render(file.content, { paths, path, link: (p, h) => viewURL(set, p, ref) + (h ? '#' + h : '') }) : null;
	return {
		ref,
		path,
		paths,
		commit: tree.commit,
		file,
		html: r?.html ?? '',
		title: r?.title ?? path,
		problems: r?.problems ?? [],
		headings: (r?.headings ?? []).filter((h) => h.level >= 2 && h.level <= 3),
		kind: (r?.frontmatter?.doc_type as string | undefined) ?? null,
		status: r?.frontmatter?.status === 'curated' ? 'curated' : 'draft',
		backlinks,
		beads,
		setBeads,
		prefixes,
		refs: {
			branches: branches.branches.map((b: any) => b.name),
			tags: timeline.events.map((e: any) => e.tag)
		}
	};
};
