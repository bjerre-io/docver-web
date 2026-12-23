<script lang="ts">
	// A bead pointing nowhere in docver, on its own page.
	import { goto } from '$app/navigation';
	import BeadView from '#lib/components/BeadView.svelte';
	import type { BeadDetail } from '#lib/beads.js';
	let { data } = $props();
	async function load(database: string, id: string): Promise<BeadDetail> {
		const r = await fetch(`/api/v1/beads/${encodeURIComponent(database)}/${encodeURIComponent(id)}`, { credentials: 'same-origin' });
		const body = await r.json();
		if (!r.ok) throw new Error(body?.detail ?? `HTTP ${r.status}`);
		return body;
	}
</script>

<svelte:head><title>{data.bead.id} {data.bead.title}</title></svelte:head>
<main class="bead-page">
	<BeadView database={data.bead.database} id={data.bead.id} initial={data.bead} {load} onOpen={(_db, id) => goto(`/b/${encodeURIComponent(id)}`)} />
</main>

<style>
	.bead-page { max-width: 40rem; margin: 1.5rem auto; padding: 0 1rem; }
</style>
