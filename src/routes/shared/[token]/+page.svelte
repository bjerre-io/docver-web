<script lang="ts">
	import { enhance } from '$app/forms';
	import { onMount, tick } from 'svelte';
	import { ago } from '#lib/format.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let name = $state('');
	$effect.pre(() => {
		if (!name) name = data.name;
	});
	let article: HTMLElement;
	let sel: { quote: string; prefix: string; suffix: string } | null = $state(null);
	let replying: number | null = $state(null);
	let focused: number | null = $state(null);

	const open = $derived(data.threads.filter((t: any) => !t.resolved_at));
	const resolved = $derived(data.threads.filter((t: any) => t.resolved_at));

	// Selecting text in the document makes it the next comment's quote.
	function selected() {
		const s = getSelection();
		if (!s || s.isCollapsed || !article?.contains(s.anchorNode)) return;
		const quote = s.toString().replace(/\s+/g, ' ').trim();
		if (!quote) return;
		const all = (article.textContent ?? '').replace(/\s+/g, ' ');
		const i = all.indexOf(quote);
		sel = { quote: quote.slice(0, 2000), prefix: i >= 0 ? all.slice(Math.max(0, i - 32), i) : '', suffix: i >= 0 ? all.slice(i + quote.length, i + quote.length + 32) : '' };
	}

	// Highlight each open thread's quote (its first occurrence in one text node).
	function highlight() {
		if (!article) return;
		for (const m of article.querySelectorAll('mark.c')) m.replaceWith(...m.childNodes);
		article.normalize();
		for (const t of open) {
			if (!t.quote) continue;
			const w = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
			for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
				const i = n.data.indexOf(t.quote);
				if (i < 0) continue;
				const r = document.createRange();
				r.setStart(n, i);
				r.setEnd(n, i + t.quote.length);
				const m = document.createElement('mark');
				m.className = 'c';
				m.dataset.thread = String(t.id);
				r.surroundContents(m);
				break;
			}
		}
	}
	onMount(highlight);
	$effect(() => {
		void data.threads;
		tick().then(highlight);
	});
	function markClick(e: MouseEvent) {
		const m = (e.target as Element).closest('mark.c') as HTMLElement | null;
		if (!m) return;
		focused = Number(m.dataset.thread);
		document.getElementById('t-' + focused)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
	}
	const done = () => async ({ update }: { update: () => Promise<void> }) => {
		await update();
		if (!form?.error) {
			sel = null;
			replying = null;
		}
	};
</script>

<svelte:head>
	<title>{data.doc.title} · {data.doc.set_title}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<svelte:document onselectionchange={selected} />

<div class="shared">
	<main>
		<p class="muted small">{data.doc.set_title} · shared for comments · the link works until {data.doc.expires_at.slice(0, 10)}</p>
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
		<article class="doc" bind:this={article} onclick={markClick}>{@html data.html}</article>
	</main>
	<aside class="small">
		<h3>Comments</h3>
		<form method="POST" action="?/comment" use:enhance={done} class="box">
			{#if sel}
				<div class="quote">{sel.quote}</div>
				<button type="button" class="link" onclick={() => (sel = null)}>Comment on the whole document instead</button>
			{:else}
				<p class="muted">Select text in the document to comment on it, or comment on the whole document.</p>
			{/if}
			<input type="hidden" name="quote" value={sel?.quote ?? ''} />
			<input type="hidden" name="prefix" value={sel?.prefix ?? ''} />
			<input type="hidden" name="suffix" value={sel?.suffix ?? ''} />
			<input type="hidden" name="commit" value={data.doc.commit} />
			<input name="name" bind:value={name} placeholder="Your name" required maxlength="60" autocomplete="name" />
			<textarea name="body" rows="4" placeholder="Comment" required maxlength="10000">{form?.thread ? '' : (form?.body ?? '')}</textarea>
			{#if form?.error && !form?.thread}<p class="bad">{form.error}</p>{/if}
			<button class="primary">Comment</button>
		</form>

		{#snippet card(t: any)}
			<div class="box thread" id="t-{t.id}" class:focused={focused === t.id}>
				{#if t.quote}<div class="quote">{t.quote}</div>{:else}<div class="muted">On the whole document</div>{/if}
				{#each [t, ...t.replies] as c (c.id)}
					<div><b>{c.author}</b> <span class="muted">{ago(c.created_at)}</span><div class="body">{c.body}</div></div>
				{/each}
				{#if t.resolved_at}<div class="muted">Resolved</div>{/if}
				{#if replying === t.id}
					<form method="POST" action="?/reply" use:enhance={done}>
						<input type="hidden" name="thread" value={t.id} />
						<input name="name" bind:value={name} placeholder="Your name" required maxlength="60" />
						<textarea name="body" rows="3" placeholder="Reply" required maxlength="10000"></textarea>
						{#if form?.error && form?.thread === t.id}<p class="bad">{form.error}</p>{/if}
						<div class="row"><button class="primary">Reply</button><button type="button" onclick={() => (replying = null)}>Cancel</button></div>
					</form>
				{:else}
					<button class="link" onclick={() => (replying = t.id)}>Reply</button>
				{/if}
			</div>
		{/snippet}
		{#each open as t (t.id)}{@render card(t)}{/each}
		{#if resolved.length}
			<details><summary class="muted">{resolved.length} resolved</summary>{#each resolved as t (t.id)}{@render card(t)}{/each}</details>
		{/if}
	</aside>
</div>

<style>
	.shared { display: grid; grid-template-columns: minmax(0, 1fr) 22rem; min-height: 100vh; }
	main { padding: 1.5rem 2rem; max-width: 52rem; }
	aside { border-left: 1px solid var(--line); background: var(--bg2); padding: 1rem; display: flex; flex-direction: column; gap: 0.7rem; }
	aside h3 { margin: 0; }
	.box { display: flex; flex-direction: column; gap: 0.4rem; border: 1px solid var(--line); border-radius: var(--radius); padding: 0.5rem; background: var(--bg); }
	.thread.focused { border-color: var(--accent); }
	.quote { border-left: 3px solid rgba(220, 160, 0, 0.8); background: rgba(250, 200, 50, 0.15); padding: 0.2rem 0.45rem; font-style: italic; }
	.body { white-space: pre-wrap; overflow-wrap: anywhere; }
	textarea, input { font: inherit; width: 100%; }
	.row { display: flex; gap: 0.4rem; }
	button.link { border: 0; background: none; color: var(--accent); padding: 0; text-align: left; align-self: flex-start; }
	:global(mark.c) { background: rgba(250, 200, 50, 0.35); border-bottom: 2px solid rgba(220, 160, 0, 0.7); cursor: pointer; color: inherit; }
	@media (max-width: 800px) { .shared { grid-template-columns: 1fr; } aside { border-left: 0; border-top: 1px solid var(--line); } }
</style>
