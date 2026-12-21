<script lang="ts">
	import { splitFrontmatter } from '#lib/render/index.js';
	import { docRef } from '#lib/ref.js';

	const markdownOf = (src: string, fm: boolean) => (fm ? src : splitFrontmatter(src).body.replace(/^\n+/, ''));

	let { source, el, permalink, set, path, rev }: { source: string; el?: HTMLElement; permalink: string; set: string; path: string; rev: string } = $props();
	let msg = $state('');
	let frontmatter = $state(false);

	function flash(s: string) {
		msg = s;
		setTimeout(() => (msg = ''), 2000);
	}

	/** The selection as source lines (via data-line of the blocks it touches), or null. */
	function selected(): { md: string; el: HTMLElement } | null {
		const sel = getSelection();
		if (!el || !sel || sel.isCollapsed || !el.contains(sel.anchorNode)) return null;
		const blocks = Array.from(el.querySelectorAll<HTMLElement>(':scope > [data-line]'));
		const inSel = blocks.filter((b) => sel.containsNode(b, true));
		if (!inSel.length) return null;
		const lines = source.split('\n');
		const first = Number(inSel[0].dataset.line);
		const after = blocks[blocks.indexOf(inSel[inSel.length - 1]) + 1];
		const last = after ? Number(after.dataset.line) : lines.length;
		const div = document.createElement('div');
		inSel.forEach((b) => div.append(b.cloneNode(true)));
		return { md: lines.slice(first, last).join('\n').trim() + '\n', el: div };
	}

	async function copyMd() {
		const s = selected();
		await navigator.clipboard.writeText(s ? s.md : markdownOf(source, frontmatter));
		flash(s ? 'Copied the selection as Markdown' : 'Copied Markdown');
	}
	async function copyRich() {
		if (!el) return;
		const s = selected();
		flash('Copying…');
		try {
			const { copyFormatted } = await import('#lib/copy.js');
			await copyFormatted(s ? s.el : el, s ? s.md : splitFrontmatter(source).body);
			flash(s ? 'Copied the selection, formatted' : 'Copied formatted');
		} catch (e) {
			flash('Copy failed: ' + (e as Error).message);
		}
	}
	// docver:<set>/<path>[@<rev>][#<section>], the section from the URL's #heading.
	async function copyRef() {
		const r = docRef(set, path, rev, decodeURIComponent(location.hash.slice(1)) || null);
		await navigator.clipboard.writeText(r);
		flash('Copied ' + r);
	}
	async function copyLink() {
		await navigator.clipboard.writeText(new URL(permalink, location.href).toString());
		flash('Copied the permalink');
	}
</script>

<div class="row small">
	<button onclick={copyMd} title="The source; a selection copies its lines">Copy Markdown</button>
	<label class="row" style="display:inline-flex;gap:0.2rem"><input type="checkbox" bind:checked={frontmatter} /> with frontmatter</label>
	<button onclick={copyRich} title="Rich text for email and documents">Copy formatted</button>
	<button onclick={copyLink} title="This document at this commit">Copy link</button>
	<button onclick={copyRef} title="A docver: reference, e.g. for a bead's spec_id (the #heading in the address included)">Copy reference</button>
	<span class="muted">{msg}</span>
</div>
