<script lang="ts">
	import DocList from '#lib/components/DocList.svelte';
	import { kindLabel, kindOrder } from '#lib/library.js';
	import { stateLabel, viewURL } from '#lib/format.js';
	import { glyph } from '#lib/beads.js';
	let { data } = $props();
</script>

<svelte:head><title>Search · Design docs</title></svelte:head>

<main class="page">
	<form class="row" method="GET" action="/search">
		<input name="q" value={data.q.q} placeholder="Search documents: titles, summaries, paths" style="flex:1" autofocus />
		<select name="kind" value={data.q.kind}>
			<option value="">Any kind</option>
			{#each kindOrder as k}<option value={k}>{kindLabel(k)}</option>{/each}
		</select>
		<select name="status" value={data.q.status}>
			<option value="">Draft or curated</option>
			<option value="curated">Curated</option>
			<option value="draft">Draft</option>
		</select>
		<button>Search</button>
	</form>

	{#if data.beads.length}
		<h2>{glyph(data.beads[0].status)} {data.beads[0].id}: {data.beads[0].title}</h2>
		<ul class="beads">
			{#each data.beads as b (b.set + b.path + b.section + b.role)}
				<li><a href="{viewURL(b.set ?? '', b.path)}{b.section ? '#' + b.section : ''}">{b.path}{b.heading ? ` › ${b.heading}` : ''}</a>
					<span class="muted small">{b.set} · {b.role}{b.drift !== 'current' ? ` · ${b.drift}` : ''}</span></li>
			{/each}
		</ul>
	{/if}
	{#if data.searched}
		<h2>{data.docs.length} document{data.docs.length === 1 ? '' : 's'}</h2>
		<DocList docs={data.docs} empty="Nothing matches." />
	{:else}
		<div class="grid2" style="margin-top:1rem">
			<section>
				<h2>Recently changed</h2>
				<DocList docs={data.docs} empty="No documents yet. Create a set to start." />
			</section>
			<section>
				<h2>Curated</h2>
				<DocList docs={data.curated} empty="Nothing curated yet." />
			</section>
		</div>
	{/if}

	{#if data.waiting.length}
		<h2>Changes waiting for review</h2>
		<ul>
			{#each data.waiting as c (c.set + c.number)}
				<li><a href="/s/{c.set}/changes/{c.number}">{c.title}</a> <span class="muted small">{c.set} #{c.number} · {stateLabel[c.state] ?? c.state} · {c.opened_by}</span></li>
			{/each}
		</ul>
	{/if}
	<p class="small"><a href="/sets">All sets</a></p>
</main>
