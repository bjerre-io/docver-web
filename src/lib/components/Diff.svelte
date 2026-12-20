<script lang="ts">
	// One comparison: per file, the unified diff or the old and new documents rendered
	// side by side (Mermaid included).
	import Doc from './Doc.svelte';
	import { render } from '#lib/render/index.js';

	let { files, truncated = false }: { files: { path: string; status: string; diff: string; base?: string; head?: string }[]; truncated?: boolean } = $props();
	let mode: 'source' | 'rendered' = $state('source');

	const cls = (l: string) => (l.startsWith('@@') ? 'hunk' : l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : '');
	const lines = (d: string) => d.split('\n').filter((l, i, a) => !(i === a.length - 1 && l === '') && !l.startsWith('+++') && !l.startsWith('---') && !l.startsWith('diff --git') && !l.startsWith('index '));
</script>

<div class="row small" style="margin:0.5rem 0">
	<span class="muted">{files.length} file{files.length === 1 ? '' : 's'} changed{truncated ? ' (truncated)' : ''}</span>
	<span class="spacer"></span>
	<label class="row" style="display:inline-flex"><input type="radio" bind:group={mode} value="source" /> Source</label>
	<label class="row" style="display:inline-flex"><input type="radio" bind:group={mode} value="rendered" /> Rendered</label>
</div>

{#each files as f (f.path)}
	<section style="margin-bottom:1.2rem">
		<h3 class="mono small">{f.path} <span class="badge">{f.status}</span></h3>
		{#if mode === 'source'}
			<div class="diff">{#each lines(f.diff) as l}<div class={cls(l)}>{l || ' '}</div>{/each}</div>
		{:else}
			<div class="grid2">
				<div class="card"><div class="muted small">before</div>{#if f.base != null}<Doc html={render(f.base).html} />{:else}<p class="muted">(new file)</p>{/if}</div>
				<div class="card"><div class="muted small">after</div>{#if f.head != null}<Doc html={render(f.head).html} />{:else}<p class="muted">(deleted)</p>{/if}</div>
			</div>
		{/if}
	</section>
{:else}
	<p class="muted">No differences.</p>
{/each}
