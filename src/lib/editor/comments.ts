// Commented passages, highlighted in the editor: each open thread's quote, found in
// the text near where it was (its prefix and suffix help pick the right one).
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { RangeSetBuilder, type Extension } from '@codemirror/state';

export interface Anchor {
	id: number;
	quote: string;
	prefix?: string;
	suffix?: string;
}

/** Plain text of a Markdown selection: what a reader sees in the formatted view. */
export function plainQuote(md: string): string {
	return md
		.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
		.replace(/\[\[([^\]]+)\]\]/g, '$1')
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/^\s{0,3}(#{1,6}|[-*+]|\d+\.|>)\s+/gm, '')
		.replace(/(\*\*|__|~~|`)/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

/** Where a quote is in the text: the occurrence whose surroundings match best. */
export function locate(text: string, a: Anchor): [number, number] | null {
	if (!a.quote) return null;
	let best: [number, number] | null = null;
	let bestScore = -1;
	for (let i = text.indexOf(a.quote); i >= 0; i = text.indexOf(a.quote, i + 1)) {
		let score = 0;
		const before = text.slice(Math.max(0, i - 64), i);
		const after = text.slice(i + a.quote.length, i + a.quote.length + 64);
		if (a.prefix && before.endsWith(a.prefix.slice(-16))) score += 2;
		if (a.suffix && after.startsWith(a.suffix.slice(0, 16))) score += 2;
		if (score > bestScore) [best, bestScore] = [[i, i + a.quote.length], score];
	}
	return best;
}

const mark = (id: number) => Decoration.mark({ class: 'cm-comment', attributes: { 'data-thread': String(id) } });

/** Highlights the anchors; a click on one calls onOpen with its thread. */
export function commentMarks(anchors: Anchor[], onOpen: (id: number) => void): Extension {
	const build = (v: EditorView): DecorationSet => {
		const text = v.state.doc.toString();
		const found = anchors
			.map((a) => ({ a, r: locate(text, a) }))
			.filter((x): x is { a: Anchor; r: [number, number] } => !!x.r)
			.sort((x, y) => x.r[0] - y.r[0]);
		const b = new RangeSetBuilder<Decoration>();
		let end = -1;
		for (const { a, r } of found) {
			if (r[0] < end) continue; // overlapping: the first wins
			b.add(r[0], r[1], mark(a.id));
			end = r[1];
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
					if (u.docChanged) this.decorations = build(u.view);
				}
			},
			{ decorations: (p) => p.decorations }
		),
		EditorView.domEventHandlers({
			click(e) {
				const el = (e.target as Element).closest?.('.cm-comment');
				if (!el) return false;
				onOpen(Number(el.getAttribute('data-thread')));
				return false;
			}
		}),
		EditorView.baseTheme({ '.cm-comment': { backgroundColor: 'rgba(250, 200, 50, 0.28)', borderBottom: '2px solid rgba(220, 160, 0, 0.7)', cursor: 'pointer' } })
	];
}
