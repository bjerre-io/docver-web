<script lang="ts">
	// An epic in the project Graph: collapsed, one card with its progress (a click
	// expands it); expanded, a box around its children with a header to collapse it.
	// The header's clicks stop here: Svelte Flow's node click would toggle it back.
	// Bead text is written by agents: plain text only.
	import { Handle, Position, type NodeProps } from '@xyflow/svelte';
	import { glyph } from '../../beads.js';
	import type { GraphNode } from '../../beadGraph.js';
	import type { Marks } from './marks.svelte.js';
	type Data = { bead: GraphNode; key: string; marks: Marks; total: number; closed: number; expanded: boolean; onToggle: () => void; onOpen: () => void };
	let { data }: NodeProps & { data: Data } = $props();
	const m = $derived(data.marks);
	const pct = $derived(data.total ? Math.round((100 * data.closed) / data.total) : 0);
</script>

{#if data.expanded}
	<div class={['epic-box', data.bead.status]} data-epic={data.bead.id}>
		<div class="head">
			<button class="toggle" onclick={(e) => (e.stopPropagation(), data.onToggle())} aria-expanded="true" aria-label="Collapse {data.bead.title}">▾</button>
			<button class="title" onclick={(e) => (e.stopPropagation(), data.onOpen())}>{data.bead.title}</button>
			<code>{data.bead.id}</code><span class="count">{data.closed}/{data.total}</span>
		</div>
	</div>
{:else}
	<div class={['epic-node', data.bead.status, { critical: m.critical.has(data.key), lit: m.hover !== null && m.lit.has(data.key), dim: m.hover !== null && !m.lit.has(data.key) }]}
		data-epic={data.bead.id} title="Click to show its beads">
		<Handle type="target" position={Position.Left} isConnectable={false} />
		<div class="top"><span class="g">{glyph(data.bead.status)}</span><code>{data.bead.id}</code><span class="tag">epic</span><span class="count">{data.closed}/{data.total}</span></div>
		<div class="t">{data.bead.title}</div>
		<div class="bar"><span style="width:{pct}%"></span></div>
		<Handle type="source" position={Position.Right} isConnectable={false} />
	</div>
{/if}

<style>
	.epic-node { width: 220px; height: 78px; box-sizing: border-box; overflow: hidden; padding: 0.4rem 0.55rem; font-size: 0.82rem; background: var(--bg); color: var(--fg); border: 2px solid var(--accent); border-radius: var(--radius); cursor: pointer; transition: opacity 0.12s; }
	.epic-node.closed { opacity: 0.6; }
	.epic-node.critical { box-shadow: 0 0 0 2px var(--accent); }
	.epic-node.dim { opacity: 0.25; }
	.top { display: flex; gap: 0.3rem; align-items: baseline; }
	code { font-size: 0.72rem; color: var(--muted); }
	.tag { font-size: 0.68rem; color: var(--accent); }
	.count { margin-left: auto; font-size: 0.72rem; color: var(--muted); }
	.t { margin-top: 0.1rem; font-weight: 600; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.bar { height: 5px; border-radius: 3px; background: var(--line); overflow: hidden; margin-top: 0.35rem; }
	.bar span { display: block; height: 100%; background: var(--ok, #2da44e); }
	.g { width: 1rem; text-align: center; }
	.epic-box { width: 100%; height: 100%; box-sizing: border-box; border: 2px dashed var(--accent); border-radius: calc(var(--radius) * 2); background: color-mix(in srgb, var(--accent) 5%, transparent); }
	.head { display: flex; gap: 0.35rem; align-items: baseline; padding: 0.35rem 0.5rem; font-size: 0.85rem; }
	.head button { border: 0; background: none; padding: 0 0.15rem; color: var(--fg); }
	.head .title { font-weight: 600; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.head .title:hover { color: var(--accent); }
	.epic-node :global(.svelte-flow__handle) { opacity: 0; pointer-events: none; }
</style>
