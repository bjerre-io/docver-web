<script lang="ts">
	// The set's documents as folders, by title where the library knows one. Organizing
	// happens here: new document (in a folder), rename or move, delete.
	import { editURL } from '../format.js';
	import { spaces } from '../library.js';
	interface Props {
		set: string;
		branch: string;
		paths: string[];
		current: string;
		mine: string[];
		others: { username: string; paths: string[] }[];
		titles: Record<string, string>;
		onNew: (folder: string) => void;
		onMove: (path: string) => void;
		onDelete: (path: string) => void;
		canOrganize: boolean;
		onOrganize: () => void;
	}
	let { set, branch, paths, current, mine, others, titles, onNew, onMove, onDelete, canOrganize, onOrganize }: Props = $props();

	type Node = { name: string; path: string; folders: Node[]; files: string[] };
	const tree = $derived.by(() => {
		const root: Node = { name: '', path: '', folders: [], files: [] };
		for (const p of [...paths].sort((a, b) => a.localeCompare(b))) {
			const parts = p.split('/');
			let n = root;
			for (const part of parts.slice(0, -1)) {
				const fp = n.path ? n.path + '/' + part : part;
				let c = n.folders.find((f) => f.name === part);
				if (!c) n.folders.push((c = { name: part, path: fp, folders: [], files: [] }));
				n = c;
			}
			n.files.push(p);
		}
		return root;
	});
	// The spaces' folders, and everything outside them ("Other").
	const spaceNodes = $derived(spaces.map((sp) => ({ ...sp, node: tree.folders.find((f) => f.name === sp.dir) })));
	const other = $derived({ ...tree, folders: tree.folders.filter((f) => !spaces.some((sp) => sp.dir === f.name)) } as Node);
	const outside = $derived(paths.filter((p) => p.endsWith('.md') && !/^readme\.md$/i.test(p) && !spaces.some((sp) => p.startsWith(sp.dir + '/'))));
	// Folders start open; closing one is remembered for the session.
	let closed: Record<string, boolean> = $state({});
	const label = (p: string) => titles[p] ?? (p.split('/').pop() ?? p).replace(/\.md$/, '');
	// README first, then by label.
	const order = (files: string[]) =>
		[...files].sort((a, b) => Number(/readme\.md$/i.test(b)) - Number(/readme\.md$/i.test(a)) || label(a).localeCompare(label(b)));
	let menu: string | null = $state(null);
</script>

<svelte:window onclick={() => (menu = null)} />

{#snippet folder(n: Node, depth: number)}
	{#each order(n.files) as p (p)}
		<div class="row file" class:cur={p === current} style="padding-left:{depth * 0.8 + 0.9}rem">
			<a href={editURL(set, branch, p)} title={p}>{label(p)}</a>
			{#if mine.includes(p)}<span title="Your edits, not committed yet" class="dot warn">●</span>{/if}
			{#if others.some((o) => o.paths.includes(p))}<span title="Someone else is editing" class="dot muted">◆</span>{/if}
			<button class="more" title="Rename, move or delete" onclick={(e) => (e.stopPropagation(), (menu = menu === p ? null : p))}>⋯</button>
			{#if menu === p}
				<div class="menu">
					<button onclick={() => onMove(p)}>Rename or move…</button>
					<button class="danger" onclick={() => onDelete(p)}>Delete…</button>
				</div>
			{/if}
		</div>
	{/each}
	{#each n.folders as f (f.path)}
		<div class="row folder" style="padding-left:{depth * 0.8}rem">
			<button class="twisty" onclick={() => (closed[f.path] = !closed[f.path])} aria-expanded={!closed[f.path]}>{closed[f.path] ? '▸' : '▾'} {f.name}</button>
			<button class="add" title="New document in {f.name}/" onclick={() => onNew(f.path + '/')}>+</button>
		</div>
		{#if !closed[f.path]}{@render folder(f, depth + 1)}{/if}
	{/each}
{/snippet}

<nav class="tree small" aria-label="Documents">
	{#if canOrganize && outside.length}
		<div class="organize">
			{outside.length} document{outside.length === 1 ? ' is' : 's are'} outside the spaces.
			<button onclick={onOrganize}>Organize into spaces…</button>
		</div>
	{/if}
	{#each spaceNodes as sp (sp.dir)}
		<section>
			<div class="head" title={sp.hint}>
				<span class="space">{sp.label}</span>
				<button class="add-doc" title="New document in {sp.label}" onclick={() => onNew(sp.dir + '/')}>+</button>
			</div>
			{#if sp.node}{@render folder(sp.node, 0)}{:else}<div class="empty muted">{sp.hint}</div>{/if}
		</section>
	{/each}
	{#if other.files.length || other.folders.length}
		<section>
			<div class="head"><span class="space">Other</span>
				<button class="add-doc" title="New document" onclick={() => onNew('')}>+</button></div>
			{@render folder(other, 0)}
		</section>
	{/if}
</nav>

<style>
	.tree { padding: 0.5rem 0.4rem; overflow: auto; background: var(--bg2); border-right: 1px solid var(--line); }
	section { margin-bottom: 0.7rem; }
	.head { display: flex; justify-content: space-between; align-items: center; padding: 0.2rem 0.3rem; }
	.space { font-size: 0.72rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
	.head button.add-doc { border: 0; background: none; padding: 0 0.4rem; color: var(--muted); font-size: 1rem; line-height: 1; }
	.head button.add-doc:hover { color: var(--accent); }
	.empty { padding: 0.1rem 0.9rem 0.3rem; font-size: 0.78rem; }
	.organize { margin: 0 0.2rem 0.7rem; padding: 0.5rem; border: 1px solid var(--warn); border-radius: var(--radius); background: var(--bg); }
	.organize button { margin-top: 0.4rem; }
	.row { display: flex; align-items: center; gap: 0.25rem; position: relative; border-radius: var(--radius); min-height: 1.7rem; }
	.row:hover { background: var(--line); }
	.file a { flex: 1; color: var(--fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0.15rem 0.3rem; }
	.file.cur { background: var(--line); }
	.file.cur a { font-weight: 600; }
	.folder .twisty { flex: 1; text-align: left; border: 0; background: none; padding: 0.15rem 0.3rem; color: var(--muted); font-weight: 600; }
	button.add, button.more { border: 0; background: none; padding: 0 0.35rem; visibility: hidden; color: var(--muted); }
	.row:hover button.add, .row:hover button.more, .row.cur button.more { visibility: visible; }
	.dot { font-size: 0.7rem; }
	.menu { position: absolute; right: 0; top: 100%; z-index: 5; display: grid; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: 0 4px 14px rgba(0, 0, 0, 0.12); }
	.menu button { border: 0; border-radius: 0; text-align: left; padding: 0.4rem 0.8rem; background: none; }
	.menu button:hover { background: var(--bg2); }
</style>
