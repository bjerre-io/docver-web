<script lang="ts">
	import { ago } from '#lib/format.js';
	import { duration, modelName, usd, type Session } from '#lib/sessions.js';
	let { data } = $props();
	const s = $derived(data.session as Session);
	let filter = $state('');
	let tools = $state(true);
	const shown = $derived(
		(data.items ?? []).filter(
			(it: any) => (tools || it.kind === 'text') && (!filter || it.text.toLowerCase().includes(filter.toLowerCase()) || (it.name ?? '').toLowerCase().includes(filter.toLowerCase()))
		)
	);
	const howText: Record<string, string> = { run: 'run', claim: 'claimed', mention: 'mentioned' };
</script>

<svelte:head><title>Session {s.id.slice(0, 8)} · docver</title></svelte:head>

<main class="page session">
	<h1>{s.agent} session <code class="muted">{s.id.slice(0, 8)}</code></h1>
	<dl class="facts">
		<dt>Who</dt><dd>{s.actor}</dd>
		<dt>Repository</dt><dd>{s.repo || '–'}</dd>
		<dt>When</dt><dd title={s.started_at}>{ago(s.started_at)}{s.ended_at ? ` · ${duration(s.started_at, s.ended_at)}` : ''} · {s.turns} turns</dd>
		<dt>Models</dt><dd>{s.models.map(modelName).join(', ') || '–'}</dd>
		<dt>Cost</dt>
		<dd>
			{#if s.cost_usd != null}<strong data-testid="session-cost">{usd(s.cost_usd)}</strong> <span class="muted">API-equivalent</span>
			{:else}<span class="muted">not priced: no price for {s.unpriced?.join(', ')}</span>{/if}
		</dd>
	</dl>

	<section aria-label="Beads">
		<h2>Beads</h2>
		{#if s.beads.length}
			<table class="list">
				<thead><tr><th>Bead</th><th>How</th><th>Cost</th></tr></thead>
				<tbody>
					{#each s.beads as b (b.database + b.bead_id + b.how)}
						<tr>
							<td><a href="/b/{encodeURIComponent(b.bead_id)}"><code>{b.bead_id}</code></a> {b.title ?? ''}</td>
							<td>{howText[b.how] ?? b.how}{b.to_at ? ` · ${duration(b.from_at, b.to_at)}` : ''}</td>
							<td>{b.how === 'mention' ? '' : usd(b.cost_usd)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else}<p class="muted">It claimed no bead docver knows.</p>{/if}
	</section>

	<section aria-label="Transcript">
		<h2>Transcript</h2>
		{#if data.items}
			<div class="tools">
				<input type="search" placeholder="Find in the transcript" aria-label="Find in the transcript" bind:value={filter} />
				<label><input type="checkbox" bind:checked={tools} /> Tool calls</label>
				<span class="muted">{shown.length} of {data.items.length}</span>
			</div>
			<ol class="items">
				{#each shown as it, i (i)}
					<li class={[it.role, it.kind, { side: it.side }]}>
						<div class="meta muted">
							{it.kind === 'tool_use' ? `→ ${it.name}` : it.kind === 'tool_result' ? '← result' : it.role}{it.side ? ' · subagent' : ''}
							{#if it.at}<span title={it.at}> · {new Date(it.at).toLocaleTimeString()}</span>{/if}
						</div>
						{#if it.kind === 'text'}
							<p class="text">{it.text}</p>
						{:else}
							<details><summary>{it.text.split('\n')[0].slice(0, 140) || '(empty)'}</summary><pre>{it.text}</pre></details>
						{/if}
						{#if it.more}<p class="muted small">… {it.more.toLocaleString()} more characters left out</p>{/if}
					</li>
				{/each}
			</ol>
		{:else}
			<p class="muted" data-testid="no-transcript">{data.why}</p>
		{/if}
	</section>
</main>

<style>
	.facts { display: grid; grid-template-columns: max-content 1fr; gap: 0.2rem 1rem; }
	.facts dt { color: var(--muted); }
	.facts dd { margin: 0; }
	table.list { border-collapse: collapse; width: 100%; max-width: 50rem; }
	table.list td, table.list th { text-align: left; padding: 0.3rem 0.5rem; border-bottom: 1px solid var(--line); }
	.tools { display: flex; gap: 0.8rem; align-items: center; flex-wrap: wrap; margin-bottom: 0.6rem; }
	.items { list-style: none; padding: 0; margin: 0; max-width: 60rem; }
	.items li { border-left: 3px solid var(--line); padding: 0.3rem 0.7rem; margin-bottom: 0.45rem; }
	.items li.user.text { border-color: var(--accent, #3b6fd8); }
	.items li.side { margin-left: 1.5rem; }
	.text { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; }
	pre { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 24rem; overflow: auto; font-size: 0.82em; }
	summary { cursor: pointer; font-family: var(--mono, monospace); font-size: 0.82em; overflow-wrap: anywhere; }
	.meta { font-size: 0.78em; }
</style>
