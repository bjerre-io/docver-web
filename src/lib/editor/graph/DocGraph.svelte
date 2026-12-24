<script lang="ts">
	// The document board's Graph (docver changes/bead-boards.md 5, changes/board-v2.md
	// 1–3): the document's beads as a dependency graph. An arrow runs from what must
	// finish first to what waits for it: solid in the blocker's colour while it blocks,
	// faint and dashed once the blocker is closed; discovered-from is dotted. Ready beads
	// stand at the left, each column one step deeper in the open chain; closed beads
	// fold into a stack at the right. A click or tap traces a bead's chain until another
	// is chosen, Escape or the background. Svelte Flow pans and zooms; loaded when opened.
	import { untrack } from 'svelte';
	import { SvelteFlow, Controls, type Node, type Edge } from '@xyflow/svelte';
	import '@xyflow/svelte/dist/style.css';
	import './edges.css';
	import BeadNode from './BeadNode.svelte';
	import StackNode from './StackNode.svelte';
	import Legend from './Legend.svelte';
	import { Marks } from './marks.svelte.js';
	import { GraphEdits } from './edits.svelte.js';
	import { fid, flowEdges } from './flow.js';
	import { STACK_KEY, blockCounts, chain, criticalPath, filterGraph, foldClosed, layout, nodeColumn, nodeKey, type BeadGraph, type GraphNode } from '../../beadGraph.js';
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
	let showClosed = $state(false);
	const filtered = $derived(raw ? filterGraph(raw, filter) : null);
	const folded = $derived(filtered && !showClosed ? foldClosed(filtered) : null);
	const g = $derived(folded ? folded.graph : filtered);
	const closedCount = $derived(folded?.closed.length ?? 0);
	const hidden = $derived(raw ? raw.nodes.filter((n) => !n.outside).length - (filtered?.nodes.filter((n) => !n.outside).length ?? 0) : 0);
	// Counts from the whole graph: a blocker the filters hide still blocks.
	const counts = $derived(raw ? blockCounts(raw) : new Map());

	const marks = new Marks();
	const nodeTypes = { bead: BeadNode, stack: StackNode };
	let nodes = $state.raw([] as Node[]);
	let edges = $state.raw([] as Edge[]);
	let crit = new Set<string>();
	const byFid = new Map<string, GraphNode>();
	const byKey = $derived(new Map((raw?.nodes ?? []).map((n) => [nodeKey(n), n])));

	const drawEdges = (gr: BeadGraph) => (edges = flowEdges(gr, { byKey, lit: marks.focus ? chain(gr, marks.focus).edges : null, critical: crit }));
	$effect(() => {
		if (!g) return;
		const stacked = closedCount > 0;
		const pos = layout(g, stacked);
		const c = criticalPath(g);
		crit = c.edges;
		marks.critical.clear();
		for (const k of c.nodes) marks.critical.add(k);
		byFid.clear();
		const ns: Node[] = g.nodes.map((n) => {
			const k = nodeKey(n);
			byFid.set(fid(k), n);
			const p = pos.get(k)!;
			const ct = counts.get(k);
			return { id: fid(k), type: 'bead', position: { x: p.x, y: p.y }, data: { bead: n, key: k, marks, col: nodeColumn(n), open: () => open, connectable: canWrite, waits: ct?.waits, unblocks: ct?.unblocks }, draggable: false, connectable: canWrite, selectable: false };
		});
		if (stacked) {
			const p = pos.get(STACK_KEY)!;
			ns.push({ id: fid(STACK_KEY), type: 'stack', position: { x: p.x, y: p.y }, data: { count: closedCount, onExpand: () => (showClosed = true), dim: () => marks.focus !== null }, draggable: false, connectable: false, selectable: false });
		}
		nodes = ns;
		untrack(relight); // hover and selection relight on their own, without a new layout
	});
	// The traced bead follows the bead open in the panel (?bead=), so a traced view links.
	$effect(() => {
		const b = open && raw?.nodes.find((n) => n.id === open && !n.outside);
		marks.selected = b ? nodeKey(b) : null;
		untrack(relight);
	});
	function relight() {
		if (!g) return;
		marks.lit.clear();
		if (marks.focus) for (const x of chain(g, marks.focus).nodes) marks.lit.add(x);
		drawEdges(g);
	}
	function hover(k: string | null) {
		if (marks.hover === k) return;
		marks.hover = k;
		relight();
	}
	function select(b: GraphNode) {
		marks.selected = nodeKey(b);
		relight();
		onOpen(b);
	}
	function clear() {
		marks.hover = null;
		marks.selected = null;
		relight();
	}
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape' && marks.selected) clear(); }} />

<div class="graph">
	<Legend>
		{#if canWrite}<span title="Drag from a bead's right edge to a bead it blocks; click a blocks arrow to remove it">✎ drag ● to draw a dependency</span>{/if}
		{#if edits.status}<span class={{ bad: edits.failed }} role="status">{edits.status}</span>{/if}
		<span><em class="out"></em> outside this document or the filters</span>
		{#if hidden > 0}<span>{hidden} hidden by the filters</span>{/if}
		{#if showClosed}<button class="link" onclick={() => (showClosed = false)}>Fold closed beads</button>{/if}
	</Legend>
	{#if error}
		<p class="bad small pad">The graph couldn't be loaded: {error}</p>
	{:else if !g}
		<p class="muted small pad">Loading the graph…</p>
	{:else if !g.nodes.length && !closedCount}
		<p class="muted small pad">No beads match the filters.</p>
	{:else}
		<div class="flow">
			<SvelteFlow bind:nodes bind:edges {nodeTypes} fitView fitViewOptions={{ padding: 0.15, maxZoom: 1 }} minZoom={0.15} maxZoom={2}
				nodesDraggable={false} nodesConnectable={canWrite && !edits.busy} elementsSelectable={false}
				onbeforeconnect={(c) => { edits.connect(c.source, c.target); return null; }}
				onedgeclick={({ edge }) => { if (canWrite && (edge.data as { type: string }).type === 'blocks') edits.remove(edge); }}
				onnodeclick={({ node }) => { const b = byFid.get(node.id); if (b) select(b); }}
				onnodepointerenter={({ node, event }) => { if (event.pointerType === 'mouse' && node.type === 'bead') hover((node.data as { key: string }).key); }}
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
	em.out { display: inline-block; width: 12px; height: 10px; border-radius: 3px; border: 1px dashed var(--line); opacity: 0.6; }
	button.link { border: 0; background: none; padding: 0; color: var(--accent); }
	.flow :global(.svelte-flow) { --xy-background-color: var(--bg2); }
	.flow :global(.svelte-flow__node) { border: 0; padding: 0; background: none; box-shadow: none; }
</style>
