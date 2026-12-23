<script lang="ts">
	// The Beads tab (docver changes/bead-boards.md, 2. The Beads tab): this document's
	// beads or the whole set's, filtered (the filter lives in the URL), grouped and
	// sorted. Bead text is written by agents: shown as plain text only.
	import { untrack } from 'svelte';
	import { editURL } from '../format.js';
	import BeadView from '../components/BeadView.svelte';
	import {
		STATUSES, statusText, glyph, driftText, needsRebase, matches, facets, groupBeads, tabCount,
		type Bead, type BeadDetail, type BeadFilter, type DocBeads, type Grouping
	} from '../beads.js';
	interface Props {
		set: string;
		branch: string;
		headings: { level: number; text: string; slug: string; line: number }[];
		titles: Record<string, string>;
		doc: DocBeads | null; // this document's beads
		filter: BeadFilter;
		loadSet: () => Promise<DocBeads>; // every bead of the set, pointing anywhere or nowhere
		onFilter: (f: BeadFilter) => void;
		onHeading: (line: number) => void;
		open: { database: string; id: string } | null; // the bead shown instead of the list
		loadBead: (database: string, id: string) => Promise<BeadDetail>;
		canWrite?: boolean; // docs-write: the bead view's actions show
		onChanged?: () => void | Promise<void>;
		onOpen: (b: { database: string; id: string } | null) => void;
		refresh?: number; // bumped when the beads changed elsewhere (live updates): reload in place
	}
	let { set, branch, headings, titles, doc, filter, loadSet, onFilter, onHeading, open: opened, loadBead, onOpen, canWrite = false, onChanged, refresh = 0 }: Props = $props();

	let setBeads: DocBeads | null = $state(null);
	let setError = $state('');
	$effect(() => {
		if (filter.scope === 'set' && !setBeads) {
			setError = '';
			loadSet().then((d) => (setBeads = d), (e) => (setError = String(e?.message ?? e)));
		}
	});
	// The set's beads changed elsewhere (docver changes/live-updates.md, 4): reload them
	// if they're shown, keeping the list until the new one is in.
	let seen = untrack(() => refresh);
	$effect(() => {
		if (refresh === seen) return;
		seen = refresh;
		if (untrack(() => filter.scope === 'set' && setBeads)) loadSet().then((d) => (setBeads = d), () => {});
	});
	const source = $derived(filter.scope === 'set' ? setBeads : doc);
	const inScope = $derived(source?.beads ?? []);
	const shown = $derived(inScope.filter((b) => matches(b, filter)));
	const f = $derived(facets(inScope));
	const grouping: Grouping = $derived(filter.group ?? (filter.scope === 'set' ? 'doc' : 'section'));
	const groups = $derived(
		groupBeads(shown, grouping, filter.sort, {
			slugs: headings.map((h) => h.slug),
			headings: Object.fromEntries(headings.map((h) => [h.slug, h.text])),
			titles,
			all: inScope
		})
	);
	const count = $derived(tabCount(inScope));
	const hidden = $derived(count.total - tabCount(shown).total);
	const stale = $derived(source?.sources.find((s) => s.stale));
	const headingOf = (slug: string) => headings.find((h) => h.slug === slug);

	const set_ = (patch: Partial<BeadFilter>) => onFilter({ ...filter, ...patch });
	const toggleStatus = (s: string) => {
		const st = filter.status.includes(s) ? filter.status.filter((x) => x !== s) : [...filter.status, s];
		if (st.length) set_({ status: st });
	};
	let qText = $state(untrack(() => filter.q));
	let qTimer: ReturnType<typeof setTimeout> | undefined;
	function typed() {
		clearTimeout(qTimer);
		qTimer = setTimeout(() => set_({ q: qText.trim() }), 250);
	}
	const filtered = $derived(filter.ready || filter.needs || !!filter.type || filter.priority !== null || !!filter.assignee || !!filter.label || !!filter.q);
	function clear() {
		qText = '';
		set_({ ready: false, needs: false, type: '', priority: null, assignee: '', label: '', q: '' });
	}

	// A row opens the bead view; in this document it also scrolls to the bead's section.
	function open(b: Bead) {
		if (filter.scope === 'doc') {
			const h = b.section ? headingOf(b.section) : null;
			if (h) onHeading(h.line);
		}
		onOpen({ database: b.database, id: b.id });
	}
	let copied = $state('');
	async function copyShow(id: string) {
		await navigator.clipboard.writeText(`bd show ${id}`).catch(() => {});
		copied = id;
		setTimeout(() => (copied = ''), 1500);
	}
	const rowTitle = (b: Bead) =>
		[
			`${b.id} · ${statusText[b.status] ?? b.status}${b.ready ? ' · ready' : ''}`,
			b.close_reason ? `closed: ${b.close_reason}` : '',
			b.item ? `item: ${b.item}` : '',
			b.drift && b.drift !== 'current' ? `${b.drift}: ${driftText[b.drift]}` : '',
			b.labels?.length ? `labels: ${b.labels.join(', ')}` : ''
		].filter(Boolean).join('\n');
</script>

{#if opened}
<BeadView database={opened.database} id={opened.id} {set} {branch} load={loadBead} {canWrite} {onChanged} {refresh}
	onOpen={(database, id) => onOpen({ database, id })} onBack={() => onOpen(null)} />
{:else}
<div class="beads-tab small">
	<div class="scope" role="radiogroup" aria-label="Scope">
		<button role="radio" aria-checked={filter.scope === 'doc'} class={{ on: filter.scope === 'doc' }} onclick={() => set_({ scope: 'doc', group: null })}>This document</button>
		<button role="radio" aria-checked={filter.scope === 'set'} class={{ on: filter.scope === 'set' }} onclick={() => set_({ scope: 'set', group: null })}>This set</button>
		<span class="count" title="closed / all beads in scope">{count.closed}/{count.total}</span>
	</div>

	<div class="chips" aria-label="Filters">
		{#each STATUSES as s (s)}
			<button class="chip st-{s}" aria-pressed={filter.status.includes(s)} onclick={() => toggleStatus(s)}>{glyph(s)} {statusText[s]}</button>
		{/each}
		<button class="chip" aria-pressed={filter.ready} onclick={() => set_({ ready: !filter.ready })} title="Only beads bd ready lists: nothing blocks them">ready</button>
		<button class="chip" aria-pressed={filter.needs} onclick={() => set_({ needs: !filter.needs })} title="Only beads whose design moved on since they were planned, or whose section is gone">⟲ needs a look</button>
	</div>
	<div class="row">
		<input type="search" placeholder="Filter by id or title" aria-label="Filter by id or title" bind:value={qText} oninput={typed} />
	</div>
	<div class="row selects">
		{#if f.types.length > 1 || filter.type}
			<select aria-label="Type" value={filter.type} onchange={(e) => set_({ type: e.currentTarget.value })}>
				<option value="">any type</option>
				{#each f.types as t (t)}<option value={t}>{t}</option>{/each}
			</select>
		{/if}
		{#if f.priorities.length > 1 || filter.priority !== null}
			<select aria-label="Priority" value={filter.priority === null ? '' : String(filter.priority)} onchange={(e) => set_({ priority: e.currentTarget.value === '' ? null : Number(e.currentTarget.value) })}>
				<option value="">any priority</option>
				{#each [0, 1, 2, 3, 4] as p (p)}<option value={String(p)}>P{p}</option>{/each}
			</select>
		{/if}
		{#if f.assignees.length || filter.assignee}
			<select aria-label="Assignee" value={filter.assignee} onchange={(e) => set_({ assignee: e.currentTarget.value })}>
				<option value="">anyone</option>
				<option value="-">nobody</option>
				{#each f.assignees as a (a)}<option value={a}>{a}</option>{/each}
			</select>
		{/if}
		{#if f.labels.length || filter.label}
			<select aria-label="Label" value={filter.label} onchange={(e) => set_({ label: e.currentTarget.value })}>
				<option value="">any label</option>
				{#each f.labels as l (l)}<option value={l}>{l}</option>{/each}
			</select>
		{/if}
		<select aria-label="Group by" value={grouping} onchange={(e) => set_({ group: e.currentTarget.value as Grouping })}>
			{#if filter.scope === 'doc'}<option value="section">by section</option>{:else}<option value="doc">by document</option><option value="epic">by epic</option>{/if}
			<option value="flat">no groups</option>
		</select>
		<select aria-label="Sort" value={filter.sort} onchange={(e) => set_({ sort: e.currentTarget.value as BeadFilter['sort'] })}>
			<option value="priority">priority</option>
			<option value="updated">last update</option>
		</select>
	</div>

	{#if stale}<p class="muted stale" title={stale.error}>As of {stale.read_at?.slice(0, 16).replace('T', ' ') ?? 'never'}: Dolt can't be read.</p>{/if}
	{#if filter.scope === 'set' && !setBeads}
		<p class="muted">{setError ? `Couldn't load the set's beads: ${setError}` : 'Loading…'}</p>
	{:else}
		{#each groups as g (g.key)}
			{#if g.label}
				<div class="sec">
					{#if grouping === 'section' && g.key && headingOf(g.key)}
						<a class="sech" href="#{g.key}" onclick={(e) => { e.preventDefault(); onHeading(headingOf(g.key)!.line); }}>{g.label}</a>
					{:else if grouping === 'doc' && g.key}
						<a class="sech" href={editURL(set, branch, g.key)}>{g.label}</a>
					{:else}
						<span class={{ orphan: grouping === 'section' && !!g.key && !headingOf(g.key) }}>{g.label}</span>
					{/if}
					<span class="muted n">{g.beads.length}</span>
				</div>
			{/if}
			{#each g.beads as b (b.database + b.id + b.role + b.path)}
				<div class={["bead", b.status, { ready: b.ready }]} title={rowTitle(b)}>
					<button class="open" onclick={() => open(b)}>
						<span class="g">{glyph(b.status)}</span>
						<span class="t">{b.title}</span>
					</button>
					{#if b.priority !== undefined && b.priority !== null && b.priority <= 1}<span class="prio">P{b.priority}</span>{/if}
					{#if b.assignee}<span class="who">{b.assignee}</span>{/if}
					{#if needsRebase(b)}<span class="drift">{b.drift === 'orphaned' ? 'gone' : '⟲'}</span>{/if}
					<button class="id" title="Copy: bd show {b.id}" onclick={() => copyShow(b.id)}>{copied === b.id ? 'copied' : b.id}</button>
				</div>
			{/each}
		{:else}
			<p class="muted">{count.total ? 'No beads match.' : filter.scope === 'doc' ? 'No beads point here.' : 'This set has no beads.'}</p>
		{/each}
		{#if hidden > 0 || filtered}
			<p class="muted foot">{hidden} hidden by the filters{#if filtered} · <button class="link" onclick={clear}>clear</button>{/if}</p>
		{/if}
	{/if}
</div>
{/if}

<style>
	.beads-tab { padding: 0 0.1rem; }
	.scope { display: flex; align-items: center; gap: 0.2rem; margin-bottom: 0.4rem; }
	.scope button { border: 1px solid var(--line); background: none; border-radius: var(--radius); padding: 0.15rem 0.5rem; color: var(--muted); }
	.scope button.on { color: var(--fg); border-color: var(--accent); }
	.count { margin-left: auto; color: var(--muted); font-variant-numeric: tabular-nums; }
	.chips { display: flex; flex-wrap: wrap; gap: 0.25rem; margin-bottom: 0.35rem; }
	.chip { border: 1px solid var(--line); background: none; border-radius: 999px; padding: 0.05rem 0.5rem; color: var(--muted); font-size: 0.75rem; }
	.chip[aria-pressed='true'] { background: var(--line); color: var(--fg); border-color: var(--muted); }
	.row { display: flex; flex-wrap: wrap; gap: 0.25rem; margin-bottom: 0.35rem; }
	.row input { flex: 1; min-width: 0; padding: 0.2rem 0.4rem; font-size: 0.8rem; }
	.selects select { font-size: 0.75rem; padding: 0.1rem 0.2rem; max-width: 9rem; }
	.sec { display: flex; align-items: baseline; gap: 0.4rem; margin-top: 0.6rem; font-size: 0.75rem; color: var(--muted); }
	.sec a.sech { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.sec a.sech:hover { color: var(--fg); }
	.sec .n { margin-left: auto; }
	.orphan { color: #cf222e; }
	.bead { display: flex; align-items: baseline; gap: 0.3rem; padding: 0.1rem 0.3rem; border-radius: var(--radius); }
	.bead:hover { background: var(--line); }
	.bead button.open { flex: 1; min-width: 0; display: flex; gap: 0.3rem; border: 0; background: none; padding: 0; text-align: left; color: var(--fg); }
	.bead .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.bead.closed .t { color: var(--muted); text-decoration: line-through; }
	.bead .g { width: 0.9rem; text-align: center; flex: none; }
	.bead.ready .g { font-weight: 700; }
	.bead.in_progress .g { color: #d29922; }
	.bead.blocked .g { color: #cf222e; }
	.bead.closed .g { color: #2da44e; }
	.prio { font-size: 0.7rem; color: #cf222e; }
	.who { font-size: 0.7rem; color: var(--muted); max-width: 5rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.drift { font-size: 0.7rem; color: #cf222e; }
	button.id { border: 0; background: none; color: var(--muted); font-size: 0.7rem; padding: 0 0.2rem; font-variant-numeric: tabular-nums; }
	button.id:hover { color: var(--fg); }
	.stale, .foot { font-size: 0.75rem; }
	button.link { border: 0; background: none; padding: 0; color: var(--accent); cursor: pointer; }
	@media (pointer: coarse) {
		.bead { padding: 0.35rem 0.3rem; }
		.chip { padding: 0.25rem 0.6rem; }
	}
</style>
