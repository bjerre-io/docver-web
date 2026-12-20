<script lang="ts">
	import { ago, stateLabel } from '#lib/format.js';
	let { data } = $props();
</script>

{#snippet changes(list: any[], empty: string)}
	{#if list.length === 0}
		<p class="muted">{empty}</p>
	{:else}
		<table class="list">
			<tbody>
				{#each list as c (c.set + c.number)}
					<tr>
						<td><a href="/s/{c.set}/changes/{c.number}">{c.title}</a><div class="muted small">{c.set} · #{c.number} · {c.branch}</div></td>
						<td><span class="badge {c.state}">{stateLabel[c.state] ?? c.state}</span></td>
						<td class="muted small">{c.opened_by}, {ago(c.opened_at)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
{/snippet}

<main class="page">
	<form class="row" method="GET" action="/sets">
		<input name="q" placeholder="Search sets by title" style="flex:1" />
		<button>Search</button>
		<span class="muted small">or go to</span>
		<input name="design" type="number" min="1" placeholder="design #" style="width:7rem" form="lookup-design" />
		<button form="lookup-design">Open</button>
	</form>
	<form id="lookup-design" method="GET" action="/lookup"></form>

	<div class="grid2" style="margin-top:1rem">
		<section>
			<h2>My open changes</h2>
			{@render changes(data.mine, 'None. Start a branch from a set.')}
		</section>
		<section>
			<h2>Waiting for review or acceptance</h2>
			{@render changes(data.waiting, 'Nothing waiting.')}
		</section>
	</div>

	<h2>Recent sets</h2>
	<table class="list">
		<thead><tr><th>Set</th><th>Kind</th><th>Stage</th><th>Numbers</th><th>Open changes</th></tr></thead>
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
					<td>{s.open_changes?.length ?? 0}</td>
				</tr>
			{/each}
		</tbody>
	</table>
	<p><a href="/sets">All sets</a></p>
</main>
