<script lang="ts">
	// Beside the document: its outline, what it links to, and what links to it.
	import { editURL } from '../format.js';
	import { linkedAs } from '../library.js';
	import { docRef } from '../ref.js';
	interface Props {
		set: string;
		branch: string;
		path: string;
		headings: { level: number; text: string; slug: string; line: number }[];
		links: { path: string; label: string }[];
		backlinks: any[] | null;
		titles: Record<string, string>;
		onHeading: (line: number) => void;
	}
	let { set, branch, path, headings, links, backlinks, titles, onHeading }: Props = $props();
	let copied = $state('');
	// A reference for a bead's spec_id: follows main (pinned to the branch elsewhere).
	async function copyRef(slug?: string) {
		const r = docRef(set, path, branch, slug);
		await navigator.clipboard.writeText(r).catch(() => {});
		copied = slug ?? '(doc)';
		setTimeout(() => (copied = ''), 1500);
	}
	const top = $derived(Math.min(...headings.map((h) => h.level), 6));
	const groups = $derived.by(() => {
		const g = new Map<string, any[]>();
		for (const b of backlinks ?? []) g.set(linkedAs(b.kind), [...(g.get(linkedAs(b.kind)) ?? []), b]);
		return [...g.entries()];
	});
	const docURL = (s: string, p: string) => (s === set ? editURL(set, branch, p) : editURL(s, 'main', p));
</script>

<div class="context small">
	<section>
		<h3>Outline <button class="ref" title="Copy as reference: {docRef(set, path, branch)}" onclick={() => copyRef()}>{copied === '(doc)' ? 'copied' : 'ref'}</button></h3>
		{#each headings as h (h.line)}
			<div class="hrow">
				<button class="h" style="padding-left:{(h.level - top) * 0.8 + 0.3}rem" onclick={() => onHeading(h.line)}>{h.text}</button>
				<button class="ref" title="Copy as reference: {docRef(set, path, branch, h.slug)}" onclick={() => copyRef(h.slug)}>{copied === h.slug ? 'copied' : 'ref'}</button>
			</div>
		{:else}
			<p class="muted">No headings.</p>
		{/each}
	</section>
	<section>
		<h3>Links to</h3>
		{#each links as l (l.path)}
			<a href={editURL(set, branch, l.path)}>{titles[l.path] ?? l.label}</a>
		{:else}
			<p class="muted">No links.</p>
		{/each}
	</section>
	{#if backlinks}
		<section>
			<h3>Linked from</h3>
			{#each groups as [label, list] (label)}
				{#if label !== 'Linked from'}<div class="muted sub">{label}</div>{/if}
				{#each list as b (b.set + b.path + b.heading + b.target_heading)}
					<a href={docURL(b.set, b.path)} title={b.summary}>{b.title}{#if b.set !== set}<span class="muted"> · {b.set_title}</span>{/if}</a>
				{/each}
			{:else}
				<p class="muted">Nothing links here yet.</p>
			{/each}
		</section>
	{/if}
</div>

<style>
	.context { padding: 0 0.1rem; }
	section { margin-bottom: 1.2rem; }
	h3 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); margin: 0 0 0.3rem; }
	.sub { margin-top: 0.3rem; }
	a, button.h { display: block; padding: 0.15rem 0.3rem; border-radius: var(--radius); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	button.h { border: 0; background: none; width: 100%; text-align: left; color: var(--fg); }
	a:hover, button.h:hover { background: var(--line); }
	.hrow { display: flex; align-items: center; }
	.hrow button.h { flex: 1; min-width: 0; }
	button.ref { border: 0; background: none; color: var(--muted); font-size: 0.7rem; padding: 0 0.3rem; cursor: pointer; visibility: hidden; text-transform: none; letter-spacing: 0; }
	.hrow:hover button.ref, h3:hover button.ref, button.ref:focus-visible { visibility: visible; }
	button.ref:hover { color: var(--fg); }
</style>
