<script lang="ts">
	import { ago, short, viewURL } from '#lib/format.js';
	let { data } = $props();
	const set = $derived(data.set.slug);
</script>

<main class="page">
	<p class="small"><a href="/s/{set}">{data.set.title}</a></p>
	<h1>History of {data.path || 'the set'} <span class="muted small mono">at {data.ref}</span></h1>
	<table class="list">
		<tbody>
			{#each data.commits as c, i (c.commit)}
				<tr>
					<td class="mono small"><a href={c.url} target="_blank" rel="noopener">{short(c.commit)}</a></td>
					<td>{c.message.split('\n')[0]}</td>
					<td class="muted small">{c.login || c.author}, {ago(c.at)}</td>
					<td class="small">
						{#if data.path}<a href={viewURL(set, data.path, c.commit)}>view</a>{/if}
						{#if data.commits[i + 1]} · <a href="/s/{set}/compare?base={data.commits[i + 1].commit}&head={c.commit}">diff</a>{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</main>
