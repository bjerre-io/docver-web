<script lang="ts">
	import { goto } from '$app/navigation';
	import Doc from '#lib/components/Doc.svelte';
	import CopyBar from '#lib/components/CopyBar.svelte';
	import { short, viewURL, editURL } from '#lib/format.js';
	let { data } = $props();
	let el: HTMLElement | undefined = $state();
	const set = $derived(data.set.slug);
	const permalink = $derived(viewURL(set, data.path, data.commit));
	const isBranch = $derived(data.ref !== 'main' && data.refs.branches.includes(data.ref));
	// A direct set is edited in place: main is editable.
	const editable = $derived(isBranch || (data.ref === 'main' && data.set.policy?.editing !== 'reviewed'));
</script>

<svelte:head><title>{data.title} · {data.set.title}</title></svelte:head>

<main class="page">
	<div class="row small">
		<a href="/s/{set}">{data.set.title}</a> <span class="muted">/</span> <span class="mono">{data.path}</span>
		<span class="spacer"></span>
		<label class="row" style="display:inline-flex">at
			<select value={data.ref} onchange={(e) => goto(viewURL(set, data.path, e.currentTarget.value))}>
				<optgroup label="Branches">{#each data.refs.branches as b}<option>{b}</option>{/each}</optgroup>
				<optgroup label="Tags">{#each data.refs.tags as t}<option>{t}</option>{/each}</optgroup>
				{#if ![...data.refs.branches, ...data.refs.tags].includes(data.ref)}<option>{data.ref}</option>{/if}
			</select>
		</label>
		<span class="muted mono" title={data.commit}>{short(data.commit)}</span>
		<a class="button" href="/s/{set}/history?path={encodeURIComponent(data.path)}&ref={encodeURIComponent(data.ref)}">History</a>
		{#if editable && data.user?.canWrite}<a class="button" href={editURL(set, data.ref, data.path)}>Edit</a>{/if}
	</div>

	<div style="display:grid;grid-template-columns:200px 1fr;gap:1.5rem;margin-top:1rem">
		<nav class="small">
			{#each data.paths as p (p)}
				<div><a href={viewURL(set, p, data.ref)} style={p === data.path ? 'font-weight:600' : ''}>{p}</a></div>
			{/each}
		</nav>
		<div>
			{#if data.file}
				<CopyBar source={data.file.content} {el} {permalink} />
				{#if data.problems.length}
					<details class="notice small" style="margin:0.6rem 0"><summary>{data.problems.length} lint problem{data.problems.length === 1 ? '' : 's'}</summary>
						<ul>{#each data.problems as p}<li class={p.severity === 'error' ? 'bad' : 'warn'}>line {p.line + 1}: {p.message}</li>{/each}</ul>
					</details>
				{/if}
				<Doc html={data.html} bind:el />
			{:else}
				<p class="muted">This set has no documents at {data.ref}.</p>
			{/if}
		</div>
	</div>
</main>
