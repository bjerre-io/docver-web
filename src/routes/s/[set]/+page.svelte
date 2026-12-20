<script lang="ts">
	import { enhance } from '$app/forms';
	import { ago, short, stateLabel, viewURL, editURL } from '#lib/format.js';
	let { data, form } = $props();
	const set = $derived(data.set);
	const docs = $derived(data.tree.files.filter((f: any) => f.path.endsWith('.md')));
	const other = $derived(data.tree.files.filter((f: any) => !f.path.endsWith('.md')));
	const open = $derived(data.changes.filter((c: any) => !['accepted', 'abandoned'].includes(c.state)));
	const closed = $derived(data.changes.filter((c: any) => ['accepted', 'abandoned'].includes(c.state)));
	const nextStage = $derived(set.stage === 'baseline' ? 'pqa' : set.stage === 'pqa' || set.stage === 'final' ? 'final' : null);
	let bType = $state(set.kind === 'fix' ? 'fix' : 'feature');
</script>

<svelte:head><title>{set.title} · Design docs</title></svelte:head>

<main class="page">
	<div class="row">
		<h1 style="margin:0">{set.title}</h1>
		<span class="badge {set.stage}">{set.stage}</span>
		<span class="spacer"></span>
		<a class="button" href="/s/{set.slug}/history">History</a>
		<a class="button" href={set.repo_url} target="_blank" rel="noopener">Forgejo</a>
	</div>
	<p class="muted small">
		<span class="mono">{set.slug}</span> · {set.kind} · created by {set.created_by} {ago(set.created_at)}
		{#each set.ids.design as d} · <a href="/lookup/design/{d}">design {d}</a>{/each}
		{#each set.ids.devlog as d} · <a href="/lookup/devlog/{d}">dev log {d}</a>{/each}
	</p>

	<div class="grid2">
		<section>
			<h2>Documents on main</h2>
			{#if docs.length === 0}<p class="muted">No documents yet.</p>{/if}
			<ul>
				{#each docs as f (f.path)}<li><a href={viewURL(set.slug, f.path)}>{f.path}</a></li>{/each}
			</ul>
			{#if other.length}<p class="muted small">Also: {other.map((f: any) => f.path).join(', ')}</p>{/if}
		</section>

		<section>
			<h2>Stage</h2>
			<ol class="small" style="padding-left:1.2rem">
				{#each data.timeline as e (e.tag)}
					<li><span class="mono">{e.tag}</span> {e.actor} {ago(e.at)}{#if e.note}: {e.note}{/if}
						· <a href={viewURL(set.slug, docs[0]?.path ?? 'README.md', e.tag)}>view</a></li>
				{:else}
					<li class="muted">Nothing accepted yet.</li>
				{/each}
			</ol>
			{#if data.user?.canAccept && nextStage}
				<form method="POST" action="?/stage" use:enhance class="row">
					<input type="hidden" name="stage" value={nextStage} />
					<input type="hidden" name="commit" value={data.tree.commit} />
					<input name="note" placeholder="Note (optional)" />
					<button>Tag main ({short(data.tree.commit)}) as {nextStage}</button>
				</form>
				{#if form?.form === 'stage'}<p class={form.error ? 'bad small' : 'ok small'}>{form.error ?? form.done}</p>{/if}
			{/if}
		</section>
	</div>

	<h2>Changes</h2>
	<table class="list">
		<tbody>
			{#each open as c (c.number)}
				<tr>
					<td><a href="/s/{set.slug}/changes/{c.number}">#{c.number} {c.title}</a><div class="muted small mono">{c.branch}</div></td>
					<td><span class="badge {c.state}">{stateLabel[c.state] ?? c.state}</span></td>
					<td class="small">{c.rounds} round{c.rounds === 1 ? '' : 's'}</td>
					<td class="muted small">{c.opened_by}, {ago(c.opened_at)}</td>
					<td>{#if data.user?.canWrite}<a href={editURL(set.slug, c.branch)}>Edit</a>{/if}</td>
				</tr>
			{:else}
				<tr><td class="muted">No open changes.</td></tr>
			{/each}
		</tbody>
	</table>
	{#if closed.length}
		<details><summary class="muted small">{closed.length} closed</summary>
			<ul class="small">{#each closed as c (c.number)}<li><a href="/s/{set.slug}/changes/{c.number}">#{c.number} {c.title}</a> <span class="badge {c.state}">{c.state}</span></li>{/each}</ul>
		</details>
	{/if}

	{#if data.user?.canWrite}
		<h2>Start a branch</h2>
		<form method="POST" action="?/branch" use:enhance class="row">
			<select name="type" bind:value={bType}><option value="feature">feature/</option><option value="fix">fix/</option></select>
			<input name="slug" required pattern="[a-z0-9][a-z0-9-]*" maxlength="63" placeholder="short-name" />
			<input name="title" placeholder="Change title (optional)" style="flex:1" />
			<button class="primary">Start and edit</button>
		</form>
		{#if form?.form === 'branch' && form.error}<p class="bad small">{form.error}</p>{/if}
	{/if}

	<h2>Branches</h2>
	<ul class="small">
		{#each data.branches as b (b.name)}
			<li><span class="mono">{b.name}</span> {short(b.head)}
				{#if b.change} · <a href="/s/{set.slug}/changes/{b.change}">change #{b.change}</a>{/if}
				{#if (b.name !== 'main' || set.policy?.editing !== 'reviewed') && data.user?.canWrite} · <a href={editURL(set.slug, b.name)}>edit</a>{/if}</li>
		{/each}
	</ul>
</main>
