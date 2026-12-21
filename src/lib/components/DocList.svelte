<script lang="ts">
	// A list of library documents: title, kind, status, summary; the set when it varies.
	import { ago, viewURL } from '#lib/format.js';
	import { kindLabel } from '#lib/library.js';
	let { docs, showSet = true, empty = 'No documents.' }: { docs: any[]; showSet?: boolean; empty?: string } = $props();
</script>

{#if docs.length === 0}
	<p class="muted">{empty}</p>
{:else}
	<ul class="doclist">
		{#each docs as d (d.set + '/' + d.path)}
			<li>
				<div class="row" style="gap:0.5rem">
					<a class="title" href={viewURL(d.set, d.path)}>{d.title}</a>
					<span class="badge kind-{d.kind}">{kindLabel(d.kind)}</span>
					{#if d.status === 'curated'}<span class="badge curated">curated</span>{/if}
				</div>
				{#if d.summary}<div class="summary">{d.summary}</div>{/if}
				<div class="muted small">
					{#if showSet}<a class="muted" href="/s/{d.set}">{d.set_title}</a> · {/if}<span class="mono">{d.path}</span> · {ago(d.updated_at)}
				</div>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.doclist { list-style: none; padding: 0; margin: 0; }
	.doclist li { padding: 0.55rem 0; border-bottom: 1px solid var(--line); }
	.doclist .title { font-weight: 600; }
	.doclist .summary { margin: 0.15rem 0; }
</style>
