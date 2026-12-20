import { load as get, enc } from '#lib/server/api.js';
import { render } from '#lib/render/index.js';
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
		refs: {
			branches: branches.branches.map((b: any) => b.name),
			tags: timeline.events.map((e: any) => e.tag)
		}
	};
};
