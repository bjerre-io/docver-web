// Beads in the editor: a chip after each heading that beads point at (`◐ 1  ○ 2  ⟲ 1`),
// and a bead's id and status after the task item it was planned from, flagged when the
// box and the bead disagree (docver changes/beads-integration.md, Beads in docver-web).
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { RangeSetBuilder, type Extension } from '@codemirror/state';
import { chip, glyph, type Bead } from '../beads.js';

class Chip extends WidgetType {
	constructor(
		readonly text: string,
		readonly title: string,
		readonly cls: string,
		readonly onClick?: () => void
	) {
		super();
	}
	eq(o: Chip) {
		return o.text === this.text && o.title === this.title && o.cls === this.cls;
	}
	toDOM() {
		const s = document.createElement('span');
		s.className = `cm-bead-chip ${this.cls}`;
		s.textContent = this.text; // bead text is written by agents: plain text only
		s.title = this.title;
		if (this.onClick) {
			s.addEventListener('mousedown', (e) => {
				e.preventDefault();
				this.onClick!();
			});
		}
		return s;
	}
	ignoreEvent() {
		return false;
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
export function beadChips(headings: { slug: string; line: number }[], beads: Bead[], onHeading: (slug: string) => void): Extension {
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
			const title = bs.map((b) => `${glyph(b.status)} ${b.id} ${b.title}${b.drift !== 'current' ? ` (${b.drift})` : ''}`).join('\n');
			at.push({ pos: doc.line(h.line + 1).to, w: new Chip(c.map((x) => `${x.glyph} ${x.n}`).join('  '), title, c.some((x) => x.status === 'rebase') ? 'rebase' : '', () => onHeading(h.slug)) });
		}
		for (const { line, bead, checked } of itemLines(doc.toString(), beads)) {
			const closed = bead.status === 'closed';
			const mismatch = closed !== checked;
			const title = `${bead.id}: ${bead.title} (${bead.status})` + (mismatch ? (closed ? '\nThe bead is closed but the box is unchecked.' : '\nThe box is checked but the bead is open.') : '');
			at.push({ pos: doc.line(line + 1).to, w: new Chip(`${glyph(bead.status)} ${bead.id}`, title, mismatch ? 'mismatch' : 'item') });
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
			'.cm-bead-chip.item': { cursor: 'default' },
			'.cm-bead-chip.mismatch': { color: '#cf222e', cursor: 'default' }
		})
	];
}
