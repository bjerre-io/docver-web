<script lang="ts">
	let { data } = $props();
	const label = $derived(data.kind === 'design' ? 'design' : 'dev log');
</script>

<main class="page">
	{#if data.sets.length === 0}
		<h1>No set for {label} {data.num}</h1>
		<p>Sets are never made from a number by themselves.</p>
		<p><a class="button" href="/sets/new?{data.kind}={data.num}">Create a new set for {label} {data.num}</a></p>
	{:else}
		<h1>Sets for {label} {data.num}</h1>
		<ul>
			{#each data.sets as s (s.slug)}<li><a href="/s/{s.slug}">{s.title}</a> <span class="muted small">{s.kind} · {s.stage}</span></li>{/each}
		</ul>
	{/if}
</main>
