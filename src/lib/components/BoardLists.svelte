<script lang="ts">
	// A bead board as Lists (docver changes/bead-boards.md, 5 and 6): columns Ready ·
	// In progress · Blocked · Open · Closed, a swimlane per lane given (sections of a
	// document, or epics, documents, assignees of a project). A card opens the bead; a
	// lane's label goes where the lane says (its href, or onLane); its caret folds it.
	// The filters apply except status (the columns are that). Bead text is written by
	// agents: plain text only. With docs-write (canWrite), a card dragged to another
	// column claims, starts, blocks, reopens or closes it through docver's bead gateway
	// (7. Writing); by touch, a long press picks it up, as in the sidebar tree.
	import { SvelteSet } from 'svelte/reactivity';
	import { ago } from '../format.js';
	import { usd } from '../sessions.js';
	import { BOARD_COLUMNS, boardColumns, cardFacts, glyph, driftText, needsRebase, type Bead, type BeadFilter, type BoardColumn, type Lane } from '../beads.js';
	import { columnMove, moveText, runMove, type Move } from '../beadActions.js';
	import { touchDrag } from '../touchDrag.js';
	import { movedCards } from '../liveEvents.js';
	import { untrack } from 'svelte';
	interface Props {
		beads: Bead[]; // all of them, before the filters (for the counts)
		filter: BeadFilter;
		lanes: Lane[];
		open: string | null; // the id of the bead open
		onOpen: (b: Bead) => void;
		onLane?: (l: Lane) => void;
		lanePrefix?: string;
		laneTitle?: (l: Lane) => string;
		onClearFilter: () => void;
		label: string;
		canWrite?: boolean; // docs-write: cards can be dragged between columns
		onChanged?: () => void | Promise<void>; // after a move: reload the beads
		all?: Bead[]; // every bead known, to name a card's epic and blockers (default: beads)
		showWhere?: boolean; // name the section a card implements (the project board)
		costs?: Map<string, number>; // database\nid → its sessions' cost, epics rolled up
	}
	let { beads, filter, lanes, open, onOpen, onLane, lanePrefix = '', laneTitle = () => '', onClearFilter, label, canWrite = false, onChanged, all, showWhere = false, costs }: Props = $props();
	// Cards explain themselves (docver changes/board-v2.md 4); bead text stays plain text.
	const known = $derived(new Map((all ?? beads).map((b) => [b.database + '\n' + b.id, b])));
	const facts = $derived(new Map(beads.map((b) => [b.database + '\n' + b.id, cardFacts(b, known, showWhere)])));
	const age = (b: Bead) => (b.created_at ? ago(b.created_at) : '');
	function openId(b: Bead, id: string) {
		onOpen(known.get(b.database + '\n' + id) ?? ({ ...b, id, title: id } as Bead));
	}
	const cols = $derived(boardColumns(beads, filter));
	const shown = $derived(BOARD_COLUMNS.reduce((n, c) => n + cols[c.id].length, 0));
	const total = $derived(new Set(beads.map((b) => b.database + '\n' + b.id)).size);
	const folded = new SvelteSet<string>();
	const fold = (s: string) => (folded.has(s) ? folded.delete(s) : folded.add(s));

	// Moving cards between columns.
	const keyOf = (b: Bead) => b.database + '\n' + b.id;
	// A card that changed column (here or elsewhere: live updates) is highlighted for a
	// moment, so a reloaded board doesn't just jump (docver changes/live-updates.md, 4).
	const moved = new SvelteSet<string>();
	let lastCols = new Map<string, string>();
	$effect(() => {
		const now = new Map<string, string>();
		for (const c of BOARD_COLUMNS) for (const b of cols[c.id]) now.set(keyOf(b), c.id);
		const keys = movedCards(lastCols, now);
		lastCols = now;
		if (!keys.length) return;
		untrack(() => keys.forEach((k) => moved.add(k)));
		setTimeout(() => keys.forEach((k) => moved.delete(k)), 2500);
	});
	const byKey = $derived(new Map(beads.map((b) => [keyOf(b), b])));
	let dragging: string | null = $state(null);
	let over: BoardColumn | null = $state(null);
	let ghost: { label: string; x: number; y: number } | null = $state(null);
	let busy: string | null = $state(null);
	let status = $state('');
	let failed = $state(false);
	let closing: { b: Bead; m: Move } | null = $state(null);
	let reason = $state('');
	let dialog: HTMLDialogElement | undefined = $state();

	async function act(b: Bead, m: Move, to: BoardColumn, why = '') {
		busy = keyOf(b);
		status = '';
		failed = false;
		try {
			await runMove(b, m, why);
			status = moveText(b.id, m, to);
			await onChanged?.();
		} catch (e) {
			failed = true;
			status = `${b.id}: ${String((e as Error)?.message ?? e)}`;
		} finally {
			busy = null;
		}
	}
	function drop(key: string | null, to: BoardColumn | null) {
		dragging = over = null;
		const b = key ? byKey.get(key) : undefined;
		if (!b || !to || busy) return;
		const m = columnMove(b, to);
		if (!m) return;
		if (m.kind === 'close') {
			closing = { b, m };
			reason = '';
			dialog?.showModal();
			return;
		}
		act(b, m, to);
	}
	function confirmClose(e: SubmitEvent) {
		e.preventDefault();
		const c = closing;
		if (!c || !reason.trim()) return;
		dialog?.close();
		closing = null;
		act(c.b, c.m, 'closed', reason.trim());
	}
	let board: HTMLElement | undefined = $state();
	$effect(() => {
		const el = board;
		if (!el || !canWrite) return;
		return touchDrag<BoardColumn>(el, {
			pick: (t) => {
				const card = t.closest<HTMLElement>('[data-card]');
				const b = card ? byKey.get(card.dataset.card!) : undefined;
				return b ? { key: card!.dataset.card!, label: `${b.id} ${b.title}`.slice(0, 40) } : null;
			},
			target: (x, y) => {
				const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-col]');
				return cell && el.contains(cell) ? (cell.dataset.col as BoardColumn) : null;
			},
			onPick: (k) => (dragging = k),
			onGhost: (g) => (ghost = g),
			onOver: (c) => (over = c),
			onDrop: (k, c) => drop(k, c),
			onCancel: () => (dragging = over = null),
			sideways: true
		});
	});
</script>

<div class="board" aria-label={label} bind:this={board}>
	{#if status}<div class={['status small', { bad: failed }]} role="status">{status}</div>{/if}
	{#if shown < total}
		<div class="hidden small muted">{total - shown} hidden by the filters · <button class="link" onclick={onClearFilter}>clear</button></div>
	{/if}
	<div class="grid">
		{#each BOARD_COLUMNS as c (c.id)}
			<h3 class="col-head small {c.id}">{c.label} <span class="muted">{cols[c.id].length}</span></h3>
		{/each}
		{#each lanes as l (l.key)}
			<div class={['lane-head', { gone: l.gone }]}>
				<button class="caret" aria-expanded={!folded.has(l.key)} aria-label="Fold {l.label}" onclick={() => fold(l.key)}>{folded.has(l.key) ? '▸' : '▾'}</button>
				{#if l.href}
					<a class="sec small" href={l.href} title={laneTitle(l)}>{lanePrefix}{l.label}</a>
				{:else if onLane}
					<button class="sec small" onclick={() => onLane(l)} title={laneTitle(l)}>{lanePrefix}{l.label}</button>
				{:else}
					<span class="sec small">{lanePrefix}{l.label}</span>
				{/if}
				<span class="small muted">{l.n}</span>
			</div>
			{#if !folded.has(l.key)}
				{#each BOARD_COLUMNS as c (c.id)}
					<div class={['cell', c.id, { 'drop-into': dragging !== null && over === c.id }]} aria-label="{l.label}: {c.label}" data-col={c.id}
						ondragover={(e) => { if (dragging) { e.preventDefault(); over = c.id; } }}
						ondragleave={() => { if (over === c.id) over = null; }}
						ondrop={(e) => { e.preventDefault(); drop(dragging, c.id); }}>
						{#each l.cols[c.id] as b (b.database + b.id)}
							<div class={['card', b.status, { open: open === b.id, dragging: dragging === keyOf(b), busy: busy === keyOf(b), moved: moved.has(keyOf(b)) }]}
								data-card={keyOf(b)} draggable={canWrite && !busy}
								ondragstart={(e) => { dragging = keyOf(b); e.dataTransfer?.setData('text/plain', b.id); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; }}
								ondragend={() => (dragging = over = null)}>
								<button class="main" onclick={() => onOpen(b)} title="Open the bead">
									<span class="top small"><span class="g">{glyph(b.status)}</span><code>{b.id}</code>
										{#if b.priority !== undefined && b.priority !== null}<span class="p">P{b.priority}</span>{/if}
										{#if needsRebase(b)}<span class="drift" title={b.drift ? driftText[b.drift as keyof typeof driftText] : ''}>⟲</span>{/if}
									</span>
									<span class="t">{b.title}</span>
									{#if facts.get(keyOf(b))!.summary}<span class="sum small muted">{facts.get(keyOf(b))!.summary}</span>{/if}
									{#if facts.get(keyOf(b))!.epic || facts.get(keyOf(b))!.where}
										<span class="ctx small muted">{#if facts.get(keyOf(b))!.epic}<span class="epic" title="Epic">◆ {facts.get(keyOf(b))!.epic}</span>{/if}{#if facts.get(keyOf(b))!.where}<span class="where" title="The section it implements">§ {facts.get(keyOf(b))!.where}</span>{/if}</span>
									{/if}
									{#if facts.get(keyOf(b))!.labels.length}
										<span class="labels">{#each facts.get(keyOf(b))!.labels as l (l)}<span class="label">{l}</span>{/each}{#if facts.get(keyOf(b))!.moreLabels}<span class="label more" title={(b.labels ?? []).slice(3).join(', ')}>+{facts.get(keyOf(b))!.moreLabels}</span>{/if}</span>
									{/if}
									<span class="who small muted">
										{#if c.id === 'closed' && b.close_reason}{b.close_reason}{:else}{#if b.assignee}<span>{b.assignee}</span>{/if}{#if age(b)}<span class="age" title="Created {b.created_at}">{age(b)}</span>{/if}{/if}{#if costs?.get(keyOf(b))}<span class="cost" title="API-equivalent cost of its agent sessions">{usd(costs.get(keyOf(b)))}</span>{/if}
									</span>
								</button>
								{#if facts.get(keyOf(b))!.waits.length}
									<div class="waits small">waits for {#each facts.get(keyOf(b))!.waits as w, i (w)}{#if i}, {/if}<button class="link" onclick={() => openId(b, w)} title="Open {w}">{w}</button>{/each}</div>
								{/if}
							</div>
						{/each}
					</div>
				{/each}
			{/if}
		{:else}
			<div class="none small muted">No beads match the filters.</div>
		{/each}
	</div>
	{#if ghost}<div class="ghost small" style="left:{ghost.x}px;top:{ghost.y}px">{ghost.label}</div>{/if}
</div>

<dialog bind:this={dialog} class="close-dialog" aria-label="Close a bead" onclose={() => (closing = null)}>
	<form onsubmit={confirmClose}>
		<p class="small">Close <code>{closing?.b.id}</code> {closing?.b.title}</p>
		<label class="small">Why: what was done, or why it's no longer needed
			<input bind:value={reason} required placeholder="Reason" aria-label="Reason for closing" />
		</label>
		<div class="row">
			<button type="button" onclick={() => dialog?.close()}>Cancel</button>
			<button type="submit" class="primary" disabled={!reason.trim()}>Close bead</button>
		</div>
	</form>
</dialog>

<style>
	.board { min-height: 0; min-width: 0; overflow: auto; padding: 0.8rem 1rem 30vh; background: var(--bg2); }
	.hidden { margin-bottom: 0.5rem; }
	button.link { border: 0; background: none; padding: 0; color: var(--accent); }
	.grid { display: grid; grid-template-columns: repeat(5, minmax(200px, 1fr)); column-gap: 0.7rem; align-items: start; }
	.col-head { position: sticky; top: -0.8rem; z-index: 1; margin: 0; padding: 0.3rem 0; background: var(--bg2); font-weight: 600; text-transform: none; }
	.col-head.ready { color: var(--ok, #2da44e); }
	.lane-head { grid-column: 1 / -1; display: flex; align-items: center; gap: 0.3rem; margin: 0.5rem 0 0.35rem; padding-top: 0.4rem; border-top: 1px solid var(--line); position: sticky; left: 0; }
	.lane-head button { border: 0; background: none; padding: 0.1rem 0.25rem; color: var(--fg); }
	.lane-head .sec { font-weight: 600; text-align: left; color: var(--fg); text-decoration: none; padding: 0.1rem 0.25rem; }
	.lane-head .sec:hover { color: var(--accent); }
	.lane-head .caret { width: 1.3rem; color: var(--muted); }
	.lane-head.gone .sec { color: var(--muted); text-decoration: line-through; }
	.cell { min-width: 0; min-height: 0.5rem; }
	.none { grid-column: 1 / -1; padding: 1rem 0; }
	.card { background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); margin-bottom: 0.45rem; overflow: hidden; }
	.card.open { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
	.card.closed { opacity: 0.65; }
	.card[draggable='true'] { cursor: grab; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
	.card.dragging, .card.busy { opacity: 0.4; }
	.card.moved { animation: moved 2.5s ease-out; }
	@keyframes moved { from { box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 60%, transparent); } to { box-shadow: 0 0 0 0 transparent; } }
	.cell.drop-into { outline: 2px dashed var(--accent); outline-offset: 2px; border-radius: var(--radius); min-height: 3rem; }
	.status { margin-bottom: 0.5rem; color: var(--muted); }
	.status.bad { color: #cf222e; }
	.ghost { position: fixed; z-index: 40; transform: translate(-50%, -140%); pointer-events: none; padding: 0.25rem 0.6rem; border-radius: var(--radius); background: var(--accent); color: #fff; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25); white-space: nowrap; }
	.close-dialog { border: 1px solid var(--line); border-radius: var(--radius); background: var(--bg); color: var(--fg); max-width: min(28rem, 92vw); }
	.close-dialog label { display: block; }
	.close-dialog input { display: block; width: 100%; margin-top: 0.3rem; }
	.close-dialog .row { display: flex; justify-content: flex-end; gap: 0.5rem; margin-top: 0.8rem; }
	.card button.main { display: block; width: 100%; text-align: left; border: 0; border-radius: 0; background: none; color: var(--fg); }
	.main { padding: 0.45rem 0.55rem 0.3rem; }
	.main:hover { background: var(--bg2); }
	.top { display: flex; gap: 0.35rem; align-items: baseline; }
	.top code { font-size: 0.75rem; color: var(--muted); }
	.p { margin-left: auto; font-size: 0.72rem; border: 1px solid var(--line); border-radius: 999px; padding: 0 0.35rem; }
	.drift { color: #cf222e; }
	.g { width: 1rem; text-align: center; }
	.in_progress .g { color: #d29922; }
	.closed .g { color: #2da44e; }
	.blocked .g { color: #cf222e; }
	.t { display: block; margin-top: 0.15rem; line-height: 1.3; overflow-wrap: anywhere; }
	.who { display: flex; gap: 0.5rem; margin-top: 0.15rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.who:empty { display: none; }
	.who .age { margin-left: auto; }
	.who .cost { font-variant-numeric: tabular-nums; color: var(--fg); }
	.sum { display: block; margin-top: 0.1rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.ctx { display: flex; flex-wrap: wrap; gap: 0 0.6rem; margin-top: 0.15rem; }
	.ctx span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
	.ctx .epic { color: var(--accent); }
	.labels { display: flex; flex-wrap: wrap; gap: 0.2rem; margin-top: 0.25rem; }
	.label { font-size: 0.68rem; padding: 0 0.35rem; border-radius: 999px; border: 1px solid var(--line); color: var(--muted); }
	.waits { padding: 0.2rem 0.55rem 0.35rem; color: #cf222e; border-top: 1px dashed var(--line); }
	.waits .link { font-size: inherit; }
	@media (pointer: coarse) {
		.main { padding: 0.6rem 0.6rem 0.4rem; }
		.lane-head button { padding: 0.4rem 0.4rem; }
	}
	@media (max-width: 760px) {
		.board { padding: 0.6rem 0.5rem 30vh; }
		.grid { grid-template-columns: repeat(5, 78vw); }
		.lane-head { width: calc(100vw - 1rem); }
	}
</style>
