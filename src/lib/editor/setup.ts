// CodeMirror for Markdown: nested languages in fences, completion for [[links]] and
// frontmatter, lint as you type (the renderer's checks plus Mermaid syntax).
import { basicSetup } from 'codemirror';
import { EditorView, keymap } from '@codemirror/view';
import { EditorState, Annotation, type Extension } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { render } from '../render/index.js';
import { parseError } from '../mermaid.js';

/** Marks a transaction that brings in text committed elsewhere (docver changes/live-updates.md, 4). */
export const remoteChange = Annotation.define<boolean>();

export const DOC_TYPES: Record<string, string[]> = {
	project: ['overview', 'requirements', 'design', 'test-plan', 'verification'],
	fix: ['problem', 'root-cause', 'fix', 'verification']
};
const FM_KEYS = ['doc_type', 'title', 'status', 'owner', 'design', 'devlog', 'tags'];

export interface Hooks {
	paths: () => string[];
	path: string;
	kind: string;
	onChange: (text: string) => void;
	onCommit: () => void;
	onTogglePreview: () => void;
	onScroll: (topLine: number) => void;
	onPasteImages: (files: File[], view: EditorView) => void;
}

function inFrontmatter(state: EditorState, pos: number): boolean {
	const doc = state.doc;
	if (doc.line(1).text !== '---') return false;
	const line = doc.lineAt(pos).number;
	for (let i = 2; i <= doc.lines; i++) {
		if (/^(---|\.\.\.)\s*$/.test(doc.line(i).text)) return line > 1 && line < i;
	}
	return line > 1;
}

function completions(h: Hooks) {
	return (ctx: CompletionContext): CompletionResult | null => {
		const wiki = ctx.matchBefore(/\[\[[^\]\n|#]*/);
		if (wiki) {
			return {
				from: wiki.from + 2,
				options: h
					.paths()
					.filter((p) => p.endsWith('.md'))
					.map((p) => ({ label: p.replace(/\.md$/, ''), detail: p, apply: p.replace(/\.md$/, '') + ']]' })),
				validFor: /^[^\]\n|#]*$/
			};
		}
		if (!inFrontmatter(ctx.state, ctx.pos)) return null;
		const typeVal = ctx.matchBefore(/^doc_type:\s*[\w-]*/);
		if (typeVal) {
			const from = typeVal.from + typeVal.text.indexOf(':') + 1 + (typeVal.text.split(':')[1].length - typeVal.text.split(':')[1].trimStart().length);
			return { from, options: (DOC_TYPES[h.kind] ?? Object.values(DOC_TYPES).flat()).map((t) => ({ label: t, type: 'enum' })) };
		}
		const key = ctx.matchBefore(/^[\w-]*/);
		if (key && (key.text || ctx.explicit)) {
			return { from: key.from, options: FM_KEYS.map((k) => ({ label: k, apply: k + ': ', type: 'property' })) };
		}
		return null;
	};
}

function lint(h: Hooks) {
	return linter(
		async (view): Promise<Diagnostic[]> => {
			const text = view.state.doc.toString();
			const doc = view.state.doc;
			const out: Diagnostic[] = [];
			const at = (line: number) => {
				const l = doc.line(Math.min(Math.max(line + 1, 1), doc.lines));
				return { from: l.from, to: l.to };
			};
			for (const p of render(text, { paths: h.paths(), path: h.path, link: () => '#' }).problems) {
				out.push({ ...at(p.line), severity: p.severity, message: p.message });
			}
			// Mermaid: parse each fence; the error goes on the fence's first line.
			const re = /^```mermaid[^\n]*\n([\s\S]*?)^```/gm;
			for (let m; (m = re.exec(text)); ) {
				const err = await parseError(m[1]);
				if (err) {
					const line = text.slice(0, m.index).split('\n').length - 1;
					out.push({ ...at(line), severity: 'error', message: 'Mermaid: ' + err.split('\n').slice(0, 3).join(' ') });
				}
			}
			return out;
		},
		{ delay: 300 }
	);
}

const theme = EditorView.theme({
	'&': { height: '100%', fontSize: '14px', backgroundColor: 'var(--bg)', color: 'var(--fg)' },
	'.cm-scroller': { fontFamily: 'ui-monospace, Menlo, Consolas, monospace', lineHeight: '1.55' },
	'.cm-gutters': { backgroundColor: 'var(--bg2)', color: 'var(--muted)', borderRight: '1px solid var(--line)' },
	'.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--accent) 7%, transparent)' },
	'.cm-cursor': { borderLeftColor: 'var(--fg)' },
	'&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--accent) 25%, transparent) !important' },
	'.cm-tooltip': { backgroundColor: 'var(--bg2)', border: '1px solid var(--line)' }
});

export function extensions(h: Hooks): Extension[] {
	return [
		keymap.of([
			{ key: 'Mod-s', preventDefault: true, run: () => (h.onCommit(), true) },
			{ key: 'Mod-Shift-p', preventDefault: true, run: () => (h.onTogglePreview(), true) }
		]),
		basicSetup,
		markdown({ base: markdownLanguage, codeLanguages: languages }),
		EditorView.lineWrapping,
		theme,
		lintGutter(),
		lint(h),
		EditorState.languageData.of(() => [{ autocomplete: completions(h) }]),
		EditorView.updateListener.of((u) => {
			// A change from elsewhere (live updates) isn't an edit: no draft, no save.
			if (u.docChanged && !u.transactions.some((t) => t.annotation(remoteChange))) h.onChange(u.state.doc.toString());
		}),
		EditorView.domEventHandlers({
			scroll: (_e, view) => {
				const top = view.lineBlockAtHeight(view.scrollDOM.scrollTop);
				h.onScroll(view.state.doc.lineAt(top.from).number - 1);
			},
			paste: (e, view) => {
				const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
				if (!files.length) return false;
				e.preventDefault();
				h.onPasteImages(files, view);
				return true;
			},
			drop: (e, view) => {
				const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.type.startsWith('image/'));
				if (!files.length) return false;
				e.preventDefault();
				const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
				if (pos != null) view.dispatch({ selection: { anchor: pos } });
				h.onPasteImages(files, view);
				return true;
			}
		})
	];
}
