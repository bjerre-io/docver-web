<script lang="ts">
	// A bead board as Lists (docver changes/bead-boards.md, 5 and 6): columns Ready ·
	// In progress · Blocked · Open · Closed, a swimlane per lane given (sections of a
	// document, or epics, documents, assignees of a project). A card opens the bead; a
	// lane's label goes where the lane says (its href, or onLane); its caret folds it.
	// The filters apply except status (the columns are that). Bead text is written by
	// agents: plain text only.
	import { SvelteSet } from 'svelte/reactivity';
	import { BOARD_COLUMNS, boardColumns, glyph, driftText, needsRebase, type Bead, type BeadFilter, type Lane } from '../beads.js';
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
	}
	let { beads, filter, lanes, open, onOpen, onLane, lanePrefix = '', laneTitle = () => '', onClearFilter, label }: Props = $props();
	const cols = $derived(boardColumns(beads, filter));
	const shown = $derived(BOARD_COLUMNS.reduce((n, c) => n + cols[c.id].length, 0));
	const total = $derived(new Set(beads.map((b) => b.database + '\n' + b.id)).size);
	const folded = new SvelteSet<string>();
	const fold = (s: string) => (folded.has(s) ? folded.delete(s) : folded.add(s));
</script>

<div class="board" aria-label={label}>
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
					<div class="cell {c.id}" aria-label="{l.label}: {c.label}">
						{#each l.cols[c.id] as b (b.database + b.id)}
							<div class={['card', b.status, { open: open === b.id }]}>
								<button class="main" onclick={() => onOpen(b)} title="Open the bead">
									<span class="top small"><span class="g">{glyph(b.status)}</span><code>{b.id}</code>
										{#if b.priority !== undefined && b.priority !== null}<span class="p">P{b.priority}</span>{/if}
										{#if needsRebase(b)}<span class="drift" title={b.drift ? driftText[b.drift as keyof typeof driftText] : ''}>⟲</span>{/if}
									</span>
									<span class="t">{b.title}</span>
									{#if b.assignee || (c.id === 'closed' && b.close_reason)}
										<span class="who small muted">{c.id === 'closed' && b.close_reason ? b.close_reason : b.assignee}</span>
									{/if}
								</button>
							</div>
						{/each}
					</div>
				{/each}
			{/if}
		{:else}
			<div class="none small muted">No beads match the filters.</div>
		{/each}
	</div>
</div>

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
	.who { display: block; margin-top: 0.15rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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
