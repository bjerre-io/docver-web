<script lang="ts">
	let { data } = $props();
	// The editor is browser-only (CodeMirror, Mermaid): loaded here, not in the Worker.
	const editor = import.meta.env.SSR ? null : import('#lib/editor/Editor.svelte');
</script>

<svelte:head><title>{data.path} · {data.branch} · {data.set.title}</title></svelte:head>

<main class="wide">
	{#await editor}
		<p class="muted" style="padding:1rem">Loading the editor…</p>
	{:then m}
	{#if m}
	{#key data.path + '\n' + data.branch}
		<m.default
			set={data.set}
			branch={data.branch}
			path={data.path}
			head={data.head}
			paths={data.paths}
			file={data.file}
			draft={data.draft}
			drafts={data.drafts}
			change={data.change}
		/>
	{/key}
	{/if}
	{/await}
</main>
