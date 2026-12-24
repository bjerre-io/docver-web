<script lang="ts">
	// The project board's Graph (docver changes/bead-boards.md 6, changes/board-v2.md
	// 1–3): every bead of the project with epics collapsed to single nodes; a click on
	// an epic expands it into a box around its children (its header collapses it). ELK
	// lays it out in a web worker, beads nothing blocks in its first layer; closed beads
	// fold into a stack after the open graph. Arrows, counts and tracing as in the
	// document's graph; an arrow onto a collapsed epic is drawn by its worst blocker.
	import { untrack } from 'svelte';
	import { SvelteFlow, Controls, type Node, type Edge } from '@xyflow/svelte';
	import '@xyflow/svelte/dist/style.css';
	import './edges.css';
	import ELK from 'elkjs/lib/elk-api.js';
	import ElkWorker from 'elkjs/lib/elk-worker.min.js?worker';
	import { SvelteSet } from 'svelte/reactivity';
	import BeadNode from './BeadNode.svelte';
	import EpicNode from './EpicNode.svelte';
	import StackNode from './StackNode.svelte';
	import Legend from './Legend.svelte';
	import { Marks } from './marks.svelte.js';
	import { GraphEdits } from './edits.svelte.js';
	import { fid, flowEdges } from './flow.js';
	import { CARD, STACK_KEY, blockCounts, chain, criticalPath, edgeKey, filterGraph, nodeColumn, nodeKey, type BeadGraph, type GraphNode } from '../../beadGraph.js';
	import { collapse, elkGraph, foldShown, positions } from '../../projectGraph.js';
	import type { BeadFilter } from '../../beads.js';
	interface Props {
		load: () => Promise<BeadGraph>;
		filter: BeadFilter;
		open: string | null;
		onOpen: (b: GraphNode) => void;
		canWrite?: boolean; // docs-write: blocks edges can be drawn and removed
		onChanged?: () => void | Promise<void>;
		refresh?: number; // bumped when beads changed elsewhere (live updates): reload, keeping the view
	}
	let { load, filter, open, onOpen, canWrite = false, onChanged, refresh = 0 }: Props = $props();

	const elk = new ELK({ workerFactory: () => new ElkWorker() });
	$effect(() => () => elk.terminateWorker());
	let raw = $state(null as BeadGraph | null);
	let error = $state('');
	$effect(() => {
		void refresh;
		load().then((g) => (raw = g), (e) => (error = String(e?.message ?? e)));
	});
	const edits = new GraphEdits(async () => {
		raw = await load();
		await onChanged?.();
	});
	const expanded = new SvelteSet<string>();
	const toggle = (k: string) => (expanded.has(k) ? expanded.delete(k) : expanded.add(k));
	let showClosed = $state(false);
	const stackBead = { database: '', id: 'closed-stack', title: 'Closed', status: 'closed', issue_type: 'stack', ready: false, updated_at: '', ref: '', path: '', section: '', role: '', drift: '', refs: [] } as GraphNode;
	const shown = $derived.by(() => {
		if (!raw) return null;
		const c = collapse(filterGraph(raw, filter), expanded);
		return showClosed ? { ...c, closedCount: 0 } : foldShown(c, stackBead);
	});
	const counts = $derived(raw ? blockCounts(raw) : new Map());
	const byKey = $derived(new Map((raw?.nodes ?? []).map((n) => [nodeKey(n), n])));
	const real = $derived(new Set((raw?.edges ?? []).map(edgeKey)));

	const marks = new Marks();
	const nodeTypes = { bead: BeadNode, epic: EpicNode, stack: StackNode };
	let nodes = $state.raw([] as Node[]);
	let edges = $state.raw([] as Edge[]);
	let laidOut = $state(false);
	let crit = { nodes: new Set<string>(), edges: new Set<string>() };
	const byFid = new Map<string, GraphNode>();
	let run = 0;

	$effect(() => {
		const s = shown;
		if (!s) return;
		const mine = ++run;
		crit = criticalPath(s.graph);
		marks.critical.clear();
		for (const k of crit.nodes) marks.critical.add(k);
		elk.layout(elkGraph(s)).then((laid) => {
			if (mine !== run) return; // a newer layout is on its way
			const pos = positions(laid);
			let right = 0;
			for (const [k, p] of pos) if (!s.nodes.find((n) => n.key === k)?.group) right = Math.max(right, p.x + p.w);
			byFid.clear();
			nodes = s.nodes.map((n) => {
				if (n.kind === 'stack') {
					return { id: fid(STACK_KEY), type: 'stack', position: { x: right ? right + CARD.gapX : 0, y: 0 }, data: { count: n.total, onExpand: () => (showClosed = true), dim: () => marks.focus !== null }, draggable: false, connectable: false, selectable: false };
				}
				const p = pos.get(n.key) ?? { x: 0, y: 0, w: CARD.w, h: CARD.h };
				byFid.set(fid(n.key), n.bead);
				const base = { id: fid(n.key), position: { x: p.x, y: p.y }, parentId: n.group ? fid(n.group) : undefined, draggable: false, connectable: false, selectable: false };
				const ct = counts.get(n.key);
				if (n.kind === 'bead') return { ...base, connectable: canWrite, type: 'bead', data: { bead: n.bead, key: n.key, marks, col: nodeColumn(n.bead), open: () => open, connectable: canWrite, waits: ct?.waits, unblocks: ct?.unblocks } };
				const data = { bead: n.bead, key: n.key, marks, total: n.total, closed: n.closed, expanded: n.kind === 'group', onToggle: () => toggle(n.key), onOpen: () => onOpen(n.bead) };
				return n.kind === 'group' ? { ...base, type: 'epic', data, style: `width:${p.w}px;height:${p.h}px`, zIndex: -1 } : { ...base, type: 'epic', data };
			});
			untrack(relight);
			laidOut = true;
		}, (e) => (error = String(e?.message ?? e)));
	});
	// The traced bead follows the bead open in the panel (?bead=).
	$effect(() => {
		const b = open && raw?.nodes.find((n) => n.id === open);
		marks.selected = b ? nodeKey(b) : null;
		untrack(relight);
	});
	function relight() {
		if (!shown) return;
		marks.lit.clear();
		const lit = marks.focus ? chain(shown.graph, marks.focus) : null;
		if (lit) for (const x of lit.nodes) marks.lit.add(x);
		edges = flowEdges(shown.graph, { byKey, lit: lit?.edges ?? null, critical: crit.edges, real });
	}
	function hover(k: string | null) {
		if (marks.hover === k) return;
		marks.hover = k;
		relight();
	}
	function clear() {
		marks.hover = null;
		marks.selected = null;
		relight();
	}
	function clicked(id: string) {
		const b = byFid.get(id);
		const n = shown?.nodes.find((x) => fid(x.key) === id);
		if (!b || !n || n.kind === 'group' || n.kind === 'stack') return;
		if (n.kind === 'epic') toggle(n.key);
		else {
			marks.selected = n.key;
			relight();
			onOpen(b);
		}
	}
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape' && marks.selected) clear(); }} />

<div class="graph">
	<Legend>
		{#if canWrite}<span title="Drag from a bead's right edge to a bead it blocks; click a blocks arrow to remove it">✎ drag ● to draw a dependency</span>{/if}
		{#if edits.status}<span class={{ bad: edits.failed }} role="status">{edits.status}</span>{/if}
		<span><em class="epic"></em> epic: click to show its beads</span>
		{#if expanded.size}<button class="link" onclick={() => expanded.clear()}>Collapse all</button>{/if}
		{#if showClosed}<button class="link" onclick={() => (showClosed = false)}>Fold closed beads</button>{/if}
	</Legend>
	{#if error}
		<p class="bad small pad">The graph couldn't be laid out: {error}</p>
	{:else if !shown || !laidOut}
		<p class="muted small pad">Laying out the graph…</p>
	{:else if !shown.nodes.length}
		<p class="muted small pad">No beads match the filters.</p>
	{:else}
		<div class="flow">
			<SvelteFlow bind:nodes bind:edges {nodeTypes} fitView fitViewOptions={{ padding: 0.1, maxZoom: 1 }} minZoom={0.1} maxZoom={2}
				nodesDraggable={false} nodesConnectable={canWrite && !edits.busy} elementsSelectable={false}
				onbeforeconnect={(c) => { edits.connect(c.source, c.target); return null; }}
				onedgeclick={({ edge }) => { if (canWrite) edits.remove(edge); }}
				onnodeclick={({ node }) => clicked(node.id)}
				onnodepointerenter={({ node, event }) => { if (event.pointerType === 'mouse' && (node.type === 'bead' || (node.type === 'epic' && (node.data as { expanded?: boolean }).expanded === false))) hover((node.data as { key: string }).key); }}
				onnodepointerleave={() => hover(null)}
				onpaneclick={clear}>
				<Controls showLock={false} />
			</SvelteFlow>
		</div>
	{/if}
</div>

<style>
	.graph { display: flex; flex-direction: column; min-height: 0; min-width: 0; height: 100%; background: var(--bg2); }
	.flow { flex: 1; min-height: 0; position: relative; }
	.pad { padding: 1rem; }
	em.epic { display: inline-block; width: 12px; height: 10px; border-radius: 3px; border: 2px solid var(--accent); }
	button.link { border: 0; background: none; padding: 0; color: var(--accent); }
	.flow :global(.svelte-flow) { --xy-background-color: var(--bg2); }
	.flow :global(.svelte-flow__node) { border: 0; padding: 0; background: none; box-shadow: none; }
</style>
