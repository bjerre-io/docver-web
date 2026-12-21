import { error, redirect } from '@sveltejs/kit';
import { ApiError, api, load as get, enc } from '#lib/server/api.js';
import { editURL } from '#lib/format.js';
import type { PageServerLoad } from './$types';

// The editor: the branch's file and my draft of it, if I have one. A direct set is
// edited in place on main (the default); a reviewed set only on its branches.
export const load: PageServerLoad = async (event) => {
	if (!event.locals.user?.canWrite) throw error(403, 'Editing needs the group docs-write.');
	const set = event.params.set;
	const s = encodeURIComponent(set);
	const { set: info } = await event.parent();
	const direct = info.policy?.editing !== 'reviewed';
	const branch = event.url.searchParams.get('branch') || (direct ? 'main' : '');
	if (!branch || (branch === 'main' && !direct))
		throw error(400, 'This set is reviewed: edits go on a branch. Start one from the set page.');
	const q = `branch=${encodeURIComponent(branch)}`;
	const [tree, drafts] = await Promise.all([
		get<any>(event, `/sets/${s}/tree?ref=${encodeURIComponent(branch)}`),
		get<any>(event, `/sets/${s}/drafts?${q}`)
	]);
	const paths: string[] = tree.files.map((f: any) => f.path);
	const path = event.params.path;
	if (!path) {
		const first =
			drafts.mine[0]?.path ?? paths.find((p) => p.endsWith('.md') && !/^readme\.md$/i.test(p)) ?? paths.find((p) => p.endsWith('.md'));
		// An empty set opens a new overview.
		throw redirect(303, editURL(set, branch, first ?? (info.kind === 'fix' ? 'problem.md' : 'overview.md')));
	}
	let file: any = null;
	try {
		file = await api(event, `/sets/${s}/files/${enc(path)}?ref=${encodeURIComponent(branch)}`);
	} catch (e) {
		if (!(e instanceof ApiError && e.status === 404)) throw e;
	}
	let draft: any = null;
	try {
		draft = await api(event, `/sets/${s}/drafts/file?${q}&path=${encodeURIComponent(path)}`);
	} catch (e) {
		if (!(e instanceof ApiError && e.status === 404)) throw e;
	}
	const changes = await get<{ changes: any[] }>(event, `/sets/${s}/changes`);
	const change = changes.changes.find((c) => c.branch === branch && !['accepted', 'abandoned'].includes(c.state)) ?? null;
	return { branch, path, head: tree.commit, paths, file, draft, drafts, change };
};
