// Beads in the editor: a chip after each heading that beads point at (`◐ 1  ○ 2  ⟲ 1`),
// and a bead's id and status after the task item it was planned from, flagged when the
// box and the bead disagree (docver changes/beads-integration.md, Beads in docver-web).
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { RangeSetBuilder, type Extension } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { chip, glyph, findBeadIds, beadTarget, type Bead } from '../beads.js';

// A chip opens the bead pop-up (BeadPop) on hover or tap: data-bead names one bead,
// data-bead-section a heading's beads.
class Chip extends WidgetType {
	constructor(
		readonly text: string,
		readonly cls: string,
		readonly data: { bead?: string; section?: string }
	) {
		super();
	}
	eq(o: Chip) {
		return o.text === this.text && o.cls === this.cls && o.data.bead === this.data.bead && o.data.section === this.data.section;
	}
	toDOM() {
		const s = document.createElement('span');
		s.className = `cm-bead-chip ${this.cls}`;
		s.textContent = this.text; // bead text is written by agents: plain text only
		if (this.data.bead) s.dataset.bead = this.data.bead;
		if (this.data.section !== undefined) s.dataset.beadSection = this.data.section;
		s.dataset.beadPin = '';
		s.addEventListener('mousedown', (e) => e.preventDefault()); // the editor keeps its cursor
		return s;
	}
	ignoreEvent() {
		return true;
	}
}

const norm = (s: string) => s.toLowerCase().replace(/[`*_~]/g, '').replace(/\s+/g, ' ').trim();
const taskRe = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/;

/** Item lines with a bead: the line whose task text is the bead's item. */
export function itemLines(text: string, beads: Bead[]): { line: number; bead: Bead; checked: boolean }[] {
	const lines = text.split('\n');
	const out: { line: number; bead: Bead; checked: boolean }[] = [];
	for (const b of beads) {
		if (!b.item) continue;
		const want = norm(b.item);
		const i = lines.findIndex((l) => {
			const m = taskRe.exec(l);
			return !!m && norm(m[2]) === want;
		});
		if (i >= 0) out.push({ line: i, bead: b, checked: taskRe.exec(lines[i])![1] !== ' ' });
	}
	return out;
}

/** The chips for the headings (0-based lines, as the renderer gives them) and items. */
export function beadChips(headings: { slug: string; line: number }[], beads: Bead[]): Extension {
	if (!beads.length) return [];
	const bySlug = new Map<string, Bead[]>();
	for (const b of beads) if (b.section) bySlug.set(b.section, [...(bySlug.get(b.section) ?? []), b]);
	const build = (v: EditorView): DecorationSet => {
		const doc = v.state.doc;
		const at: { pos: number; w: Chip }[] = [];
		for (const h of headings) {
			const bs = bySlug.get(h.slug);
			if (!bs || h.line + 1 > doc.lines) continue;
			const c = chip(bs);
			at.push({ pos: doc.line(h.line + 1).to, w: new Chip(c.map((x) => `${x.glyph} ${x.n}`).join('  '), c.some((x) => x.status === 'rebase') ? 'rebase' : '', { section: h.slug }) });
		}
		for (const { line, bead, checked } of itemLines(doc.toString(), beads)) {
			const closed = bead.status === 'closed';
			const mismatch = closed !== checked;
			at.push({ pos: doc.line(line + 1).to, w: new Chip(`${glyph(bead.status)} ${bead.id}`, mismatch ? (closed ? 'mismatch closed' : 'mismatch open') : 'item', { bead: bead.id }) });
		}
		at.sort((a, b) => a.pos - b.pos);
		const b = new RangeSetBuilder<Decoration>();
		for (const { pos, w } of at) b.add(pos, pos, Decoration.widget({ widget: w, side: 1 }));
		return b.finish();
	};
	return [
		ViewPlugin.fromClass(
			class {
				decorations: DecorationSet;
				constructor(v: EditorView) {
					this.decorations = build(v);
				}
				update(u: ViewUpdate) {
					if (u.docChanged) this.decorations = build(u.view);
				}
			},
			{ decorations: (p) => p.decorations }
		),
		EditorView.baseTheme({
			'.cm-bead-chip': { marginLeft: '0.6em', fontSize: '0.72em', color: 'var(--muted, #888)', whiteSpace: 'nowrap', cursor: 'pointer', fontWeight: 'normal' },
			'.cm-bead-chip.rebase': { color: '#cf222e' },
			'.cm-bead-chip.mismatch': { color: '#cf222e' }
		})
	];
}

// Bead ids written in the text (docver changes/bead-boards.md, 3): a known prefix and
// an existing bead make a link, the text unchanged, with the bead's status glyph after
// it; hovering the id or tapping the glyph opens the pop-up. Code is left alone.
// [[bead:<id>]] (shown as the id by the live preview) gets the same.

class Glyph extends WidgetType {
	constructor(readonly id: string, readonly status: string) {
		super();
	}
	eq(o: Glyph) {
		return o.id === this.id && o.status === this.status;
	}
	toDOM() {
		const s = document.createElement('span');
		s.className = `cm-bead-glyph ${this.status}`;
		s.textContent = glyph(this.status);
		s.dataset.bead = this.id;
		s.dataset.beadPin = '';
		s.setAttribute('aria-label', `Bead ${this.id}`);
		s.addEventListener('mousedown', (e) => e.preventDefault());
		return s;
	}
	ignoreEvent() {
		return true;
	}
}

const CODE = new Set(['InlineCode', 'FencedCode', 'CodeBlock', 'CodeText', 'URL', 'HTMLBlock', 'Comment']);

export function beadLinks(re: RegExp | null, find: (id: string) => Bead | undefined): Extension {
	const build = (v: EditorView): DecorationSet => {
		const b = new RangeSetBuilder<Decoration>();
		const tree = syntaxTree(v.state);
		const inCode = (pos: number) => {
			for (let n: SyntaxNode | null = tree.resolveInner(pos, 1); n; n = n.parent) if (CODE.has(n.name)) return true;
			return false;
		};
		const doc = v.state.doc;
		for (const { from, to } of v.visibleRanges) {
			for (let pos = from; pos <= to; ) {
				const line = doc.lineAt(pos);
				const found: { from: number; to: number; id: string; bead: Bead }[] = [];
				for (const m of line.text.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
					const id = beadTarget(m[1].split('|')[0]);
					const bead = id ? find(id) : undefined;
					if (id) found.push({ from: line.from + m.index!, to: line.from + m.index! + m[0].length, id, bead: bead ?? ({ id, status: 'open' } as Bead) });
				}
				for (const x of findBeadIds(line.text, re, (id) => !!find(id))) {
					const f = line.from + x.from;
					if (found.some((y) => f >= y.from && f < y.to)) continue;
					found.push({ from: f, to: line.from + x.to, id: x.id, bead: find(x.id)! });
				}
				found.sort((a, c) => a.from - c.from);
				for (const x of found) {
					if (inCode(x.from)) continue;
					b.add(x.from, x.to, Decoration.mark({ class: `cm-bead-link ${x.bead.status}`, attributes: { 'data-bead': x.id } }));
					b.add(x.to, x.to, Decoration.widget({ widget: new Glyph(x.id, x.bead.status), side: 1 }));
				}
				pos = line.to + 1;
			}
		}
		return b.finish();
	};
	return [
		ViewPlugin.fromClass(
			class {
				decorations: DecorationSet;
				constructor(v: EditorView) {
					this.decorations = build(v);
				}
				update(u: ViewUpdate) {
					if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = build(u.view);
				}
			},
			{ decorations: (p) => p.decorations }
		),
		EditorView.baseTheme({
			'.cm-bead-link': { textDecoration: 'underline dotted', textUnderlineOffset: '3px', cursor: 'help' },
			'.cm-bead-glyph': { marginLeft: '0.15em', fontSize: '0.8em', color: 'var(--muted, #888)', cursor: 'pointer' },
			'.cm-bead-glyph.in_progress': { color: '#d29922' },
			'.cm-bead-glyph.closed': { color: '#2da44e' },
			'.cm-bead-glyph.blocked': { color: '#cf222e' }
		})
	];
}
