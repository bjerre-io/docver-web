<script lang="ts">
	// The Graph's legend, in words (changes/board-v2.md 1): what an arrow means first.
	import type { Snippet } from 'svelte';
	let { children }: { children?: Snippet } = $props();
</script>

<div class="legend small muted">
	<span class="lead"><i class="arrow"></i> <b>A → B</b>: B waits for A</span>
	<span><i class="open"></i> still blocks (colour: the blocker's state)</span>
	<span><i class="done"></i> blocker closed</span>
	<span><i class="disc"></i> discovered from</span>
	<span><em class="crit"></em> critical path (thick arrows)</span>
	<span><em class="ready"></em> ready</span>
	<span class="tip">click a bead to trace what it waits for and unblocks · Esc clears</span>
	{@render children?.()}
</div>

<style>
	.legend { display: flex; flex-wrap: wrap; gap: 0.4rem 1rem; padding: 0.4rem 1rem; align-items: center; }
	.legend span { display: inline-flex; gap: 0.35rem; align-items: center; }
	.legend .lead { color: var(--fg); }
	.legend i { display: inline-block; width: 24px; border-top: 2px solid var(--muted); position: relative; }
	.legend i.arrow::after { content: ''; position: absolute; right: -2px; top: -5px; border: 4px solid transparent; border-left: 6px solid var(--muted); }
	.legend i.open { border-top-color: #d29922; }
	.legend i.done { border-top-style: dashed; opacity: 0.5; }
	.legend i.disc { border-top-style: dotted; }
	.legend em { display: inline-block; width: 12px; height: 10px; border-radius: 3px; border: 1px solid var(--line); }
	.legend em.crit { box-shadow: 0 0 0 2px var(--accent); }
	.legend em.ready { border: 2px solid var(--ok, #2da44e); }
	.legend .tip { font-style: italic; }
	@media (pointer: coarse) { .legend .tip { display: none; } }
</style>
