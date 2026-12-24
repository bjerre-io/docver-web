<script lang="ts">
	// The project board (docver changes/bead-boards.md, 6. The project board): every
	// bead of the set's databases as Lists with swimlanes by epic, document or assignee;
	// the epics with their progress; and the gaps (unplanned work, beads that need a
	// look). A bead opens beside the board. The view, the lanes, the filters and the
	// open bead are in the URL (`pview`, `plane`, the Beads tab's `b*`, `bead`).
	import { page } from '$app/state';
	import { replaceState, invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import { follow } from '#lib/live.svelte.js';
	import BoardLists from '#lib/components/BoardLists.svelte';
	import BeadView from '#lib/components/BeadView.svelte';
	import { editURL } from '#lib/format.js';
	import { nodeKey, scopeGraph, type BeadGraph } from '#lib/beadGraph.js';
	import {
		LANES, scopeToDoc, beadGaps, epicSummaries, facets, glyph, parseFilter, projectLanes, uniqueBeads, writeFilter, driftText,
		type Bead, type BeadDetail, type BeadFilter, type LaneBy
	} from '#lib/beads.js';
	import { rollUp, usd, type BeadCost } from '#lib/sessions.js';
	let { data } = $props();
	const set = $derived(data.set.slug);
	// docs-write: cards move, beads can be claimed and closed, edges drawn (the bead gateway).
	const canWrite = $derived(!!(data.user as { canWrite?: boolean } | null)?.canWrite);
	const reload = () => invalidateAll();
	// Live updates (docver changes/live-updates.md, 4): beads changed by anyone reload the
	// board (a card that changed column is highlighted), the graph and the bead open
	// beside it in place; a commit to main can change the lanes' titles.
	let beadTick = $state(0);
	onMount(() =>
		follow(data.set.slug, (b) => {
			const beads = b.reset || b.events.some((e) => e.kind === 'beads');
			if (beads) beadTick++;
			if (beads || b.events.some((e) => e.kind === 'commit' && e.branch === 'main')) invalidateAll();
		})
	);

	type View = 'lists' | 'graph' | 'epics' | 'gaps';
	const q0 = page.url.searchParams;
	// replaceState doesn't move page.url: the view is our state, read from the URL once.
	let view: View = $state((['graph', 'epics', 'gaps'].includes(q0.get('pview') ?? '') ? q0.get('pview') : 'lists') as View);
	let laneBy: LaneBy = $state((LANES.some((l) => l.id === q0.get('plane')) ? q0.get('plane') : 'epic') as LaneBy);
	let filter: BeadFilter = $state(parseFilter(q0));
	let openId: string | null = $state(q0.get('bead'));
	let pdoc: string | null = $state(q0.get('pdoc')); // one document: its beads, its epic's

	function writeURL() {
		const q = writeFilter(filter, new URL(location.href).searchParams);
		view === 'lists' ? q.delete('pview') : q.set('pview', view);
		laneBy === 'epic' ? q.delete('plane') : q.set('plane', laneBy);
		openId ? q.set('bead', openId) : q.delete('bead');
		pdoc ? q.set('pdoc', pdoc) : q.delete('pdoc');
		const qs = q.toString();
		replaceState(location.pathname + (qs ? '?' + qs.replaceAll('%2C', ',') : ''), page.state);
	}
	const setView = (v: View) => ((view = v), writeURL());
	const setFilter = (f: Partial<BeadFilter>) => ((filter = { ...filter, ...f }), writeURL());
	const openBead = (b: { id: string } | null) => ((openId = b?.id ?? null), writeURL());

	const all = $derived(pdoc ? scopeToDoc(data.beads, pdoc) : data.beads);
	const one = $derived(uniqueBeads(all));
	const fx = $derived(facets(one));
	const docURL = (p: string) => editURL(set, 'main', p);
	const lanes = $derived(projectLanes(all, filter, laneBy, { titles: data.titles, docURL }));
	const epics = $derived(epicSummaries(all));
	const gaps = $derived(beadGaps(all));
	const openBeadRow = $derived(openId ? one.find((b) => b.id.toLowerCase() === openId!.toLowerCase()) ?? null : null);
	const pct = (n: number, t: number) => (t ? Math.round((100 * n) / t) : 0);

	// Cost (docver changes/agent-runs.md, 5. Cost): each database's bead costs, rolled up
	// to epics; reloaded with the beads.
	let rawCosts = $state(new Map<string, number>());
	$effect(() => {
		void beadTick;
		const dbs = [...new Set(data.beads.map((b: Bead) => b.database))];
		let cancelled = false;
		Promise.all(dbs.map((db) => fetch(`/api/v1/sessions/costs?database=${encodeURIComponent(db)}`, { credentials: 'same-origin' })
			.then((r) => (r.ok ? r.json() : { beads: [] }))
			.then((x) => (x.beads ?? []).map((c: BeadCost) => [db + '\n' + c.bead_id, c.cost_usd] as [string, number]), () => [])))
			.then((rows) => { if (!cancelled) rawCosts = new Map(rows.flat()); });
		return () => (cancelled = true);
	});
	const costs = $derived(rollUp(rawCosts, new Map(one.filter((b) => b.parent).map((b) => [b.database + '\n' + b.id, b.database + '\n' + b.parent]))));

	async function loadGraph(): Promise<BeadGraph> {
		const r = await fetch(`/api/v1/sets/${encodeURIComponent(set)}/beads/graph?linked=any`, { credentials: 'same-origin' });
		const body = await r.json();
		if (!r.ok) throw new Error(body?.detail ?? `HTTP ${r.status}`);
		return pdoc ? scopeGraph(body, new Set(one.map((b) => nodeKey(b)))) : body;
	}
	async function load(database: string, id: string): Promise<BeadDetail> {
		const r = await fetch(`/api/v1/beads/${encodeURIComponent(database)}/${encodeURIComponent(id)}`, { credentials: 'same-origin' });
		const body = await r.json();
		if (!r.ok) throw new Error(body?.detail ?? `HTTP ${r.status}`);
		return body;
	}
</script>

<svelte:head><title>Board · {data.set.title}</title></svelte:head>

<div class="pboard">
	<div class="bar">
		<a class="set" href="/s/{set}">{data.set.title}</a> <span class="muted">/</span> <b>Board</b>
		<span class="muted small">{one.length} beads</span>
		{#if pdoc}<span class="chip small">only <a href={docURL(pdoc)}>{data.titles[pdoc] ?? pdoc}</a> <button aria-label="Show every bead" onclick={() => ((pdoc = null), writeURL())}>✕</button></span>{/if}
		<div class="seg" role="group" aria-label="View">
			<button class:on={view === 'lists'} aria-pressed={view === 'lists'} onclick={() => setView('lists')}>Lists</button>
			<button class:on={view === 'graph'} aria-pressed={view === 'graph'} onclick={() => setView('graph')}>Graph</button>
			<button class:on={view === 'epics'} aria-pressed={view === 'epics'} onclick={() => setView('epics')}>Epics <span class="n">{epics.length}</span></button>
			<button class:on={view === 'gaps'} aria-pressed={view === 'gaps'} onclick={() => setView('gaps')}>Gaps <span class="n">{gaps.unlinked.length + gaps.rebase.length}</span></button>
		</div>
		{#if view === 'lists' || view === 'graph'}
			{#if view === 'lists'}<label class="small">Lanes
				<select value={laneBy} onchange={(e) => ((laneBy = e.currentTarget.value as LaneBy), writeURL())}>
					{#each LANES as l (l.id)}<option value={l.id}>{l.label}</option>{/each}
				</select>
			</label>{/if}
			<input class="q" type="search" placeholder="Filter: id or title" value={filter.q} oninput={(e) => setFilter({ q: e.currentTarget.value })} aria-label="Filter by id or title" />
			{#if fx.types.length > 1}
				<select value={filter.type} onchange={(e) => setFilter({ type: e.currentTarget.value })} aria-label="Type">
					<option value="">any type</option>{#each fx.types as t (t)}<option>{t}</option>{/each}
				</select>
			{/if}
			<select value={filter.assignee} onchange={(e) => setFilter({ assignee: e.currentTarget.value })} aria-label="Assignee">
				<option value="">anyone</option><option value="-">nobody</option>{#each fx.assignees as a (a)}<option>{a}</option>{/each}
			</select>
			{#if fx.labels.length}
				<select value={filter.label} onchange={(e) => setFilter({ label: e.currentTarget.value })} aria-label="Label">
					<option value="">any label</option>{#each fx.labels as l (l)}<option>{l}</option>{/each}
				</select>
			{/if}
			<button class:on={filter.needs} aria-pressed={filter.needs} onclick={() => setFilter({ needs: !filter.needs })} title="Only beads whose design moved on">⟲ needs a look</button>
		{/if}
	</div>

	<div class="body" class:with-bead={!!openBeadRow}>
		<div class="main">
			{#if view === 'lists'}
				<BoardLists beads={laneBy === 'epic' ? all.filter((b) => b.issue_type !== 'epic') : all} {filter} {lanes} open={openId} onOpen={openBead} label="Every bead of the project by status" {canWrite} onChanged={reload} {all} showWhere {costs}
					laneTitle={(l) => (l.href ? 'Open the document' : '')} onClearFilter={() => ((filter = parseFilter(new URLSearchParams())), writeURL())} />
			{:else if view === 'graph'}
				{#await import('#lib/editor/graph/ProjectGraph.svelte')}
					<p class="muted small" style="padding:1rem">Loading the graph…</p>
				{:then m}
					<m.default load={loadGraph} refresh={beadTick} {filter} open={openId} onOpen={openBead} {canWrite} onChanged={reload} />
				{/await}
			{:else if view === 'epics'}
				<div class="pad">
					{#each epics as e (e.epic.database + e.epic.id)}
						<section class={['epic', e.epic.status]} aria-label="Epic {e.epic.title}">
							<div class="ehead">
								<span class="g">{glyph(e.epic.status)}</span>
								<button class="etitle" onclick={() => openBead(e.epic)}>{e.epic.title}</button>
								<code class="small muted">{e.epic.id}</code>
								<span class="spacer"></span>
								{#if e.path}<a class="small" href={docURL(e.path)}>{data.titles[e.path] ?? e.path}</a>{/if}
							</div>
							<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax={e.total} aria-valuenow={e.closed} aria-label="{e.closed} of {e.total} closed">
								<span class="done" style="width:{pct(e.closed, e.total)}%"></span><span class="doing" style="width:{pct(e.inProgress, e.total)}%"></span>
							</div>
							<div class="facts small">
								<b>{e.closed}/{e.total}</b> closed
								{#if e.inProgress}<span>· {e.inProgress} in progress</span>{/if}
								{#if e.ready}<span class="ok">· {e.ready} ready</span>{/if}
								{#if e.waiting}<span class="muted">· {e.waiting} waiting</span>{/if}
								{#if e.drift}<span class="bad" title="Their design moved on">· ⟲ {e.drift}</span>{/if}
								{#if costs.get(e.epic.database + '\n' + e.epic.id)}<span class="muted" title="API-equivalent cost of its beads' agent sessions">· {usd(costs.get(e.epic.database + '\n' + e.epic.id))}</span>{/if}
								<span class="spacer"></span>
								<button class="link" onclick={() => ((laneBy = 'epic'), (filter = parseFilter(new URLSearchParams())), setView('lists'))}>On the board</button>
							</div>
						</section>
					{:else}
						<p class="muted">No epics in this project's beads.</p>
					{/each}
				</div>
			{:else}
				<div class="pad gaps">
					<section aria-label="Unplanned work">
						<h3>Unplanned work <span class="muted small">{gaps.unlinked.length}: open beads that point nowhere in docver</span></h3>
						{#each gaps.unlinked as b (b.database + b.id)}
							<button class={['row', b.status, { open: openId === b.id }]} onclick={() => openBead(b)}><span class="g">{glyph(b.status)}</span><code>{b.id}</code><span class="t">{b.title}</span></button>
						{:else}<p class="muted small">None: every open bead points at a document.</p>{/each}
					</section>
					<section aria-label="Needs a look">
						<h3>Needs a look <span class="muted small">{gaps.rebase.length}: their design moved on since they were planned</span></h3>
						{#each gaps.rebase as b (b.database + b.id)}
							<div class="row-wrap">
								<button class={['row', b.status, { open: openId === b.id }]} onclick={() => openBead(b)}><span class="g">{glyph(b.status)}</span><code>{b.id}</code><span class="t">{b.title}</span>
									<span class="bad small" title={b.drift ? driftText[b.drift as keyof typeof driftText] : ''}>⟲ {b.drift}</span></button>
								<a class="small" href="{docURL(b.path)}{b.section ? '#' + b.section : ''}">{data.titles[b.path] ?? b.path}</a>
							</div>
						{:else}<p class="muted small">None.</p>{/each}
					</section>
					<p class="muted small">Plan items with no bead show here once docver can list them (<code>plan_beads</code>, changes/beads-integration).</p>
				</div>
			{/if}
		</div>
		{#if openBeadRow}
			<aside class="side" aria-label="Bead">
				{#key openBeadRow.database + openBeadRow.id}
					<BeadView database={openBeadRow.database} id={openBeadRow.id} {set} {load} {canWrite} onChanged={reload} refresh={beadTick}
						onOpen={(_db, id) => openBead({ id })} onBack={() => openBead(null)} />
				{/key}
			</aside>
		{/if}
	</div>
</div>

<style>
	.pboard { display: flex; flex-direction: column; height: calc(100vh - 46px); height: calc(100dvh - 46px); min-height: 0; }
	.bar { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; padding: 0.45rem 1rem; border-bottom: 1px solid var(--line); background: var(--bg); }
	.bar a.set { font-weight: 600; }
	.seg { display: inline-flex; }
	.seg button { border-radius: 0; }
	.seg button:first-child { border-radius: var(--radius) 0 0 var(--radius); }
	.seg button:last-child { border-radius: 0 var(--radius) var(--radius) 0; }
	.seg button.on, .bar > button.on { background: var(--accent); color: #fff; border-color: var(--accent); }
	.n { font-size: 0.75em; opacity: 0.8; }
	.q { width: 14rem; }
	.body { flex: 1; display: grid; grid-template-columns: minmax(0, 1fr); min-height: 0; }
	.body.with-bead { grid-template-columns: minmax(0, 1fr) 360px; }
	.main { display: flex; flex-direction: column; min-height: 0; min-width: 0; overflow: auto; background: var(--bg2); }
	.main > :global(.board), .main > :global(.graph) { flex: 1; }
	.side { min-height: 0; overflow-y: auto; border-left: 1px solid var(--line); background: var(--bg2); padding: 0.6rem 0.8rem; }
	.pad { padding: 1rem; max-width: 60rem; }
	.epic { background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); padding: 0.6rem 0.8rem; margin-bottom: 0.7rem; }
	.epic.closed { opacity: 0.65; }
	.ehead, .facts { display: flex; gap: 0.4rem; align-items: baseline; flex-wrap: wrap; }
	.etitle { border: 0; background: none; padding: 0; font-weight: 600; color: var(--fg); text-align: left; }
	.etitle:hover { color: var(--accent); }
	.progress { display: flex; height: 6px; border-radius: 3px; background: var(--line); overflow: hidden; margin: 0.45rem 0; }
	.progress .done { background: var(--ok, #2da44e); }
	.progress .doing { background: #d29922; }
	.spacer { flex: 1; }
	.ok { color: var(--ok, #2da44e); }
	.bad { color: #cf222e; }
	button.link { border: 0; background: none; padding: 0; color: var(--accent); }
	.gaps h3 { font-size: 1rem; margin: 0.8rem 0 0.4rem; }
	.row-wrap { display: flex; gap: 0.5rem; align-items: center; }
	.row { display: flex; gap: 0.4rem; align-items: baseline; width: 100%; text-align: left; border: 0; border-radius: var(--radius); background: none; padding: 0.3rem 0.4rem; color: var(--fg); }
	.row-wrap .row { width: auto; flex: 1; min-width: 0; }
	.row:hover, .row.open { background: var(--bg); }
	.row code { font-size: 0.75rem; color: var(--muted); }
	.row .t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.g { width: 1rem; text-align: center; }
	.in_progress .g { color: #d29922; }
	.closed .g { color: #2da44e; }
	.blocked .g { color: #cf222e; }
	@media (max-width: 900px) {
		.body.with-bead { grid-template-columns: minmax(0, 1fr); }
		.side { position: fixed; inset: auto 0 0 0; max-height: 70dvh; z-index: 30; border-left: 0; border-top: 1px solid var(--line); box-shadow: 0 -6px 24px rgba(0, 0, 0, 0.18); }
		.q { width: 100%; }
	}
	.chip { display: inline-flex; gap: 0.3rem; align-items: center; padding: 0.05rem 0.5rem; border: 1px solid var(--line); border-radius: 999px; }
	.chip button { border: 0; background: none; padding: 0; color: var(--muted); }
</style>
