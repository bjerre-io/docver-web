<script lang="ts">
	// The project board's Graph (docver changes/bead-boards.md, 6): every bead of the
	// project with epics collapsed to single nodes; a click expands one into a box
	// around its children (its header collapses it). ELK lays it out in a web worker,
	// loaded with the graph only. Critical path and hover as in the document's graph.
	import { SvelteFlow, Controls, MarkerType, type Node, type Edge } from '@xyflow/svelte';
	import '@xyflow/svelte/dist/style.css';
	import ELK from 'elkjs/lib/elk-api.js';
	import ElkWorker from 'elkjs/lib/elk-worker.min.js?worker';
	import { SvelteSet } from 'svelte/reactivity';
	import BeadNode from './BeadNode.svelte';
	import EpicNode from './EpicNode.svelte';
	import { Marks } from './marks.svelte.js';
	import { GraphEdits } from './edits.svelte.js';
	import { chain, criticalPath, filterGraph, nodeColumn, type BeadGraph, type GraphNode } from '../../beadGraph.js';
	import { collapse, elkGraph, positions } from '../../projectGraph.js';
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
	const shown = $derived(raw ? collapse(filterGraph(raw, filter), expanded) : null);

	const marks = new Marks();
	const fid = (k: string) => k.replace('\n', '/');
	const nodeTypes = { bead: BeadNode, epic: EpicNode };
	let nodes = $state.raw([] as Node[]);
	let edges = $state.raw([] as Edge[]);
	let laidOut = $state(false);
	let crit = { nodes: new Set<string>(), edges: new Set<string>() };
	const byFid = new Map<string, GraphNode>();
	let run = 0;

	function edgesFor(g: BeadGraph): Edge[] {
		// An edge moved onto a collapsed epic isn't one to remove: expand the epic first.
		const real = new Set((raw?.edges ?? []).map((e) => `${e.database}\n${e.from}\n${e.to}\n${e.type}`));
		const lit = marks.hover ? chain(g, marks.hover).edges : null;
		return g.edges.map((e) => {
			const k = `${e.database}\n${e.from}\n${e.to}\n${e.type}`;
			return {
				id: k.replaceAll('\n', '/'), source: fid(e.database + '\n' + e.to), target: fid(e.database + '\n' + e.from),
				class: [e.type === 'blocks' ? 'blocks' : 'disc', { critical: crit.edges.has(k), lit: !!lit?.has(k), dim: !!lit && !lit.has(k) }],
				markerEnd: e.type === 'blocks' ? { type: MarkerType.ArrowClosed, width: 16, height: 16 } : undefined, focusable: false, zIndex: 1, data: { type: real.has(k) ? e.type : 'moved' }
			} satisfies Edge;
		});
	}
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
			byFid.clear();
			nodes = s.nodes.map((n) => {
				const p = pos.get(n.key) ?? { x: 0, y: 0, w: 220, h: 78 };
				byFid.set(fid(n.key), n.bead);
				const base = { id: fid(n.key), position: { x: p.x, y: p.y }, parentId: n.group ? fid(n.group) : undefined, draggable: false, connectable: false, selectable: false };
				if (n.kind === 'bead') return { ...base, connectable: canWrite, type: 'bead', data: { bead: n.bead, key: n.key, marks, col: nodeColumn(n.bead), open: () => open, connectable: canWrite } };
				const data = { bead: n.bead, key: n.key, marks, total: n.total, closed: n.closed, expanded: n.kind === 'group', onToggle: () => toggle(n.key), onOpen: () => onOpen(n.bead) };
				return n.kind === 'group' ? { ...base, type: 'epic', data, style: `width:${p.w}px;height:${p.h}px`, zIndex: -1 } : { ...base, type: 'epic', data };
			});
			edges = edgesFor(s.graph);
			laidOut = true;
		}, (e) => (error = String(e?.message ?? e)));
	});
	function hover(k: string | null) {
		if (!shown || marks.hover === k) return;
		marks.hover = k;
		marks.lit.clear();
		if (k) for (const x of chain(shown.graph, k).nodes) marks.lit.add(x);
		edges = edgesFor(shown.graph);
	}
	function clicked(id: string) {
		const b = byFid.get(id);
		const n = shown?.nodes.find((x) => fid(x.key) === id);
		if (!b || !n || n.kind === 'group') return;
		if (n.kind === 'epic') toggle(n.key);
		else onOpen(b);
	}
</script>

<div class="graph">
	<div class="legend small muted">
		{#if canWrite}<span title="Drag from a bead's right edge to a bead it blocks; click a blocks arrow to remove it">✎ drag ● to draw a dependency</span>{/if}
		{#if edits.status}<span class={{ bad: edits.failed }} role="status">{edits.status}</span>{/if}
		<span><i class="solid"></i> blocks</span>
		<span><i class="dashed"></i> discovered from</span>
		<span><b class="crit"></b> critical path</span>
		<span><b class="epic"></b> epic: click to show its beads</span>
		{#if expanded.size}<button class="link" onclick={() => expanded.clear()}>Collapse all</button>{/if}
	</div>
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
				onnodepointerenter={({ node, event }) => { if (event.pointerType === 'mouse' && (node.type === 'bead' || (node.data as { expanded?: boolean }).expanded === false)) hover((node.data as { key: string }).key); }}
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
	.legend b.epic { border: 2px solid var(--accent); }
	button.link { border: 0; background: none; padding: 0; color: var(--accent); }
	.flow :global(.svelte-flow) { --xy-background-color: var(--bg2); }
	.flow :global(.svelte-flow__node) { border: 0; padding: 0; background: none; box-shadow: none; }
	.flow :global(.svelte-flow__edge.disc path) { stroke-dasharray: 5 4; }
	.flow :global(.svelte-flow__edge.critical path) { stroke: var(--accent); stroke-width: 2.5; }
	.flow :global(.svelte-flow__edge.lit path) { stroke: var(--fg); stroke-width: 2.5; }
	.flow :global(.svelte-flow__edge.dim) { opacity: 0.2; }
</style>
