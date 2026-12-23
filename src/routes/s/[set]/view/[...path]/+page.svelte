<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import { follow } from '#lib/live.svelte.js';
	import { readViewMeaning } from '#lib/liveEvents.js';
	import Doc from '#lib/components/Doc.svelte';
	import CopyBar from '#lib/components/CopyBar.svelte';
	import { short, viewURL, editURL } from '#lib/format.js';
	import { kindLabel, linkedAs } from '#lib/library.js';
	import { chip, beadIdRegex, beadIndex, docProgress } from '#lib/beads.js';
	import { linkBeadIds } from '#lib/beadLinks.js';
	import BeadPop from '#lib/components/BeadPop.svelte';
	let { data } = $props();
	let el: HTMLElement | undefined = $state();
	let navOpen = $state(false);
	const set = $derived(data.set.slug);
	const permalink = $derived(viewURL(set, data.path, data.commit));
	const isBranch = $derived(data.ref !== 'main' && data.refs.branches.includes(data.ref));
	// A direct set is edited in place: main is editable.
	// Linked from, grouped by how the linking document relates (Verified by, Cited by...).
	const linked = $derived.by(() => {
		const g = new Map<string, any[]>();
		for (const b of data.backlinks) g.set(linkedAs(b.kind), [...(g.get(linkedAs(b.kind)) ?? []), b]);
		return [...g.entries()];
	});
	// A chip after each heading beads point at: `◐ 1  ○ 2  ⟲ 1`, the beads in its title.
	$effect(() => {
		const root = el;
		const beads = data.beads;
		void data.html; // the document re-renders: put the chips back
		if (!root) return;
		root.querySelectorAll('.bead-chip').forEach((c) => c.remove());
		const by = new Map<string, typeof beads>();
		for (const b of beads) if (b.section) by.set(b.section, [...(by.get(b.section) ?? []), b]);
		for (const [slug, bs] of by) {
			const h = root.querySelector(`[id="${CSS.escape(slug)}"]`);
			if (!h || !/^H[1-6]$/.test(h.tagName)) continue;
			const c = chip(bs);
			// A button: the pop-up lists the heading's beads (hover, tap or keyboard).
			const span = document.createElement('button');
			span.type = 'button';
			span.className = 'bead-chip' + (c.some((x) => x.status === 'rebase') ? ' rebase' : '');
			span.textContent = c.map((x) => `${x.glyph} ${x.n}`).join('  ');
			span.dataset.beadSection = slug;
			span.dataset.beadPin = '';
			span.setAttribute('aria-label', `Beads: ${c.map((x) => `${x.n} ${x.status}`).join(', ')}`);
			h.append(span);
		}
		linkBeadIds(root, beadIdRegex(data.prefixes.map((p) => p.prefix)), findBead);
	});
	// Bead ids in the text link to the bead; every reference opens the same pop-up.
	const index = $derived(beadIndex([...data.beads, ...data.setBeads]));
	const progress = $derived(docProgress(data.beads));
	const findBead = (id: string) => index.get(id.toLowerCase());
	async function loadDetail(database: string, id: string) {
		const r = await fetch(`/api/v1/beads/${encodeURIComponent(database)}/${encodeURIComponent(id)}`, { credentials: 'same-origin' });
		if (!r.ok) throw new Error(`HTTP ${r.status}`);
		return r.json();
	}
	// Live updates (docver changes/live-updates.md, 4. The read view): the text never
	// changes under the reader; a commit to this document on the branch shown offers the
	// new version, loaded in place on click. Beads changed elsewhere redraw the chips
	// (the reload keeps the text: no commit touched it).
	let newer = $state(false);
	onMount(() => {
		if (!data.user) return;
		return follow(data.set.slug, (b) => {
			if (!data.refs.branches.includes(data.ref)) return; // a tag or a commit doesn't move
			const m = readViewMeaning(b.events, data.ref, data.path, data.commit);
			if (m.newer || b.reset) newer = true;
			else if (m.beads && !newer) invalidateAll();
		});
	});
	async function showNewer() {
		await invalidateAll();
		newer = false;
	}
	const editable = $derived(isBranch || (data.ref === 'main' && data.set.policy?.editing !== 'reviewed'));
</script>

<svelte:head><title>{data.title} · {data.set.title}</title></svelte:head>

<main class="page">
	<div class="row small">
		<a href="/s/{set}">{data.set.title}</a>
		{#if data.setBeads.length}<a class="small" href="/s/{set}/board" title="Every bead of the set: lists, graph, epics and gaps">Board</a>{/if}
		<span class="muted">/</span> <span class="mono">{data.path}</span>
		{#if data.path.startsWith('changes/') && progress.total}<a class="small" href="/s/{set}/board?pdoc={encodeURIComponent(data.path)}" title="This change's beads on the project board">{progress.closed}/{progress.total} beads</a>{/if}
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
		<button class="contents-btn" aria-expanded={navOpen} onclick={() => (navOpen = !navOpen)}>Contents</button>
	</div>

	<div class="viewgrid">
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
		<nav class="small" class:open={navOpen} onclick={(e) => { if ((e.target as HTMLElement).closest('a')) navOpen = false; }}>
			{#if data.headings.length > 1}
				<div class="toc">
					<div class="muted">On this page</div>
					{#each data.headings as h (h.slug + h.line)}
						<div style="padding-left:{(h.level - 2) * 0.8}rem"><a href="#{h.slug}">{h.text}</a></div>
					{/each}
				</div>
			{/if}
			<div class="muted">Documents</div>
			{#each data.paths as p (p)}
				<div><a href={viewURL(set, p, data.ref)} style={p === data.path ? 'font-weight:600' : ''}>{p}</a></div>
			{/each}
		</nav>
		<div>
			{#if data.file}
				<div class="row small" style="gap:0.4rem;margin-bottom:0.3rem">
					{#if data.kind}<span class="badge kind-{data.kind}">{kindLabel(data.kind)}</span>{/if}
					<span class="badge {data.status}">{data.status}</span>
				</div>
				<CopyBar source={data.file.content} {el} {permalink} {set} path={data.path} rev={data.ref} />
				{#if data.problems.length}
					<details class="notice small" style="margin:0.6rem 0"><summary>{data.problems.length} lint problem{data.problems.length === 1 ? '' : 's'}</summary>
						<ul>{#each data.problems as p}<li class={p.severity === 'error' ? 'bad' : 'warn'}>line {p.line + 1}: {p.message}</li>{/each}</ul>
					</details>
				{/if}
				{#if newer}
					<div class="notice small newer" role="status">A newer version is in. <button class="primary" onclick={showNewer}>Show it</button></div>
				{/if}
				<Doc html={data.html} bind:el />
				<BeadPop root={el} find={findBead} section={(slug) => data.beads.filter((b) => b.section === slug)} {loadDetail} onOpen={(b) => goto(`/b/${encodeURIComponent(b.id)}`)} />
				{#if data.ref === 'main'}
					<section class="linked">
						{#each linked as [label, list] (label)}
							<h3>{label}</h3>
							<ul>
								{#each list as b (b.set + b.path + b.heading + b.target_heading)}
									<li><a href={viewURL(b.set, b.path)}>{b.title}</a>
										{#if b.set !== set}<span class="muted small">in {b.set_title}</span>{/if}
										{#if b.heading && b.heading !== b.title}<span class="muted small">· {b.heading}</span>{/if}
										{#if b.target_heading}<span class="muted small">→ <a href="#{b.target_slug}">{b.target_heading}</a></span>{/if}
										{#if b.summary}<div class="muted small">{b.summary}</div>{/if}
									</li>
								{/each}
							</ul>
						{:else}
							<p class="muted small">Nothing links here yet.</p>
						{/each}
					</section>
				{/if}
			{:else}
				<p class="muted">This set has no documents at {data.ref}.</p>
			{/if}
		</div>
	</div>
</main>

<style>
	:global(.bead-chip) { margin-left: 0.6em; font-size: 0.6em; font-weight: normal; color: var(--muted); white-space: nowrap; border: 0; background: none; padding: 0; cursor: pointer; font-family: inherit; }
	:global(.bead-chip.rebase) { color: #cf222e; }
	.viewgrid { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 1.5rem; margin-top: 1rem; }
	.contents-btn { display: none; }
	.newer { display: flex; align-items: center; gap: 0.6rem; margin: 0.6rem 0; }
	@media (max-width: 760px) {
		main.page { padding: 0.8rem 0.8rem 4rem; }
		.viewgrid { grid-template-columns: minmax(0, 1fr); gap: 0.6rem; margin-top: 0.6rem; }
		.contents-btn { display: inline-flex; }
		nav:not(.open) { display: none; }
		nav.open { border: 1px solid var(--line); border-radius: var(--radius); background: var(--bg2); padding: 0.6rem 0.8rem; }
	}
	.toc { margin-bottom: 1rem; padding-bottom: 0.6rem; border-bottom: 1px solid var(--line); }
	.linked { margin-top: 2rem; padding-top: 0.6rem; border-top: 1px solid var(--line); max-width: 820px; }
	.linked h3 { font-size: 0.95rem; margin: 0.6rem 0 0.2rem; }
	.linked ul { padding-left: 1.1rem; margin: 0; }
</style>
