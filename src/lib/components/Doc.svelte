<script lang="ts">
	// A rendered document: the HTML is made by the renderer (server or preview); here
	// Mermaid figures are drawn and clicks on a diagram open it full screen.

	let { html, el = $bindable() }: { html: string; el?: HTMLElement } = $props();
	let zoom: string | null = $state(null);

	$effect(() => {
		html;
		// Mermaid only in the browser (it needs a DOM); kept out of the Worker bundle.
		if (!import.meta.env.SSR && el) import('#lib/mermaid.js').then((m) => m.renderMermaid(el!));
	});

	function click(e: MouseEvent) {
		const svg = (e.target as Element).closest('figure.mermaid svg');
		if (svg) zoom = svg.outerHTML;
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<article class="doc" bind:this={el} onclick={click}>{@html html}</article>

{#if zoom}
	<dialog open class="zoom" onclick={() => (zoom = null)}>
		<div>{@html zoom}</div>
		<p class="muted small">Click to close</p>
	</dialog>
{/if}

<style>
	.zoom { position: fixed; inset: 0; width: 100vw; height: 100vh; max-width: none; max-height: none; margin: 0; border: 0; background: var(--bg); z-index: 50; overflow: auto; cursor: zoom-out; }
	.zoom :global(svg) { width: 100% !important; max-width: none !important; height: auto; }
</style>
