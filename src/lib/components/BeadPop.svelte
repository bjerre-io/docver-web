<script lang="ts">
	// The bead pop-up (docver changes/bead-boards.md, 3): one for every bead reference
	// in a document, heading chips, item chips and bead ids in the text alike. It
	// listens on a container for elements with data-bead (one bead) or
	// data-bead-section (a heading's beads): hover opens it on desktop, a tap (or a
	// click on data-bead-pin) pins it, focus opens it from the keyboard, Escape closes.
	// Bead text is written by agents: plain text only.
	import { glyph, statusText, driftText, type Bead, type BeadDetail } from '../beads.js';
	interface Props {
		root: HTMLElement | undefined;
		find: (id: string) => Bead | undefined;
		section?: (slug: string) => Bead[];
		loadDetail?: (database: string, id: string) => Promise<BeadDetail>;
		onOpen: (b: Bead) => void; // the bead view
	}
	let { root, find, section = () => [], loadDetail, onOpen }: Props = $props();

	let beads: Bead[] = $state([]);
	let one = $state(null as Bead | null); // the bead shown in full (a list picks one)
	let detail = $state(null as BeadDetail | null);
	let pos = $state({ top: 0, left: 0 });
	let pinned = $state(false);
	let pop: HTMLElement | undefined = $state();
	let anchor: HTMLElement | null = null;
	let showT: ReturnType<typeof setTimeout> | undefined;
	let hideT: ReturnType<typeof setTimeout> | undefined;
	let lastPointer = 'mouse';
	let quiet = false;

	const targetOf = (e: Event) => (e.target instanceof Element ? (e.target.closest('[data-bead],[data-bead-section]') as HTMLElement | null) : null);
	function beadsOf(el: HTMLElement): Bead[] {
		if (el.dataset.bead) {
			const b = find(el.dataset.bead);
			return b ? [b] : [];
		}
		return el.dataset.beadSection !== undefined ? section(el.dataset.beadSection) : [];
	}
	function place(el: HTMLElement) {
		const r = el.getBoundingClientRect();
		const w = Math.min(320, window.innerWidth - 16);
		pos = { top: Math.min(r.bottom + 6, window.innerHeight - 40), left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) };
	}
	function show(el: HTMLElement, pin: boolean) {
		const bs = beadsOf(el);
		if (!bs.length) return;
		clearTimeout(hideT);
		anchor = el;
		beads = bs;
		select(bs.length === 1 ? bs[0] : null);
		pinned = pin;
		place(el);
	}
	function select(b: Bead | null) {
		one = b;
		detail = null;
		if (b && loadDetail) {
			const id = b.id;
			loadDetail(b.database, b.id).then((d) => { if (one?.id === id) detail = d; }, () => {});
		}
	}
	function hide() {
		clearTimeout(showT);
		beads = [];
		one = null;
		pinned = false;
		anchor = null;
	}

	$effect(() => {
		const el = root;
		if (!el) return;
		const over = (e: PointerEvent) => {
			lastPointer = e.pointerType;
			if (e.pointerType !== 'mouse' || pinned) return;
			const t = targetOf(e);
			if (!t) return;
			clearTimeout(hideT);
			if (t === anchor) return;
			clearTimeout(showT);
			showT = setTimeout(() => show(t, false), 250);
		};
		const out = (e: PointerEvent) => {
			if (e.pointerType !== 'mouse' || pinned || !targetOf(e)) return;
			clearTimeout(showT);
			hideT = setTimeout(hide, 300);
		};
		const down = (e: PointerEvent) => (lastPointer = e.pointerType);
		const click = (e: MouseEvent) => {
			const t = targetOf(e);
			if (!t) return;
			// A tap pins it (a link opens on its second tap); so does a click on a pin target.
			const isLink = t.tagName === 'A';
			if (lastPointer === 'mouse' && isLink && !t.hasAttribute('data-bead-pin')) return;
			if (isLink && pinned && anchor === t) return;
			e.preventDefault();
			show(t, true);
		};
		const focus = (e: FocusEvent) => {
			const t = targetOf(e);
			if (t && !pinned && !quiet) show(t, false);
		};
		el.addEventListener('pointerover', over);
		el.addEventListener('pointerout', out);
		el.addEventListener('pointerdown', down, true);
		el.addEventListener('click', click);
		el.addEventListener('focusin', focus);
		return () => {
			el.removeEventListener('pointerover', over);
			el.removeEventListener('pointerout', out);
			el.removeEventListener('pointerdown', down, true);
			el.removeEventListener('click', click);
			el.removeEventListener('focusin', focus);
		};
	});
	// Escape closes; a tap or click elsewhere closes a pinned pop-up; scrolling closes one that isn't.
	$effect(() => {
		if (!beads.length) return;
		const key = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				const a = anchor;
				hide();
				quiet = true; // focus goes back to the reference without opening it again
				a?.focus?.();
				quiet = false;
			}
		};
		const away = (e: PointerEvent) => {
			if (pop?.contains(e.target as Node) || (anchor && anchor.contains(e.target as Node))) return;
			hide();
		};
		const scroll = () => { if (!pinned) hide(); else if (anchor?.isConnected) place(anchor); };
		document.addEventListener('keydown', key);
		document.addEventListener('pointerdown', away, true);
		window.addEventListener('scroll', scroll, true);
		return () => {
			document.removeEventListener('keydown', key);
			document.removeEventListener('pointerdown', away, true);
			window.removeEventListener('scroll', scroll, true);
		};
	});

	const blockers = $derived((detail?.depends_on ?? []).filter((e) => e.type === 'blocks' && e.status !== 'closed'));
	const parent = $derived(detail?.depends_on.find((e) => e.type === 'parent-child') ?? (one?.parent ? { id: one.parent, title: undefined } : null));
	let copied = $state(false);
	async function copyLink(b: Bead) {
		await navigator.clipboard.writeText(`${location.origin}/b/${b.id}`).catch(() => {});
		copied = true;
		setTimeout(() => (copied = false), 1500);
	}
	const compareURL = (b: Bead) => (b.ref && b.docver_sha ? `/s/${encodeURIComponent(b.ref.slice(7).split('/')[0])}/compare?base=${encodeURIComponent(b.docver_sha)}&head=main` : '');
</script>

{#if beads.length}
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div class="bead-pop small" role="dialog" tabindex="-1" aria-label={one ? `Bead ${one.id}` : 'Beads'} bind:this={pop} style="top:{pos.top}px;left:{pos.left}px"
		onpointerenter={() => clearTimeout(hideT)} onpointerleave={(e) => { if (e.pointerType === 'mouse' && !pinned) hideT = setTimeout(hide, 300); }}>
		{#if one}
			{#if beads.length > 1}<button class="back" onclick={() => select(null)}>← {beads.length} beads</button>{/if}
			<div class="head {one.status}"><span class="g">{glyph(one.status)}</span><span class="t">{one.title}</span></div>
			<div class="facts">
				<code>{one.id}</code>
				<span>{statusText[one.status] ?? one.status}</span>
				{#if one.priority !== undefined && one.priority !== null}<span>P{one.priority}</span>{/if}
				{#if one.assignee}<span>{one.assignee}</span>{/if}
			</div>
			{#if one.status !== 'closed'}
				{#if blockers.length}
					<div class="line">Blocked by {#each blockers as e, i (e.id)}{i ? ', ' : ''}<code>{e.id}</code>{e.title ? ` ${e.title}` : ''}{/each}</div>
				{:else if one.ready}
					<div class="line ok">Ready: nothing blocks it</div>
				{/if}
			{:else if one.close_reason}
				<div class="line muted">Closed: {one.close_reason}</div>
			{/if}
			{#if parent}<div class="line muted">Epic <code>{parent.id}</code>{parent.title ? ` ${parent.title}` : ''}</div>{/if}
			{#if one.drift && one.drift !== 'current' && one.status !== 'closed'}
				<div class="line drift" title={driftText[one.drift]}>{one.drift === 'orphaned' ? 'Its section is gone' : `⟲ ${one.drift} since it was planned`}
					{#if compareURL(one) && one.drift !== 'orphaned'}· <a href={compareURL(one)}>Compare</a>{/if}</div>
			{/if}
			<div class="actions">
				<button class="primary" onclick={() => { const b = one!; hide(); onOpen(b); }}>Open</button>
				<button onclick={() => copyLink(one!)}>{copied ? 'Copied' : 'Copy link'}</button>
			</div>
		{:else}
			<div class="muted list-h">{beads.length} beads</div>
			{#each beads as b (b.database + b.id)}
				<button class="row {b.status}" onclick={() => select(b)}><span class="g">{glyph(b.status)}</span><span class="t">{b.title}</span><code>{b.id}</code></button>
			{/each}
		{/if}
	</div>
{/if}

<style>
	.bead-pop { position: fixed; z-index: 50; width: min(320px, calc(100vw - 16px)); background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: 0 6px 18px rgba(0, 0, 0, 0.16); padding: 0.5rem 0.6rem; }
	.head { display: flex; gap: 0.35rem; font-weight: 600; line-height: 1.3; }
	.head .t { overflow-wrap: anywhere; }
	.g { flex: none; width: 1rem; text-align: center; }
	.in_progress .g { color: #d29922; }
	.closed .g { color: #2da44e; }
	.blocked .g { color: #cf222e; }
	.facts { display: flex; flex-wrap: wrap; gap: 0.3rem; margin: 0.3rem 0; align-items: baseline; }
	.facts span { border: 1px solid var(--line); border-radius: 999px; padding: 0 0.4rem; font-size: 0.72rem; }
	code { font-size: 0.72rem; color: var(--muted); }
	.line { margin-top: 0.2rem; overflow-wrap: anywhere; }
	.line.ok { color: #2da44e; }
	.line.drift { color: #cf222e; }
	.actions { display: flex; gap: 0.4rem; margin-top: 0.5rem; }
	.actions button { padding: 0.15rem 0.6rem; }
	.actions .primary { background: var(--accent); color: #fff; border-color: var(--accent); }
	button.back { border: 0; background: none; padding: 0; color: var(--muted); margin-bottom: 0.3rem; }
	.list-h { margin-bottom: 0.2rem; }
	button.row { display: flex; width: 100%; gap: 0.3rem; align-items: baseline; border: 0; background: none; padding: 0.2rem; text-align: left; color: var(--fg); border-radius: var(--radius); }
	button.row:hover { background: var(--line); }
	button.row .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	@media (pointer: coarse) {
		button.row { padding: 0.45rem 0.2rem; }
		.actions button { padding: 0.4rem 0.9rem; }
	}
</style>
