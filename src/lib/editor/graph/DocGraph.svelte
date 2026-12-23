<script lang="ts">
	// The document board's Graph (docver changes/bead-boards.md, 5): the document's beads
	// as a dependency graph. blocks are solid arrows (blocker → blocked), discovered-from
	// dashed; what blocks them from outside the document is faded at the left edge. Our
	// own layered layout (a column per depth in the blocks chain); the longest chain of
	// open beads is marked critical; hovering a bead lights what it blocks and what
	// blocks it. Svelte Flow pans and zooms (pinch on touch); loaded only when opened.
	import { SvelteFlow, Controls, MarkerType, type Node, type Edge } from '@xyflow/svelte';
	import '@xyflow/svelte/dist/style.css';
	import BeadNode from './BeadNode.svelte';
	import { Marks } from './marks.svelte.js';
	import { GraphEdits } from './edits.svelte.js';
	import { chain, criticalPath, edgeKey, filterGraph, layout, nodeColumn, nodeKey, type BeadGraph, type GraphNode } from '../../beadGraph.js';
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
	const g = $derived(raw ? filterGraph(raw, filter) : null);
	const hidden = $derived(raw ? raw.nodes.filter((n) => !n.outside).length - (g?.nodes.filter((n) => !n.outside).length ?? 0) : 0);

	const marks = new Marks();
	const fid = (k: string) => k.replace('\n', '/');
	const nodeTypes = { bead: BeadNode };
	let nodes = $state.raw([] as Node[]);
	let edges = $state.raw([] as Edge[]);
	let critEdges = new Set<string>();
	const byFid = new Map<string, GraphNode>();

	function edgesFor(gr: BeadGraph): Edge[] {
		const lit = marks.hover ? chain(gr, marks.hover).edges : null;
		return gr.edges.map((e) => {
			const k = edgeKey(e);
			return {
				id: fid(k).replaceAll('\n', '/'),
				source: fid(e.database + '\n' + e.to),
				target: fid(e.database + '\n' + e.from),
				class: [e.type === 'blocks' ? 'blocks' : 'disc', { critical: critEdges.has(k), lit: !!lit?.has(k), dim: !!lit && !lit.has(k) }],
				markerEnd: e.type === 'blocks' ? { type: MarkerType.ArrowClosed, width: 16, height: 16 } : undefined,
				focusable: false, data: { type: e.type }
			} satisfies Edge;
		});
	}
	$effect(() => {
		if (!g) return;
		const pos = layout(g);
		const crit = criticalPath(g);
		critEdges = crit.edges;
		marks.critical.clear();
		for (const k of crit.nodes) marks.critical.add(k);
		byFid.clear();
		nodes = g.nodes.map((n) => {
			const k = nodeKey(n);
			byFid.set(fid(k), n);
			const p = pos.get(k)!;
			return { id: fid(k), type: 'bead', position: { x: p.x, y: p.y }, data: { bead: n, key: k, marks, col: nodeColumn(n), open: () => open, connectable: canWrite }, draggable: false, connectable: canWrite, selectable: false };
		});
		edges = edgesFor(g);
	});
	function hover(k: string | null) {
		if (!g || marks.hover === k) return;
		marks.hover = k;
		marks.lit.clear();
		if (k) for (const x of chain(g, k).nodes) marks.lit.add(x);
		edges = edgesFor(g);
	}
</script>

<div class="graph">
	<div class="legend small muted">
		{#if canWrite}<span title="Drag from a bead's right edge to a bead it blocks; click a blocks arrow to remove it">✎ drag ● to draw a dependency</span>{/if}
		{#if edits.status}<span class={{ bad: edits.failed }} role="status">{edits.status}</span>{/if}
		<span><i class="solid"></i> blocks</span>
		<span><i class="dashed"></i> discovered from</span>
		<span><b class="crit"></b> critical path</span>
		<span><b class="ready"></b> ready</span>
		<span><b class="out"></b> outside this document or the filters</span>
		{#if hidden > 0}<span>{hidden} hidden by the filters</span>{/if}
	</div>
	{#if error}
		<p class="bad small pad">The graph couldn't be loaded: {error}</p>
	{:else if !g}
		<p class="muted small pad">Loading the graph…</p>
	{:else if !g.nodes.length}
		<p class="muted small pad">No beads match the filters.</p>
	{:else}
		<div class="flow">
			<SvelteFlow bind:nodes bind:edges {nodeTypes} fitView fitViewOptions={{ padding: 0.15, maxZoom: 1 }} minZoom={0.15} maxZoom={2}
				nodesDraggable={false} nodesConnectable={canWrite && !edits.busy} elementsSelectable={false}
				onbeforeconnect={(c) => { edits.connect(c.source, c.target); return null; }}
				onedgeclick={({ edge }) => { if (canWrite) edits.remove(edge); }}
				onnodeclick={({ node }) => { const b = byFid.get(node.id); if (b) onOpen(b); }}
				onnodepointerenter={({ node, event }) => { if (event.pointerType === 'mouse') hover((node.data as { key: string }).key); }}
				onnodepointerleave={() => hover(null)}
				onpaneclick={() => hover(null)}>
				<Controls showLock={false} />
			</SvelteFlow>
		</div>
	{/if}
</div>

<style>
	.graph { display: flex; flex-direction: column; min-height: 0; min-width: 0; height: 100%; background: var(--bg2); }
	.flow { flex: 1; min-height: 0; position: relative; }
	.pad { padding: 1rem; }
	.legend { display: flex; flex-wrap: wrap; gap: 0.4rem 1rem; padding: 0.4rem 1rem; align-items: center; }
	.legend span { display: inline-flex; gap: 0.35rem; align-items: center; }
	.legend i { display: inline-block; width: 22px; border-top: 2px solid var(--muted); }
	.legend i.dashed { border-top-style: dashed; }
	.legend b { display: inline-block; width: 12px; height: 10px; border-radius: 3px; border: 1px solid var(--line); }
	.legend b.crit { box-shadow: 0 0 0 2px var(--accent); }
	.legend b.ready { border: 2px solid var(--ok, #2da44e); }
	.legend b.out { border-style: dashed; opacity: 0.5; }
	.flow :global(.svelte-flow) { --xy-background-color: var(--bg2); }
	.flow :global(.svelte-flow__node) { border: 0; padding: 0; background: none; box-shadow: none; }
	.flow :global(.svelte-flow__edge.disc path) { stroke-dasharray: 5 4; }
	.flow :global(.svelte-flow__edge.critical path) { stroke: var(--accent); stroke-width: 2.5; }
	.flow :global(.svelte-flow__edge.lit path) { stroke: var(--fg); stroke-width: 2.5; }
	.flow :global(.svelte-flow__edge.dim) { opacity: 0.2; }
</style>
