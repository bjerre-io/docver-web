<script lang="ts">
	// One bead in the Graph: the same card as the Lists. Colour is its column; ready is
	// outlined; outside beads are faded; the critical path and the traced chain are
	// marked; "waits for N · unblocks M" counts open beads only (changes/board-v2.md 3).
	// Bead text is written by agents: plain text only.
	import { Handle, Position, type NodeProps } from '@xyflow/svelte';
	import { glyph, needsRebase } from '../../beads.js';
	import type { GraphNode } from '../../beadGraph.js';
	import type { Marks } from './marks.svelte.js';
	let { data }: NodeProps & { data: { bead: GraphNode; key: string; marks: Marks; col: string; open: () => string | null; connectable?: boolean; waits?: number; unblocks?: number } } = $props();
	const b = $derived(data.bead);
	const m = $derived(data.marks);
</script>

<div
	class={['bead-node', data.col, b.status, {
		outside: b.outside, critical: m.critical.has(data.key), lit: m.focus !== null && m.lit.has(data.key),
		dim: m.focus !== null && !m.lit.has(data.key), open: data.open() === b.id, traced: m.selected === data.key
	}]}
	data-bead={b.id}
	title={b.outside ? 'Outside this document or the filters: something here is blocked by it' : ''}
>
	<Handle type="target" position={Position.Left} isConnectable={!!data.connectable} />
	<div class="top"><span class="g">{glyph(b.status)}</span><code>{b.id}</code>
		{#if b.priority !== undefined && b.priority !== null}<span class="p">P{b.priority}</span>{/if}
		{#if needsRebase(b)}<span class="drift">⟲</span>{/if}
	</div>
	<div class="t">{b.title}</div>
	{#if b.outside && b.path}<div class="where">{b.path}</div>{/if}
	{#if data.waits || data.unblocks}
		<div class="counts">
			{#if data.waits}<span class="waits" title="Open beads this one waits for">waits for {data.waits}</span>{/if}
			{#if data.waits && data.unblocks}<span class="sep">·</span>{/if}
			{#if data.unblocks}<span class="unblocks" title="Open beads waiting for this one">unblocks {data.unblocks}</span>{/if}
		</div>
	{/if}
	<Handle type="source" position={Position.Right} isConnectable={!!data.connectable} title="Drag to a bead this one blocks" />
</div>

<style>
	.bead-node { width: 220px; height: 92px; display: flex; flex-direction: column; box-sizing: border-box; overflow: hidden; padding: 0.4rem 0.55rem; font-size: 0.82rem; background: var(--bg); color: var(--fg); border: 1px solid var(--line); border-radius: var(--radius); cursor: pointer; transition: opacity 0.12s; }
	.bead-node.ready { border: 2px solid var(--ok, #2da44e); }
	.bead-node.in_progress { border-left: 4px solid #d29922; }
	.bead-node.blocked { border-left: 4px solid #cf222e; }
	.bead-node.closed { opacity: 0.6; }
	.bead-node.outside { opacity: 0.45; border-style: dashed; }
	.bead-node.critical { box-shadow: 0 0 0 2px var(--accent); }
	.bead-node.open { outline: 2px solid var(--accent); outline-offset: 2px; }
	.bead-node.dim { opacity: 0.25; }
	.bead-node.lit { opacity: 1; }
	.bead-node.traced { box-shadow: 0 0 0 3px var(--fg); }
	.counts { margin-top: auto; display: flex; gap: 0.3rem; font-size: 0.7rem; color: var(--muted); white-space: nowrap; }
	.counts .waits { color: #cf222e; }
	.counts .unblocks { color: var(--fg); }
	.top { display: flex; gap: 0.3rem; align-items: baseline; }
	.top code { font-size: 0.72rem; color: var(--muted); }
	.p { margin-left: auto; font-size: 0.68rem; border: 1px solid var(--line); border-radius: 999px; padding: 0 0.3rem; }
	.drift { color: #cf222e; }
	.g { width: 1rem; text-align: center; }
	.in_progress .g { color: #d29922; }
	.closed .g { color: #2da44e; }
	.blocked .g { color: #cf222e; }
	.t { margin-top: 0.15rem; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
	.where { font-size: 0.7rem; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.bead-node :global(.svelte-flow__handle) { opacity: 0; pointer-events: none; }
	.bead-node :global(.svelte-flow__handle.connectable) { opacity: 1; pointer-events: all; width: 10px; height: 10px; background: var(--accent); border: 2px solid var(--bg); }
	.bead-node :global(.svelte-flow__handle-left.connectable) { opacity: 0.35; }
	@media (pointer: coarse) { .bead-node :global(.svelte-flow__handle.connectable) { width: 18px; height: 18px; } }
</style>
