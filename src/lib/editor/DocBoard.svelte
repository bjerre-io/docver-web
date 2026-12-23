<script lang="ts">
	// The document board, Lists (docver changes/bead-boards.md, 5. The document board):
	// the document's beads in columns Ready · In progress · Blocked · Open · Closed. A card
	// opens the bead view in the right panel; its section label goes back to the document
	// at that heading. The Beads tab's filters apply (not status: the columns are that).
	// Bead text is written by agents: plain text only.
	import { BOARD_COLUMNS, boardColumns, glyph, driftText, needsRebase, type Bead, type BeadFilter } from '../beads.js';
	interface Props {
		beads: Bead[];
		filter: BeadFilter;
		headings: { slug: string; text: string }[];
		open: string | null; // the id of the bead open in the panel
		onOpen: (b: Bead) => void;
		onSection: (slug: string) => void;
		onClearFilter: () => void;
	}
	let { beads, filter, headings, open, onOpen, onSection, onClearFilter }: Props = $props();
	const cols = $derived(boardColumns(beads, filter));
	const shown = $derived(BOARD_COLUMNS.reduce((n, c) => n + cols[c.id].length, 0));
	const total = $derived(new Set(beads.map((b) => b.database + '\n' + b.id)).size);
	const headingText = $derived(new Map(headings.map((h) => [h.slug, h.text])));
	const sectionLabel = (b: Bead) => (b.section ? (headingText.get(b.section) ?? b.heading ?? b.section) : 'Whole document');
</script>

<div class="board" aria-label="Beads of this document by status">
	{#if shown < total}
		<div class="hidden small muted">{total - shown} hidden by the filters · <button class="link" onclick={onClearFilter}>clear</button></div>
	{/if}
	<div class="cols">
		{#each BOARD_COLUMNS as c (c.id)}
			<section class="col {c.id}" aria-label={c.label}>
				<h3 class="small">{c.label} <span class="muted">{cols[c.id].length}</span></h3>
				{#each cols[c.id] as b (b.database + b.id)}
					<div class="card {b.status}" class:open={open === b.id}>
						<button class="main" onclick={() => onOpen(b)} title="Open in the panel">
							<span class="top small"><span class="g">{glyph(b.status)}</span><code>{b.id}</code>
								{#if b.priority !== undefined && b.priority !== null}<span class="p">P{b.priority}</span>{/if}
								{#if needsRebase(b)}<span class="drift" title={b.drift ? driftText[b.drift as keyof typeof driftText] : ''}>⟲</span>{/if}
							</span>
							<span class="t">{b.title}</span>
							{#if b.assignee || (c.id === 'closed' && b.close_reason)}
								<span class="who small muted">{c.id === 'closed' && b.close_reason ? b.close_reason : b.assignee}</span>
							{/if}
						</button>
						<button class="sec small" onclick={() => onSection(b.section)} title="Show it in the document">§ {sectionLabel(b)}</button>
					</div>
				{:else}
					<div class="empty small muted">none</div>
				{/each}
			</section>
		{/each}
	</div>
</div>

<style>
	.board { min-height: 0; min-width: 0; overflow: auto; padding: 0.8rem 1rem 30vh; background: var(--bg2); }
	.hidden { margin-bottom: 0.5rem; }
	button.link { border: 0; background: none; padding: 0; color: var(--accent); }
	.cols { display: grid; grid-template-columns: repeat(5, minmax(200px, 1fr)); gap: 0.7rem; align-items: start; }
	.col { min-width: 0; }
	.col h3 { margin: 0 0 0.4rem; font-weight: 600; text-transform: none; }
	.col.ready h3 { color: var(--ok, #2da44e); }
	.card { background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); margin-bottom: 0.45rem; overflow: hidden; }
	.card.open { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
	.card.closed { opacity: 0.65; }
	.card button { display: block; width: 100%; text-align: left; border: 0; border-radius: 0; background: none; color: var(--fg); }
	.main { padding: 0.45rem 0.55rem 0.3rem; }
	.main:hover, .sec:hover { background: var(--bg2); }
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
	.sec { padding: 0.2rem 0.55rem 0.35rem; color: var(--muted) !important; border-top: 1px solid var(--line) !important; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.empty { padding: 0.3rem 0.2rem; }
	@media (pointer: coarse) {
		.main { padding: 0.6rem 0.6rem 0.4rem; }
		.sec { padding: 0.45rem 0.6rem; }
	}
	@media (max-width: 760px) {
		.board { padding: 0.6rem 0.5rem 30vh; }
		.cols { grid-template-columns: repeat(5, 78vw); }
	}
</style>
