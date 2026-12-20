<script lang="ts">
	import Diff from '#lib/components/Diff.svelte';
	import { short } from '#lib/format.js';
	let { data } = $props();
</script>

<main class="page">
	<p class="small"><a href="/s/{data.set.slug}">{data.set.title}</a></p>
	<h1>Compare <span class="mono">{data.cmp.base}</span> … <span class="mono">{data.cmp.head}</span></h1>
	<p class="muted small mono">{short(data.cmp.base_commit)} … {short(data.cmp.head_commit)}</p>
	<Diff files={data.cmp.files} truncated={data.cmp.truncated} />
</main>
