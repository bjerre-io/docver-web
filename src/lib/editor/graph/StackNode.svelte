<script lang="ts">
	// The closed stack (changes/board-v2.md 3): closed beads folded into one card at the
	// right, so finished work doesn't push the open graph apart; a click expands it.
	import { Handle, Position, type NodeProps } from '@xyflow/svelte';
	let { data }: NodeProps & { data: { count: number; onExpand: () => void; dim: () => boolean } } = $props();
</script>

<button class={['stack-node', { dim: data.dim() }]} data-stack onclick={(e) => (e.stopPropagation(), data.onExpand())} title="Show the closed beads">
	<Handle type="source" position={Position.Right} isConnectable={false} />
	<span class="g">✓</span> Closed ({data.count})
	<span class="hint">click to show</span>
</button>

<style>
	.stack-node { width: 220px; height: 92px; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.2rem;
		font: inherit; font-size: 0.9rem; color: var(--muted); background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); cursor: pointer;
		box-shadow: 4px 4px 0 -1px var(--bg), 4px 4px 0 0 var(--line), 8px 8px 0 -1px var(--bg), 8px 8px 0 0 var(--line); transition: opacity 0.12s; }
	.stack-node:hover { color: var(--fg); }
	.stack-node.dim { opacity: 0.3; }
	.g { color: #2da44e; }
	.hint { font-size: 0.72rem; }
	.stack-node :global(.svelte-flow__handle) { opacity: 0; pointer-events: none; }
</style>
