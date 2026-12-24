<script lang="ts">
	// One bead (docver changes/bead-boards.md, 4. The bead view): header, where it
	// points (with drift), its text, its dependencies, notes and comments, and the bd
	// commands to act on it. With docs-write (canWrite): claim, priority, assignee and
	// close, through docver's bead gateway as the user (7. Writing). Bead text is
	// written by agents: plain text only.
	import { untrack } from 'svelte';
	import { editURL, ago, enc } from '../format.js';
	import { claimBead, closeBead, updateBead } from '../beadActions.js';
	import { glyph, statusText, driftText, depGroups, type BeadDetail } from '../beads.js';
	import { acceptanceItems, beadMarkdown, eventText, type BeadEvent } from '../beadText.js';
	import { duration, modelName, usd, type Session } from '../sessions.js';
	interface Props {
		database: string;
		id: string;
		set?: string; // the set being edited: its references open on this branch
		branch?: string;
		load: (database: string, id: string) => Promise<BeadDetail>;
		onOpen?: (database: string, id: string) => void; // another bead, from a dependency
		onBack?: () => void;
		initial?: BeadDetail | null; // already loaded (the /b/<id> page)
		canWrite?: boolean; // docs-write: the gateway's actions show
		onChanged?: () => void | Promise<void>; // after an action: the caller reloads its beads
		refresh?: number; // bumped when beads changed elsewhere (live updates): reload in place
	}
	let { database, id, set = '', branch = 'main', load, onOpen, onBack, initial = null, canWrite = false, onChanged, refresh = 0 }: Props = $props();

	let d = $state(null as BeadDetail | null);
	let error = $state('');
	$effect(() => {
		const db = database, bid = id;
		if (initial && initial.id === bid && initial.database === db) {
			d = initial;
			return;
		}
		d = null;
		error = '';
		load(db, bid).then(
			(x) => { if (bid === id) d = x; },
			(e) => { if (bid === id) error = String(e?.message ?? e); }
		);
	});

	// Beads changed elsewhere (docver changes/live-updates.md, 4): the bead shown reloads
	// in place, without the "Loading" in between.
	let seen = untrack(() => refresh);
	$effect(() => {
		if (refresh === seen) return;
		seen = refresh;
		const cur = untrack(() => d);
		if (!cur) return;
		load(cur.database, cur.id).then((x) => { if (x.id === id) d = x; }, () => {});
	});

	// Board v2 (docver changes/board-v2.md 4): a bead that explains itself.
	// Why isn't it ready: the open blockers, nearest first; a blocker that is itself
	// blocked has its own beneath it (at most three deep and twelve beads).
	type Why = { id: string; title: string; status: string; depth: number };
	let why = $state([] as Why[]);
	$effect(() => {
		const cur = d;
		why = [];
		if (!cur || cur.status === 'closed' || cur.ready || !cur.blocked_by?.length) return;
		const db = cur.database;
		let cancelled = false;
		(async () => {
			const out: Why[] = [];
			const seen = new Set([cur.id]);
			const walk = async (ids: string[], depth: number) => {
				for (const bid of ids) {
					if (seen.has(bid) || out.length >= 12) continue;
					seen.add(bid);
					const x = await load(db, bid).catch(() => null);
					out.push({ id: bid, title: x?.title ?? bid, status: x?.status ?? '', depth });
					if (x?.blocked_by?.length && depth < 2) await walk(x.blocked_by, depth + 1);
				}
			};
			await walk(cur.blocked_by!, 0);
			if (!cancelled) why = out;
		})();
		return () => (cancelled = true);
	});
	// Timeline: bd's audit events through docver (newest first), folded after ten.
	let events = $state(null as BeadEvent[] | null);
	let allEvents = $state(false);
	$effect(() => {
		const cur = d;
		events = null;
		if (!cur) return;
		let cancelled = false;
		fetch(`/api/v1/beads/${encodeURIComponent(cur.database)}/${encodeURIComponent(cur.id)}/history`, { credentials: 'same-origin' })
			.then((r) => (r.ok ? r.json() : null))
			.then((x) => { if (!cancelled) events = Array.isArray(x) ? x : null; }, () => {});
		return () => (cancelled = true);
	});
	// Sessions and cost (docver changes/agent-runs.md): the agent sessions that worked
	// this bead and what of each it owns; hidden when there are none.
	let sessions = $state(null as Session[] | null);
	$effect(() => {
		const cur = d;
		sessions = null;
		if (!cur) return;
		let cancelled = false;
		fetch(`/api/v1/sessions?database=${encodeURIComponent(cur.database)}&bead=${encodeURIComponent(cur.id)}`, { credentials: 'same-origin' })
			.then((r) => (r.ok ? r.json() : null))
			.then((x) => { if (!cancelled) sessions = Array.isArray(x?.sessions) ? x.sessions : null; }, () => {});
		return () => (cancelled = true);
	});
	const sessionsCost = $derived(sessions ? sessions.reduce((a, x) => a + (x.bead_cost_usd ?? 0), 0) : 0);
	const shownEvents = $derived(events ? (allEvents ? events : events.slice(0, 10)) : []);
	// The section it implements, quoted at the bead's base (docver_sha), folded after ten lines.
	let quote = $state(null as { content: string; at: string } | null);
	let fullQuote = $state(false);
	$effect(() => {
		const r = d?.refs.find((x) => x.role === 'spec' && x.section && x.docver_sha && x.drift !== 'orphaned');
		quote = null;
		fullQuote = false;
		if (!r) return;
		let cancelled = false;
		fetch(`/api/v1/sets/${encodeURIComponent(r.set)}/files/${enc(r.path)}?ref=${encodeURIComponent(r.docver_sha!)}&section=${encodeURIComponent(r.section)}`, { credentials: 'same-origin' })
			.then((x) => (x.ok ? x.json() : null))
			.then((x) => { if (!cancelled && x?.content) quote = { content: x.content, at: r.docver_sha! }; }, () => {});
		return () => (cancelled = true);
	});
	const quoteLines = $derived(quote ? quote.content.split('\n') : []);
	const acceptance = $derived(d?.acceptance ? acceptanceItems(d.acceptance) : []);

	const groups = $derived(d ? depGroups(d) : []);
	let allComments = $state(false);
	const comments = $derived(d ? (allComments ? d.comments : d.comments.slice(0, 5)) : []);
	// A reference opens its document with this bead still open beside it.
	const refURL = (r: BeadDetail['refs'][number]) => {
		const u = editURL(r.set, r.set === set ? branch : 'main', r.path);
		return u + (u.includes('?') ? '&' : '?') + 'bead=' + encodeURIComponent(id) + (r.section ? '#' + r.section : '');
	};
	const compareURL = (r: BeadDetail['refs'][number]) => `/s/${encodeURIComponent(r.set)}/compare?base=${encodeURIComponent(r.docver_sha ?? '')}&head=main`;
	const when = (iso?: string) => (iso ? `${iso.slice(0, 10)} (${ago(iso)})` : '');

	let copied = $state('');
	async function copy(what: string, text: string) {
		await navigator.clipboard.writeText(text).catch(() => {});
		copied = what;
		setTimeout(() => (copied = ''), 1500);
	}
	// Acting through the gateway; the bead is reloaded after each action.
	let busy = $state(false);
	let actError = $state('');
	let assignee = $state('');
	let closing = $state(false);
	let reason = $state('');
	$effect(() => {
		assignee = d?.assignee ?? '';
	});
	async function act(f: () => Promise<unknown>) {
		if (!d) return;
		const db = d.database, bid = d.id;
		busy = true;
		actError = '';
		try {
			await f();
			const x = await load(db, bid);
			if (bid === id) d = x;
			await onChanged?.();
		} catch (e) {
			actError = String((e as Error)?.message ?? e);
		} finally {
			busy = false;
		}
	}
	const claim = () => act(() => claimBead(d!.database, d!.id));
	const setPriority = (p: number) => act(() => updateBead(d!.database, d!.id, { priority: p }));
	const setAssignee = () => act(() => updateBead(d!.database, d!.id, { assignee: assignee.trim() }));
	const setStatus = (s: 'open' | 'in_progress' | 'blocked') => act(() => updateBead(d!.database, d!.id, { status: s }));
	async function close(e: SubmitEvent) {
		e.preventDefault();
		if (!reason.trim()) return;
		await act(() => closeBead(d!.database, d!.id, reason.trim()));
		if (!actError) closing = false;
	}
	const shareURL = $derived(typeof location === 'undefined' ? `/b/${id}` : `${location.origin}/b/${id}`);
</script>

<div class="bead-view small">
	<div class="top">
		{#if onBack}<button class="back" onclick={onBack} aria-label="Back to the list">← Beads</button>{/if}
		<button class="copy" onclick={() => copy('link', shareURL)} title="Copy a link to this bead: {shareURL}">{copied === 'link' ? 'copied' : 'Copy link'}</button>
	</div>
	{#if error}
		<p class="muted">Couldn't load {id}: {error}</p>
	{:else if !d}
		<p class="muted">Loading {id}…</p>
	{:else}
		<header>
			<h3 class="title {d.status}"><span class="g">{glyph(d.status)}</span> {d.title}</h3>
			<div class="facts">
				<code>{d.id}</code>
				<span class="st {d.status}">{statusText[d.status] ?? d.status}</span>
				{#if d.ready}<span class="ready">ready</span>{/if}
				{#if d.priority !== undefined && d.priority !== null}<span>P{d.priority}</span>{/if}
				<span>{d.issue_type}</span>
				{#if d.assignee}<span>{d.assignee}</span>{/if}
				{#each d.labels ?? [] as l (l)}<span class="label">{l}</span>{/each}
			</div>
			<dl class="dates muted">
				{#if d.created_at}<dt>Created</dt><dd>{when(d.created_at)}</dd>{/if}
				<dt>Updated</dt><dd>{when(d.updated_at)}</dd>
				{#if d.closed_at}<dt>Closed</dt><dd>{when(d.closed_at)}{d.close_reason ? `: ${d.close_reason}` : ''}</dd>{/if}
			</dl>
		</header>

		<section>
			<h4>Points at</h4>
			{#each d.refs as r (r.set + r.ref + r.role)}
				<div class="ref" title={r.drift !== 'current' ? `${r.drift}: ${driftText[r.drift]}` : 'up to date with the design'}>
					<a href={refURL(r)}>{r.set === set ? '' : `${r.set}: `}{r.path}{r.heading ? ` › ${r.heading}` : r.section ? ` #${r.section}` : ''}</a>
					{#if r.role !== 'spec'}<span class="muted">{r.role}</span>{/if}
					{#if r.drift !== 'current'}
						<span class="drift">{r.drift === 'orphaned' ? 'gone' : `⟲ ${r.drift}`}</span>
						{#if r.docver_sha && r.drift !== 'orphaned'}<a class="cmp" href={compareURL(r)}>Compare</a>{/if}
					{/if}
					{#if r.item}<div class="muted item">item: {r.item}</div>{/if}
				</div>
			{:else}
				<p class="muted">Nothing in docver: unplanned work.</p>
			{/each}
		</section>

		{#if why.length}
			<section class="why" aria-label="Why it isn't ready">
				<h4>Why isn't it ready?</h4>
				<p class="muted">It waits for:</p>
				{#each why as w (w.id)}
					<button class="dep {w.status}" style="margin-left:{w.depth * 1.1}rem" disabled={!onOpen} onclick={() => onOpen?.(d!.database, w.id)} title="{w.id}{w.status ? ` · ${statusText[w.status] ?? w.status}` : ''}">
						<span class="g">{w.status ? glyph(w.status) : '?'}</span><span class="t">{w.depth ? '↳ ' : ''}{w.title}</span><code>{w.id}</code>
					</button>
				{/each}
			</section>
		{/if}

		{#if quote}
			<section class="quote" aria-label="The section it implements">
				<h4>The section it implements <span class="muted">at {quote.at.slice(0, 7)}</span></h4>
				<blockquote class="md">{@html beadMarkdown(fullQuote ? quote.content : quoteLines.slice(0, 10).join('\n'))}</blockquote>
				{#if quoteLines.length > 10}<button class="link" onclick={() => (fullQuote = !fullQuote)}>{fullQuote ? 'Less' : `All ${quoteLines.length} lines`}</button>{/if}
			</section>
		{/if}

		{#if d.description}<section><h4>Description</h4><div class="md">{@html beadMarkdown(d.description)}</div></section>{/if}
		{#if acceptance.length}
			<section>
				<h4>Acceptance</h4>
				<ul class="check" aria-label="Acceptance criteria">
					{#each acceptance as a, i (i)}<li><input type="checkbox" disabled checked={d.status === 'closed'} aria-label={a} /> <span>{a}</span></li>{/each}
				</ul>
			</section>
		{/if}
		{#if d.design}<section><h4>Design</h4><div class="md">{@html beadMarkdown(d.design)}</div></section>{/if}

		{#if groups.length}
			<section>
				<h4>Dependencies</h4>
				{#each groups as g (g.label)}
					<div class="dep-group">
						<div class="muted dl">{g.label}</div>
						{#each g.edges as e (e.id + e.type)}
							<button class="dep {e.status ?? ''}" disabled={!onOpen} onclick={() => onOpen?.(d!.database, e.id)} title="{e.id}{e.status ? ` · ${statusText[e.status] ?? e.status}` : ''}{e.ready ? ' · ready' : ''}">
								<span class="g">{e.status ? glyph(e.status) : '?'}</span>
								<span class="t">{e.title ?? e.id}</span>
								<code>{e.id}</code>
							</button>
						{/each}
					</div>
				{/each}
			</section>
		{/if}

		{#if d.notes}<section><h4>Notes</h4><div class="md">{@html beadMarkdown(d.notes)}</div></section>{/if}
		<section>
			<h4>Comments{d.comments.length ? ` (${d.comments.length})` : ''}</h4>
			{#each comments as c, i (i)}
				<div class="comment"><div class="muted">{c.author} · {when(c.created_at)}</div><p class="text">{c.text}</p></div>
			{:else}
				<p class="muted">{d.live ? 'No comments.' : 'Not available now.'}</p>
			{/each}
			{#if d.comments.length > 5}<button class="link" onclick={() => (allComments = !allComments)}>{allComments ? 'Fewer' : `All ${d.comments.length}`}</button>{/if}
		</section>
		{#if sessions?.length}
			<section class="sessions" aria-label="Sessions">
				<h4>Sessions <span class="muted" data-testid="bead-cost">{usd(sessionsCost)}</span></h4>
				<ul>
					{#each sessions as x (x.id)}
						<li>
							<a href="/sessions/{encodeURIComponent(x.id)}">{x.agent}</a>
							<span class="muted">· {x.models.map(modelName).join(', ')} · <span title={x.started_at}>{ago(x.started_at)}</span>{x.ended_at ? ` · ${duration(x.started_at, x.ended_at)}` : ''}</span>
							{#if x.bead_cost_usd}<span class="cost">{usd(x.bead_cost_usd)}</span>{:else}<span class="muted">mentioned</span>{/if}
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		{#if events?.length}
			<section class="timeline" aria-label="Timeline">
				<h4>Timeline</h4>
				<ol>
					{#each shownEvents as e (e.id)}
						<li><span class="what">{eventText(e)}</span> <span class="muted">· {e.actor} · <span title={e.created_at}>{ago(e.created_at)}</span></span></li>
					{/each}
				</ol>
				{#if events.length > 10}<button class="link" onclick={() => (allEvents = !allEvents)}>{allEvents ? 'Fewer' : `All ${events.length}`}</button>{/if}
			</section>
		{/if}
		{#if !d.live}<p class="muted stale" title={d.live_error}>Notes and comments couldn't be read from beads just now; the rest is as of {d.source.read_at?.slice(0, 16).replace('T', ' ') ?? 'the last read'}.</p>{/if}

		{#if canWrite}
			<section class="act" aria-label="Act on this bead">
				<h4>Act</h4>
				<div class="act-row">
					{#if d.status !== 'closed' && d.status !== 'in_progress'}<button disabled={busy} onclick={claim} title="Assign it to you and start it (bd update --claim)">Claim</button>{/if}
					{#if d.status === 'closed'}<button disabled={busy} onclick={() => setStatus('open')}>Reopen</button>{/if}
					{#if d.status === 'in_progress'}<button disabled={busy} onclick={() => setStatus('open')} title="Back to open">Stop</button>{/if}
					{#if d.status !== 'closed' && d.status !== 'blocked'}<button disabled={busy} onclick={() => setStatus('blocked')}>Block</button>{/if}
					{#if d.status === 'blocked'}<button disabled={busy} onclick={() => setStatus('open')}>Unblock</button>{/if}
					{#if d.status !== 'closed'}<button disabled={busy} onclick={() => ((closing = !closing), (reason = ''))} aria-expanded={closing}>Close…</button>{/if}
				</div>
				{#if closing}
					<form class="act-row" onsubmit={close}>
						<input bind:value={reason} placeholder="Why: what was done" aria-label="Reason for closing" required />
						<button type="submit" class="primary" disabled={busy || !reason.trim()}>Close bead</button>
					</form>
				{/if}
				<div class="act-row">
					<label>Priority
						<select value={d.priority ?? 2} disabled={busy} onchange={(e) => setPriority(Number(e.currentTarget.value))} aria-label="Priority">
							{#each [0, 1, 2, 3, 4] as p (p)}<option value={p}>P{p}</option>{/each}
						</select>
					</label>
					<form class="who" onsubmit={(e) => { e.preventDefault(); setAssignee(); }}>
						<input bind:value={assignee} placeholder="nobody" aria-label="Assignee" disabled={busy} />
						<button type="submit" disabled={busy || assignee.trim() === (d.assignee ?? '')}>Assign</button>
					</form>
				</div>
				{#if actError}<p class="bad" role="alert">{actError}</p>{/if}
			</section>
		{/if}

		<section class="actions">
			<h4>Commands</h4>
			{#each [['show', `bd show ${d.id}`], ['claim', `bd update ${d.id} --claim`], ['close', `bd close ${d.id} --reason "…"`]] as [k, cmd] (k)}
				<button class="cmd" onclick={() => copy(k, cmd)} title="Copy"><code>{cmd}</code><span class="muted">{copied === k ? 'copied' : 'copy'}</span></button>
			{/each}
		</section>
	{/if}
</div>

<style>
	.bead-view { padding: 0 0.1rem; }
	.top { display: flex; justify-content: space-between; margin-bottom: 0.4rem; }
	.top button { border: 0; background: none; padding: 0.1rem 0.2rem; color: var(--muted); }
	.top button:hover { color: var(--fg); }
	h3.title { font-size: 0.95rem; margin: 0 0 0.3rem; line-height: 1.3; }
	h3.title.closed { color: var(--muted); }
	.g { display: inline-block; width: 1rem; text-align: center; }
	.title.in_progress .g, .dep.in_progress .g { color: #d29922; }
	.title.closed .g, .dep.closed .g { color: #2da44e; }
	.title.blocked .g, .dep.blocked .g { color: #cf222e; }
	.facts { display: flex; flex-wrap: wrap; gap: 0.3rem; align-items: baseline; }
	.facts span { border: 1px solid var(--line); border-radius: 999px; padding: 0 0.45rem; font-size: 0.72rem; }
	.facts .ready { border-color: #2da44e; color: #2da44e; }
	.facts .label { background: var(--line); }
	.dates { display: grid; grid-template-columns: auto 1fr; gap: 0 0.5rem; margin: 0.4rem 0 0; font-size: 0.72rem; }
	.dates dd { margin: 0; }
	section { margin-top: 0.9rem; }
	h4 { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); margin: 0 0 0.25rem; }
	.ref { padding: 0.1rem 0; }
	.ref a { overflow-wrap: anywhere; }
	.ref .drift { color: #cf222e; font-size: 0.72rem; margin-left: 0.3rem; }
	.ref .cmp { font-size: 0.72rem; margin-left: 0.3rem; }
	.item { font-size: 0.72rem; }
	.text { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; }
	.md { overflow-wrap: anywhere; }
	.md :global(p) { margin: 0 0 0.45rem; }
	.md :global(ul), .md :global(ol) { margin: 0 0 0.45rem; padding-left: 1.2rem; }
	.md :global(pre) { overflow: auto; padding: 0.4rem; background: var(--bg2); border-radius: var(--radius); }
	.md :global(code) { font-size: 0.85em; }
	.md :global(h1), .md :global(h2), .md :global(h3), .md :global(h4) { font-size: 1em; margin: 0.4rem 0 0.25rem; }
	blockquote.md { margin: 0; padding: 0.3rem 0 0.3rem 0.7rem; border-left: 3px solid var(--line); }
	.check { list-style: none; padding: 0; margin: 0; }
	.check li { display: flex; gap: 0.4rem; align-items: baseline; margin-bottom: 0.2rem; }
	.timeline ol { list-style: none; padding: 0; margin: 0; }
	.sessions ul { list-style: none; padding: 0; margin: 0; }
	.sessions li { margin-bottom: 0.2rem; }
	.sessions .cost { float: right; font-variant-numeric: tabular-nums; }
	.timeline li { margin-bottom: 0.2rem; }
	.dep-group { margin-bottom: 0.3rem; }
	.dl { font-size: 0.72rem; }
	button.dep { display: flex; width: 100%; gap: 0.3rem; align-items: baseline; border: 0; background: none; padding: 0.1rem 0.2rem; text-align: left; color: var(--fg); border-radius: var(--radius); }
	button.dep:hover:not(:disabled) { background: var(--line); }
	button.dep .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	button.dep.closed .t { color: var(--muted); text-decoration: line-through; }
	button.dep code, .facts code { font-size: 0.72rem; color: var(--muted); }
	.comment { margin-bottom: 0.5rem; }
	.comment .muted { font-size: 0.72rem; }
	.stale { font-size: 0.72rem; }
	button.link { border: 0; background: none; padding: 0; color: var(--accent); cursor: pointer; }
	button.cmd { display: flex; width: 100%; justify-content: space-between; gap: 0.4rem; border: 1px solid var(--line); background: none; border-radius: var(--radius); padding: 0.2rem 0.4rem; margin-bottom: 0.25rem; text-align: left; }
	button.cmd code { font-size: 0.72rem; overflow-wrap: anywhere; }
	button.cmd:hover { border-color: var(--muted); }
	.act-row { display: flex; flex-wrap: wrap; gap: 0.35rem; align-items: center; margin-bottom: 0.35rem; }
	.act-row input { flex: 1; min-width: 6rem; }
	.act-row .who { display: flex; gap: 0.3rem; flex: 1; min-width: 10rem; }
	.act .bad { color: #cf222e; margin: 0.2rem 0 0; }
	@media (pointer: coarse) {
		button.dep { padding: 0.35rem 0.2rem; }
	}
</style>
