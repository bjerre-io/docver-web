// Formatted editing, as in SilverBullet: the text stays Markdown, but its marks (#, **, _,
// `, [](), [[ ]], >) are hidden and the text is styled, except where the cursor is.
// Images, tables, Mermaid fences and the frontmatter are drawn as widgets by the same
// renderer as the preview; putting the cursor in one (or clicking it) shows its source.
// While the editor doesn't have focus, nothing is revealed.
import { syntaxTree } from '@codemirror/language';
import { beadTarget } from '../beads.js';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { StateEffect, StateField, type EditorState, type Extension, type Range } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import { render } from '../render/index.js';
import { renderMermaid } from '../mermaid.js';

const focusEffect = StateEffect.define<boolean>();
const focused = StateField.define<boolean>({
	create: () => false,
	update: (v, tr) => tr.effects.reduce((acc, e) => (e.is(focusEffect) ? e.value : acc), v)
});

// Rendered HTML of a snippet, cached by its source (tables, diagrams and images don't
// change while you type elsewhere).
const cache = new Map<string, string>();
function html(src: string): string {
	let h = cache.get(src);
	if (h === undefined) {
		h = render(src, { link: () => '#' }).html;
		if (cache.size > 200) cache.clear();
		cache.set(src, h);
	}
	return h;
}

class HtmlWidget extends WidgetType {
	constructor(
		readonly kind: 'img' | 'table' | 'mermaid' | 'frontmatter',
		readonly src: string,
		readonly block: boolean
	) {
		super();
	}
	eq(o: HtmlWidget) {
		return o.kind === this.kind && o.src === this.src;
	}
	toDOM(view: EditorView) {
		const el = document.createElement(this.block ? 'div' : 'span');
		el.className = `doc cm-lp-widget cm-lp-${this.kind}`;
		let h = html(this.src);
		if (this.kind === 'img') h = h.replace(/^\s*<p>|<\/p>\s*$/g, '');
		el.innerHTML = h;
		if (this.kind === 'mermaid') {
			// Mermaid measures text, so it draws once the widget is in the document.
			requestAnimationFrame(() => renderMermaid(el).then(() => view.requestMeasure()));
		}
		el.querySelectorAll('img').forEach((img) => img.addEventListener('load', () => view.requestMeasure()));
		return el;
	}
	ignoreEvent() {
		return false; // a click puts the cursor there, which shows the source
	}
}

class BulletWidget extends WidgetType {
	eq() {
		return true;
	}
	toDOM() {
		const el = document.createElement('span');
		el.className = 'cm-lp-bullet';
		el.textContent = '•';
		return el;
	}
}
const bullet = new BulletWidget();

const hide = Decoration.replace({});
const line = (cls: string) => Decoration.line({ class: cls });
const mark = (cls: string) => Decoration.mark({ class: cls });

const MONO = new Set(['InlineCode', 'CodeText', 'FencedCode', 'CodeBlock', 'HTMLBlock', 'Comment']);

/** The frontmatter block (`---` on line 1 to the next `---` or `...`), if any. */
function frontmatter(state: EditorState): { from: number; to: number } | null {
	const doc = state.doc;
	if (doc.lines < 2 || doc.line(1).text !== '---') return null;
	for (let i = 2; i <= doc.lines; i++) {
		if (/^(---|\.\.\.)\s*$/.test(doc.line(i).text)) return { from: 0, to: doc.line(i).to };
	}
	return null;
}

function build(state: EditorState): DecorationSet {
	const out: Range<Decoration>[] = [];
	const doc = state.doc;
	const hasFocus = state.field(focused);
	const sel = state.selection.ranges;
	// Revealed: the cursor or selection touches [from, to] (only while focused).
	const touches = (from: number, to: number) => hasFocus && sel.some((r) => r.from <= to && r.to >= from);
	// Revealed by line: the cursor is on one of the lines from..to.
	const onLines = (from: number, to: number) => touches(doc.lineAt(from).from, doc.lineAt(to).to);
	const lines = (from: number, to: number, cls: string) => {
		for (let n = doc.lineAt(from).number, last = doc.lineAt(to).number; n <= last; n++) out.push(line(cls).range(doc.line(n).from));
	};
	const block = (from: number, to: number, kind: HtmlWidget['kind']) => {
		const a = doc.lineAt(from).from;
		const b = doc.lineAt(to).to;
		out.push(Decoration.replace({ widget: new HtmlWidget(kind, doc.sliceString(a, b), true), block: true }).range(a, b));
	};

	const fm = frontmatter(state);
	if (fm) {
		if (onLines(fm.from, fm.to)) lines(fm.from, fm.to, 'cm-lp-raw');
		else block(fm.from, fm.to, 'frontmatter');
	}
	const skip = fm?.to ?? -1;

	syntaxTree(state).iterate({
		enter: (ref) => {
			if (ref.to <= skip) return false;
			const n = ref.node;
			const name = ref.name;

			const heading = /^(ATX|Setext)Heading(\d)$/.exec(name);
			if (heading) {
				out.push(line(`cm-lp-h cm-lp-h${heading[2]}`).range(doc.lineAt(n.from).from));
				if (heading[1] === 'ATX' && !onLines(n.from, n.to)) {
					for (let c = n.firstChild; c; c = c.nextSibling) {
						if (c.name !== 'HeaderMark') continue;
						// The opening mark takes its following space with it.
						const end = c.from === n.from && doc.sliceString(c.to, c.to + 1) === ' ' ? c.to + 1 : c.to;
						const start = c.from > n.from && doc.sliceString(c.from - 1, c.from) === ' ' ? c.from - 1 : c.from;
						out.push(hide.range(start, end));
					}
				}
				return;
			}

			switch (name) {
				case 'StrongEmphasis':
				case 'Emphasis':
				case 'Strikethrough': {
					const cls = name === 'StrongEmphasis' ? 'cm-lp-strong' : name === 'Emphasis' ? 'cm-lp-em' : 'cm-lp-strike';
					out.push(mark(cls).range(n.from, n.to));
					if (!touches(n.from, n.to)) hideMarks(n, name === 'Strikethrough' ? 'StrikethroughMark' : 'EmphasisMark');
					return;
				}
				case 'InlineCode':
					out.push(mark('cm-lp-code').range(n.from, n.to));
					if (!touches(n.from, n.to)) hideMarks(n, 'CodeMark');
					return false;
				case 'Link': {
					if (touches(n.from, n.to)) {
						out.push(mark('cm-lp-link').range(n.from, n.to));
						return;
					}
					const marks = children(n, 'LinkMark');
					if (marks.length >= 2) {
						out.push(hide.range(n.from, marks[0].to));
						out.push(mark('cm-lp-link').range(marks[0].to, marks[1].from));
						out.push(hide.range(marks[1].from, n.to));
					}
					return false;
				}
				case 'Image':
					if (!touches(n.from, n.to)) {
						out.push(Decoration.replace({ widget: new HtmlWidget('img', doc.sliceString(n.from, n.to), false) }).range(n.from, n.to));
					}
					return false;
				case 'Blockquote':
					lines(n.from, n.to, 'cm-lp-quote');
					return;
				case 'QuoteMark':
					if (!onLines(n.from, n.to)) out.push(hide.range(n.from, doc.sliceString(n.to, n.to + 1) === ' ' ? n.to + 1 : n.to));
					return;
				case 'ListMark':
					if (n.parent?.parent?.name === 'BulletList' && !onLines(n.from, n.to)) {
						out.push(Decoration.replace({ widget: bullet }).range(n.from, n.to));
					}
					return;
				case 'HorizontalRule':
					if (!onLines(n.from, n.to)) {
						out.push(line('cm-lp-hr').range(doc.lineAt(n.from).from));
						out.push(hide.range(n.from, n.to));
					}
					return;
				case 'FencedCode': {
					const info = n.getChild('CodeInfo');
					const lang = info ? doc.sliceString(info.from, info.to).trim().split(/\s/)[0] : '';
					const closed = children(n, 'CodeMark').length >= 2;
					if (lang === 'mermaid' && closed && !onLines(n.from, n.to)) block(n.from, n.to, 'mermaid');
					else lines(n.from, n.to, 'cm-lp-codeblock');
					return false;
				}
				case 'CodeBlock':
				case 'HTMLBlock':
					lines(n.from, n.to, 'cm-lp-codeblock');
					return false;
				case 'Table':
					if (onLines(n.from, n.to)) lines(n.from, n.to, 'cm-lp-raw');
					else block(n.from, n.to, 'table');
					return false;
			}
		}
	});

	// [[wiki links]] aren't in the Markdown grammar: find them in the text, outside code.
	const tree = syntaxTree(state);
	for (let i = 1; i <= doc.lines; i++) {
		const l = doc.line(i);
		if (l.to <= skip || !l.text.includes('[[')) continue;
		for (const m of l.text.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
			const from = l.from + m.index!;
			const to = from + m[0].length;
			let inCode = false;
			for (let p: SyntaxNode | null = tree.resolveInner(from + 2, 1); p; p = p.parent) if (MONO.has(p.name)) inCode = true;
			if (inCode || out.some((d) => d.value.spec.widget && d.from <= from && d.to >= to)) continue;
			// [[bead:<id>]] shows the id (beadChips links it).
			const bead = !m[1].includes('|') ? beadTarget(m[1]) : null;
			const label = m[1].includes('|') ? m[1].slice(m[1].indexOf('|') + 1) : bead && m[1].endsWith(bead) ? bead : m[1];
			if (touches(from, to)) {
				out.push(mark('cm-lp-wiki').range(from, to));
			} else {
				const labelFrom = to - 2 - label.length;
				out.push(hide.range(from, labelFrom));
				out.push(mark('cm-lp-wiki').range(labelFrom, to - 2));
				out.push(hide.range(to - 2, to));
			}
		}
	}

	return Decoration.set(out, true);

	function children(n: SyntaxNode, type: string): SyntaxNode[] {
		const r: SyntaxNode[] = [];
		for (let c = n.firstChild; c; c = c.nextSibling) if (c.name === type) r.push(c);
		return r;
	}
	function hideMarks(n: SyntaxNode, type: string) {
		for (const c of children(n, type)) out.push(hide.range(c.from, c.to));
	}
}

const decorations = StateField.define<DecorationSet>({
	create: (state) => build(state),
	update(deco, tr) {
		const refocus = tr.effects.some((e) => e.is(focusEffect));
		if (tr.docChanged || tr.selection || refocus || syntaxTree(tr.state) !== syntaxTree(tr.startState)) return build(tr.state);
		return deco;
	},
	provide: (f) => EditorView.decorations.from(f)
});

const MONO_FONT = 'ui-monospace, Menlo, Consolas, monospace';
const theme = EditorView.theme({
	'&.cm-lp .cm-content': { fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif", fontSize: '15px', maxWidth: '860px', padding: '0.6rem 0.4rem 40vh' },
	'&.cm-lp .cm-line': { padding: '0 0.6rem' },
	'.cm-lp-h': { fontWeight: '700', lineHeight: '1.3' },
	'.cm-lp-h span': { textDecoration: 'none !important' },
	'.cm-lp-h1': { fontSize: '1.6em', paddingTop: '0.5rem !important' },
	'.cm-lp-h2': { fontSize: '1.3em', paddingTop: '0.7rem !important' },
	'.cm-lp-h3': { fontSize: '1.12em', paddingTop: '0.4rem !important' },
	'.cm-lp-strong': { fontWeight: '700' },
	'.cm-lp-em': { fontStyle: 'italic' },
	'.cm-lp-strike': { textDecoration: 'line-through' },
	'.cm-lp-code': { fontFamily: MONO_FONT, fontSize: '0.88em', backgroundColor: 'var(--code)', borderRadius: '4px', padding: '0.05em 0.25em' },
	'.cm-lp-link, .cm-lp-wiki': { color: 'var(--accent)' },
	'.cm-lp-link span, .cm-lp-wiki span': { textDecoration: 'none' },
	'.cm-lp-quote': { borderLeft: '3px solid var(--line)', color: 'var(--muted)', paddingLeft: '1rem !important' },
	'.cm-lp-codeblock, .cm-lp-raw': { fontFamily: MONO_FONT, fontSize: '0.88em', backgroundColor: 'var(--code)' },
	'.cm-lp-hr': { borderBottom: '1px solid var(--line)', lineHeight: '0.8' },
	'.cm-lp-bullet': { color: 'var(--muted)', display: 'inline-block', width: '0.8em' },
	'.cm-lp-widget': { display: 'block', padding: '0.2rem 0.6rem', cursor: 'text', whiteSpace: 'normal', overflowWrap: 'break-word', wordBreak: 'normal' },
	'span.cm-lp-img': { display: 'inline-block', padding: '0.2rem 0' },
	'.cm-lp-img img': { maxWidth: '100%', verticalAlign: 'middle' },
	'.cm-lp-table table, .cm-lp-frontmatter table': { margin: '0.3rem 0 !important' },
	'.cm-lp-mermaid figure': { margin: '0.4rem 0 !important' }
});

// With block widgets in the document, CodeMirror (6.44) can drop line breaks when it
// reads a multi-line edit back from the DOM: text that Chrome inserts itself (a
// multi-line insertText or replacement from an IME, dictation or spellcheck) came back
// with the line after a widget glued to it. Such edits are applied as transactions
// here instead, the way typing Enter or pasting already is, so the DOM is never read.
const multiLineInput = EditorView.domEventHandlers({
	beforeinput(e, view) {
		if (e.inputType !== 'insertText' && e.inputType !== 'insertReplacementText') return false;
		const data = e.data ?? e.dataTransfer?.getData('text/plain') ?? null;
		if (data == null || !/[\r\n]/.test(data)) return false;
		let { from, to } = view.state.selection.main;
		const target = e.getTargetRanges()[0];
		if (target) {
			try {
				from = view.posAtDOM(target.startContainer, target.startOffset);
				to = view.posAtDOM(target.endContainer, target.endOffset);
			} catch {
				// keep the selection
			}
		}
		e.preventDefault();
		const insert = view.state.toText(data.replace(/\r\n?/g, '\n'));
		view.dispatch({
			changes: { from, to, insert },
			selection: { anchor: from + insert.length },
			scrollIntoView: true,
			userEvent: 'input.type'
		});
		return true;
	}
});

/** The formatted view. Leave it out of the editor's extensions for plain Markdown. */
export function livePreview(): Extension {
	return [
		focused,
		decorations,
		multiLineInput,
		EditorView.focusChangeEffect.of((_state, focusing) => focusEffect.of(focusing)),
		EditorView.editorAttributes.of({ class: 'cm-lp' }),
		theme
	];
}
