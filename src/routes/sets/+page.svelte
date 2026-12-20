<script lang="ts">
	let { data } = $props();
	const next = $derived.by(() => {
		const q = new URLSearchParams(data.filter);
		if (data.next_cursor) q.set('cursor', data.next_cursor);
		return '?' + q;
	});
</script>

<main class="page">
	<h1>Sets</h1>
	<form class="row" method="GET">
		<input name="q" value={data.filter.q ?? ''} placeholder="Title" style="flex:1" />
		<select name="kind" value={data.filter.kind ?? ''}>
			<option value="">any kind</option><option value="project">project</option><option value="fix">fix</option>
		</select>
		<select name="stage" value={data.filter.stage ?? ''}>
			<option value="">any stage</option><option>draft</option><option>baseline</option><option>pqa</option><option>final</option>
		</select>
		<input name="design" type="number" min="1" placeholder="design #" value={data.filter.design ?? ''} style="width:7rem" />
		<input name="devlog" type="number" min="1" placeholder="dev log #" value={data.filter.devlog ?? ''} style="width:7rem" />
		<button>Filter</button>
	</form>
	<table class="list" style="margin-top:1rem">
		<thead><tr><th>Set</th><th>Kind</th><th>Stage</th><th>Numbers</th><th>Created</th></tr></thead>
		<tbody>
			{#each data.sets as s (s.slug)}
				<tr>
					<td><a href="/s/{s.slug}">{s.title}</a><div class="muted small mono">{s.slug}</div></td>
					<td>{s.kind}</td>
					<td><span class="badge {s.stage}">{s.stage}</span></td>
					<td class="small">
						{#each s.ids.design as d}<span class="badge">design {d}</span> {/each}
						{#each s.ids.devlog as d}<span class="badge">dev log {d}</span> {/each}
					</td>
					<td class="muted small">{s.created_by} · {s.created_at?.slice(0, 10)}</td>
				</tr>
			{:else}
				<tr><td colspan="5" class="muted">No sets match.</td></tr>
			{/each}
		</tbody>
	</table>
	{#if data.next_cursor}<p><a href={next}>More</a></p>{/if}
</main>
