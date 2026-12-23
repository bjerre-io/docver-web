// Bead ids in a rendered document (the read view), linked in the DOM after rendering
// (docver changes/bead-boards.md, 3): a known prefix and an existing bead make a link
// to /b/<id> with the bead's status glyph; code, preformatted text and existing links
// are left alone. [[bead:<id>]] links from the renderer get the glyph too.
import { findBeadIds, glyph, type Bead } from './beads.js';

const SKIP = 'code, pre, a, script, style, .bead-chip, figure.mermaid, svg';

function glyphSpan(status: string): HTMLSpanElement {
	const g = document.createElement('span');
	g.className = 'g';
	g.textContent = glyph(status);
	return g;
}

export function linkBeadIds(root: HTMLElement, re: RegExp | null, find: (id: string) => Bead | undefined): number {
	let n = 0;
	for (const a of root.querySelectorAll<HTMLAnchorElement>('a.bead-link[data-bead]')) {
		const b = find(a.dataset.bead!);
		if (b && !a.querySelector('.g')) {
			a.classList.add(b.status);
			a.append(glyphSpan(b.status));
		}
	}
	if (!re) return n;
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
		acceptNode: (t) => (t.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
	});
	const texts: Text[] = [];
	for (let t = walker.nextNode(); t; t = walker.nextNode()) texts.push(t as Text);
	for (const t of texts) {
		const s = t.data;
		const found = findBeadIds(s, re, (id) => !!find(id));
		if (!found.length) continue;
		const frag = document.createDocumentFragment();
		let at = 0;
		for (const x of found) {
			const b = find(x.id)!;
			frag.append(s.slice(at, x.from));
			const a = document.createElement('a');
			a.className = `bead-link ${b.status}`;
			a.href = `/b/${encodeURIComponent(b.id)}`;
			a.dataset.bead = b.id;
			a.textContent = x.id; // as written
			a.append(glyphSpan(b.status));
			frag.append(a);
			at = x.to;
			n++;
		}
		frag.append(s.slice(at));
		t.replaceWith(frag);
	}
	return n;
}
