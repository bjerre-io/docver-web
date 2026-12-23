<script lang="ts">
	// The set's documents as folders, by title where the library knows one. Organizing
	// happens here: new document (in a folder), rename or move, delete.
	import { editURL } from '../format.js';
	import { spaces } from '../library.js';
	import { sortFiles, type Order } from '../order.js';
	import type { BeadCounts } from '../beads.js';
	import { isClosed, stageLabel } from '../work.js';
	import type { DocMeta } from './client.js';
	interface Props {
		/** Kept on document links, e.g. view=board (the board follows from document to document). */
		query?: string;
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
		/** The sidebar order (docver.yaml), and dropping a dragged document into a folder. */
		order: Order;
		/** Stages and last runs from the library index; spec documents no QA links to. */
		meta: Record<string, DocMeta>;
		uncovered: { path: string; title: string }[];
		/** Beads per document: closed of total, and how many need a rebase. */
		beads?: Record<string, BeadCounts>;
		onDrop: (from: string, dir: string, before: string | null, shown: string[]) => void;
	}
	let { set, branch, paths, current, mine, others, titles, onNew, onMove, onDelete, canOrganize, onOrganize, order, onDrop, meta, uncovered, beads = {}, query = '' }: Props = $props();
	const href = (p: string) => editURL(set, branch, p) + (query ? '?' + query : '');
	let showClosed = $state(false);
	const closedCount = $derived(paths.filter((p) => p.startsWith('changes/') && isClosed(meta[p]?.stage)).length);
	let showUncovered = $state(false);

	// Dragging: a document onto another (before or after it), a folder or a section.
	let dragging: string | null = $state(null);
	let over: { path: string; after: boolean } | { dir: string } | null = $state(null);
	const filesOf = (dir: string) => sortFiles(paths.filter((p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '/') === dir), order, label);
	function overFile(e: DragEvent, p: string) {
		if (!dragging) return;
		e.preventDefault();
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		over = { path: p, after: e.clientY > r.top + r.height / 2 };
	}
	function overDir(e: DragEvent, dir: string) {
		if (!dragging) return;
		e.preventDefault();
		over = { dir };
	}
	function dropOnFile(e: DragEvent, p: string) {
		e.preventDefault();
		finishOnFile(p, !!over && 'path' in over && over.after);
	}
	function dropOnDir(e: DragEvent, dir: string) {
		e.preventDefault();
		e.stopPropagation();
		finishOnDir(dir);
	}
	function finishOnFile(p: string, after: boolean) {
		const from = dragging;
		dragging = over = null;
		if (!from || from === p) return;
		const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '/';
		const shown = filesOf(dir);
		const before = after ? (shown.filter((x) => x !== from)[shown.filter((x) => x !== from).indexOf(p) + 1] ?? null) : p;
		onDrop(from, dir, before, shown);
	}
	function finishOnDir(dir: string) {
		const from = dragging;
		dragging = over = null;
		if (from) onDrop(from, dir, null, filesOf(dir));
	}

	// Touch: phones fire no drag events. A long press picks a document up, so a swipe
	// still scrolls and a tap still opens it; the finger then works like the mouse above.
	let nav: HTMLElement | undefined = $state();
	let ghost: { label: string; x: number; y: number } | null = $state(null);
	const HOLD_MS = 400;
	$effect(() => {
		const el = nav;
		if (!el) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let start: { x: number; y: number; p: string } | null = null;
		let touchDragging = false;
		const cancel = () => {
			clearTimeout(timer);
			start = null;
			if (touchDragging) dragging = over = null;
			touchDragging = false;
			ghost = null;
		};
		const target = (x: number, y: number): { path: string; after: boolean } | { dir: string } | null => {
			const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-file], [data-dir]');
			if (!hit || !el.contains(hit)) return null;
			const file = hit.dataset.file;
			if (file) {
				const r = hit.getBoundingClientRect();
				return { path: file, after: y > r.top + r.height / 2 };
			}
			return { dir: hit.dataset.dir ?? '/' };
		};
		const onStart = (e: TouchEvent) => {
			if (e.touches.length !== 1) return cancel();
			const row = (e.target as HTMLElement).closest<HTMLElement>('[data-file]');
			if (!row || (e.target as HTMLElement).closest('button')) return;
			const t = e.touches[0];
			start = { x: t.clientX, y: t.clientY, p: row.dataset.file! };
			timer = setTimeout(() => {
				if (!start) return;
				touchDragging = true;
				dragging = start.p;
				ghost = { label: label(start.p), x: start.x, y: start.y };
				navigator.vibrate?.(15);
			}, HOLD_MS);
		};
		const onMove = (e: TouchEvent) => {
			if (!start) return;
			const t = e.touches[0];
			if (!touchDragging) {
				// Moved before the press counted: it's a scroll.
				if (Math.hypot(t.clientX - start.x, t.clientY - start.y) > 8) cancel();
				return;
			}
			e.preventDefault(); // no scrolling while carrying a document
			ghost = { label: ghost!.label, x: t.clientX, y: t.clientY };
			over = target(t.clientX, t.clientY);
			const r = el.getBoundingClientRect();
			if (t.clientY < r.top + 40) el.scrollBy(0, -12);
			else if (t.clientY > r.bottom - 40) el.scrollBy(0, 12);
		};
		const onEnd = (e: TouchEvent) => {
			if (!touchDragging) return cancel();
			e.preventDefault(); // no click: the link under the finger stays put
			const t = e.changedTouches[0];
			const to = target(t.clientX, t.clientY);
			touchDragging = false;
			clearTimeout(timer);
			start = null;
			ghost = null;
			if (!to) dragging = over = null;
			else if ('path' in to) finishOnFile(to.path, to.after);
			else finishOnDir(to.dir);
		};
		// While a press may become a drag, the long-press menu would take it over.
		const onMenu = (e: Event) => {
			if (start || touchDragging) e.preventDefault();
		};
		el.addEventListener('touchstart', onStart, { passive: true });
		el.addEventListener('touchmove', onMove, { passive: false });
		el.addEventListener('touchend', onEnd, { passive: false });
		el.addEventListener('touchcancel', cancel);
		el.addEventListener('contextmenu', onMenu);
		return () => {
			cancel();
			el.removeEventListener('touchstart', onStart);
			el.removeEventListener('touchmove', onMove);
			el.removeEventListener('touchend', onEnd);
			el.removeEventListener('touchcancel', cancel);
			el.removeEventListener('contextmenu', onMenu);
		};
	});
	const isOver = (p: string, after: boolean) => !!over && 'path' in over && over.path === p && over.after === after;
	const isOverDir = (d: string) => !!over && 'dir' in over && over.dir === d;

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
	const sorted = (files: string[]) => sortFiles(files, order, label);
	let menu: string | null = $state(null);
</script>

<svelte:window onclick={() => (menu = null)} />

{#snippet folder(n: Node, depth: number)}
	{#each sorted(n.files).filter((p) => showClosed || !(p.startsWith('changes/') && isClosed(meta[p]?.stage))) as p (p)}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="row file" class:cur={p === current} class:dragging={dragging === p} class:drop-before={isOver(p, false)} class:drop-after={isOver(p, true)}
			style="padding-left:{depth * 0.8 + 0.9}rem" draggable="true" data-file={p}
			ondragstart={(e) => { dragging = p; e.dataTransfer?.setData('text/plain', p); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; }}
			ondragend={() => (dragging = over = null)} ondragover={(e) => overFile(e, p)} ondrop={(e) => dropOnFile(e, p)}>
			<a href={href(p)} title={p}>{label(p)}</a>
			{#if p.startsWith('changes/') && meta[p]?.stage}<span class="stage {meta[p].stage}" title="Stage">{stageLabel(meta[p].stage ?? '')}</span>{/if}
			{#if beads[p]?.total}<span class="beads" title="Beads: {beads[p].closed} of {beads[p].total} closed, {beads[p].in_progress} in progress{beads[p].drifted ? `; ${beads[p].drifted} behind the design` : ''}">{beads[p].closed}/{beads[p].total}{#if beads[p].drifted} ⟲{/if}</span>{/if}
			{#if p.startsWith('qa/') && meta[p]?.last_result}<span class="run {meta[p].last_result}" title="Last run {meta[p].last_run?.slice(0, 10)}: {meta[p].last_result}">{meta[p].last_result === 'pass' ? '✓' : meta[p].last_result === 'fail' ? '✗' : '!'}</span>{/if}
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
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="row folder" class:drop-into={isOverDir(f.path)} data-dir={f.path} style="padding-left:{depth * 0.8}rem"
			ondragover={(e) => overDir(e, f.path)} ondrop={(e) => dropOnDir(e, f.path)}>
			<button class="twisty" onclick={() => (closed[f.path] = !closed[f.path])} aria-expanded={!closed[f.path]}>{closed[f.path] ? '▸' : '▾'} {f.name}</button>
			<button class="add" title="New document in {f.name}/" onclick={() => onNew(f.path + '/')}>+</button>
		</div>
		{#if !closed[f.path]}{@render folder(f, depth + 1)}{/if}
	{/each}
{/snippet}

<nav class="tree small" aria-label="Documents" bind:this={nav}>
	{#if canOrganize && outside.length}
		<div class="organize">
			{outside.length} document{outside.length === 1 ? ' is' : 's are'} outside the spaces.
			<button onclick={onOrganize}>Organize into spaces…</button>
		</div>
	{/if}
	{#each spaceNodes as sp (sp.dir)}
		<section>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="head" class:drop-into={isOverDir(sp.dir)} data-dir={sp.dir} title={sp.hint} ondragover={(e) => overDir(e, sp.dir)} ondrop={(e) => dropOnDir(e, sp.dir)}>
				<span class="space">{sp.label}</span>
				<button class="add-doc" title="New document in {sp.label}" onclick={() => onNew(sp.dir + '/')}>+</button>
			</div>
			{#if sp.node}{@render folder(sp.node, 0)}{:else}<div class="empty muted">{sp.hint}</div>{/if}
			{#if sp.dir === 'changes' && closedCount}
				<button class="fold muted" onclick={() => (showClosed = !showClosed)}>{showClosed ? 'Hide' : 'Show'} {closedCount} done or dropped</button>
			{/if}
			{#if sp.dir === 'qa' && uncovered.length}
				<button class="fold warn" onclick={() => (showUncovered = !showUncovered)} title="Spec documents no QA document links to">
					{showUncovered ? '▾' : '▸'} {uncovered.length} spec document{uncovered.length === 1 ? '' : 's'} without QA</button>
				{#if showUncovered}
					{#each uncovered as u (u.path)}<a class="uncovered" href={editURL(set, branch, u.path)}>{u.title}</a>{/each}
				{/if}
			{/if}
		</section>
	{/each}
	{#if other.files.length || other.folders.length || dragging}
		<section>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="head" class:drop-into={isOverDir('/')} data-dir="/" ondragover={(e) => overDir(e, '/')} ondrop={(e) => dropOnDir(e, '/')}><span class="space">Other</span>
				<button class="add-doc" title="New document" onclick={() => onNew('')}>+</button></div>
			{@render folder(other, 0)}
		</section>
	{/if}
</nav>
{#if ghost}<div class="ghost small" style="left:{ghost.x}px;top:{ghost.y}px" aria-hidden="true">{ghost.label}</div>{/if}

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
	.stage { font-size: 0.68rem; padding: 0 0.35rem; border-radius: 999px; border: 1px solid var(--line); color: var(--muted); white-space: nowrap; }
	.stage.ready { color: var(--fg); }
	.stage.in-progress { border-color: var(--accent); color: var(--accent); }
	.stage.done { color: var(--ok); }
	.run { font-size: 0.75rem; padding: 0 0.2rem; }
	.beads { font-size: 0.68rem; color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
	.run.pass { color: var(--ok); }
	.run.fail { color: var(--bad); }
	.run.partial, .run.blocked { color: var(--warn); }
	button.fold { border: 0; background: none; padding: 0.15rem 0.9rem; font-size: 0.78rem; text-align: left; }
	a.uncovered { display: block; padding: 0.1rem 1.4rem; font-size: 0.8rem; }
	.row.file { cursor: grab; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
	.ghost { position: fixed; z-index: 40; transform: translate(-50%, -140%); pointer-events: none; padding: 0.25rem 0.6rem; border-radius: var(--radius); background: var(--accent); color: #fff; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25); white-space: nowrap; }
	.row.dragging { opacity: 0.4; }
	.row.drop-before { box-shadow: inset 0 2px 0 var(--accent); }
	.row.drop-after { box-shadow: inset 0 -2px 0 var(--accent); }
	.drop-into { background: color-mix(in srgb, var(--accent) 15%, transparent); outline: 1px dashed var(--accent); }
	.menu { position: absolute; right: 0; top: 100%; z-index: 5; display: grid; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: 0 4px 14px rgba(0, 0, 0, 0.12); }
	.menu button { border: 0; border-radius: 0; text-align: left; padding: 0.4rem 0.8rem; background: none; }
	.menu button:hover { background: var(--bg2); }
</style>
