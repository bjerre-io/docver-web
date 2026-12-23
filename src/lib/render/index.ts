// One Markdown pipeline for the server (read views) and the browser (live preview):
// the preview matches what readers see. Raw HTML is not rendered (html: false), so
// links are the only thing to check.
import MarkdownIt from 'markdown-it';
import { beadTarget } from '../beads.js';
import type { StateInline } from 'markdown-it';
import anchor from 'markdown-it-anchor';
import footnote from 'markdown-it-footnote';
import { parse as parseYAML } from 'yaml';

export interface RenderOptions {
	/** Files of the set at this ref, for [[wiki links]]. */
	paths?: string[];
	/** The URL of a document of the set (and heading), for wiki links. */
	link?: (path: string, heading?: string) => string;
	/** Path of the document being rendered (lint: top-level files need frontmatter). */
	path?: string;
}

export interface Problem {
	line: number; // 0-based source line
	message: string;
	severity: 'error' | 'warning';
}

export interface Rendered {
	html: string;
	frontmatter: Record<string, unknown> | null;
	title: string | null;
	problems: Problem[];
	headings: { level: number; text: string; slug: string; line: number }[];
}

export const slugify = (s: string) =>
	s
		.trim()
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s-]/gu, '')
		.replace(/\s+/g, '-');

/** FNV-1a, 32 bit, hex: a cheap synchronous key for Mermaid sources. */
export function hash(s: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return (h >>> 0).toString(16).padStart(8, '0');
}

const esc = (s: string) =>
	s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const SCHEME = /^([a-z][a-z0-9+.-]*):/i;
export function safeLink(url: string): boolean {
	const u = url.trim();
	const m = SCHEME.exec(u);
	if (!m) return true; // relative
	return ['http', 'https', 'mailto'].includes(m[1].toLowerCase());
}

/** Splits off YAML frontmatter; bodyLine is the line where the Markdown starts. */
export function splitFrontmatter(src: string): { yaml: string | null; body: string; bodyLine: number } {
	if (!src.startsWith('---\n') && !src.startsWith('---\r\n')) return { yaml: null, body: src, bodyLine: 0 };
	const lines = src.split('\n');
	for (let i = 1; i < lines.length; i++) {
		if (/^(---|\.\.\.)\s*$/.test(lines[i])) {
			return { yaml: lines.slice(1, i).join('\n'), body: lines.slice(i + 1).join('\n'), bodyLine: i + 1 };
		}
	}
	return { yaml: null, body: src, bodyLine: 0 };
}

/** Resolves a wiki link target to a file of the set. */
export function resolveWiki(target: string, paths: string[]): string | null {
	const t = target.trim().replace(/^\.?\//, '');
	if (!t) return null;
	const cands = [t, t + '.md'];
	for (const c of cands) if (paths.includes(c)) return c;
	const lower = t.toLowerCase().replace(/\.md$/, '');
	return (
		paths.find((p) => p.toLowerCase().replace(/\.md$/, '') === lower) ??
		paths.find((p) => (p.split('/').pop() ?? '').toLowerCase().replace(/\.md$/, '') === lower) ??
		// The end of a path: [[platform/x]] finds spec/platform/x.md.
		paths.find((p) => p.toLowerCase().replace(/\.md$/, '').endsWith('/' + lower)) ??
		null
	);
}

function wikiRule(state: StateInline, silent: boolean): boolean {
	const src = state.src;
	const start = state.pos;
	if (src.charCodeAt(start) !== 0x5b || src.charCodeAt(start + 1) !== 0x5b) return false;
	const end = src.indexOf(']]', start + 2);
	if (end < 0) return false;
	const inner = src.slice(start + 2, end);
	if (!inner || inner.includes('\n') || inner.includes('[')) return false;
	if (!silent) {
		const tok = state.push('wikilink', '', 0);
		tok.content = inner;
	}
	state.pos = end + 2;
	return true;
}

const taskLists: PluginSimple = (md) => {
	md.core.ruler.after('inline', 'tasks', (state) => {
		const toks = state.tokens;
		for (let i = 2; i < toks.length; i++) {
			const t = toks[i];
			if (t.type !== 'inline' || toks[i - 1].type !== 'paragraph_open' || toks[i - 2].type !== 'list_item_open') continue;
			const m = /^\[([ xX])\]\s/.exec(t.content);
			if (!m || !t.children?.length || t.children[0].type !== 'text') continue;
			const first = t.children[0];
			first.content = first.content.replace(/^\[[ xX]\]\s/, '');
			const box = new state.Token('html_inline', '', 0);
			box.content = `<input type="checkbox" disabled${m[1] === ' ' ? '' : ' checked'}> `;
			t.children.unshift(box);
			toks[i - 2].attrJoin('class', 'task');
		}
	});
};

const blockLines: PluginSimple = (md) => {
	md.core.ruler.push('data_line', (state) => {
		const offset = (state.env as unknown as Env).bodyLine ?? 0;
		for (const t of state.tokens) {
			if (t.map && ((t.nesting !== -1 && t.level === 0) || t.type === "list_item_open")) {
				t.attrSet('data-line', String(t.map![0] + offset));
			}
		}
	});
};

type MD = ReturnType<typeof MarkdownIt>;
type PluginSimple = (md: MD) => void;

interface Env {
	[k: string]: unknown;
	bodyLine: number;
	opts: RenderOptions;
	problems: Problem[];
	headings: Rendered['headings'];
}

function build(): MD {
	const md = new MarkdownIt({ html: false, linkify: true, typographer: false });
	md.validateLink = safeLink;
	md.use(anchor, { slugify: (x: string) => slugify(x), tabIndex: false });
	md.use(footnote);
	md.use(taskLists);
	md.use(blockLines);
	md.inline.ruler.before('link', 'wikilink', wikiRule);

	md.renderer.rules.wikilink = (tokens, idx, _o, e) => {
		const env = e as unknown as Env;
		const raw = tokens[idx].content;
		const [targetPart, label] = raw.split('|', 2);
		const [target, heading] = targetPart.split('#', 2);
		const paths = env.opts.paths;
		// [[bead:<id>]]: a bead, by its short link (docver changes/bead-boards.md, 3).
		const bead = beadTarget(target);
		if (bead) return `<a class="bead-link" data-bead="${esc(bead)}" href="/b/${encodeURIComponent(bead)}">${esc((label ?? bead).trim())}</a>`;
		const text = esc((label ?? targetPart).trim());
		if (!paths || !env.opts.link) return `<span class="wikilink">${text}</span>`;
		const p = target.trim() ? resolveWiki(target, paths) : (env.opts.path ?? null);
		if (!p) return `<span class="wikilink broken" title="No document ${esc(target)}">${text}</span>`;
		return `<a class="wikilink" href="${esc(env.opts.link(p, heading ? slugify(heading) : undefined))}">${text}</a>`;
	};

	const fence = md.renderer.rules.fence!;
	md.renderer.rules.fence = (tokens, idx, o, env, self) => {
		const t = tokens[idx];
		const lang = t.info.trim().split(/\s+/)[0];
		if (lang === 'mermaid') {
			const line = t.attrGet('data-line');
			return `<figure class="mermaid"${line ? ` data-line="${line}"` : ''} data-src-hash="${hash(t.content)}"><pre class="mermaid-src">${esc(t.content)}</pre></figure>\n`;
		}
		return fence(tokens, idx, o, env, self);
	};

	const linkOpen = md.renderer.rules.link_open ?? ((t, i, o, _e, s) => s.renderToken(t, i, o));
	md.renderer.rules.link_open = (tokens, idx, o, env, self) => {
		const href = String(tokens[idx].attrGet('href') ?? '');
		if (/^https?:/i.test(href)) {
			tokens[idx].attrSet('target', '_blank');
			tokens[idx].attrSet('rel', 'noopener noreferrer');
		}
		return linkOpen(tokens, idx, o, env, self);
	};
	md.renderer.rules.table_open = (tokens, idx, o, _env, self) => {
		tokens[idx].attrJoin('class', 'table');
		return self.renderToken(tokens, idx, o);
	};
	return md;
}

let md: MD | null = null;

function frontmatterCard(fm: Record<string, unknown>): string {
	const rows = Object.entries(fm)
		.map(([k, v]) => {
			const val = typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v);
			return `<tr><th>${esc(k)}</th><td>${esc(val)}</td></tr>`;
		})
		.join('');
	return `<table class="frontmatter" data-line="0"><tbody>${rows}</tbody></table>\n`;
}

export function render(src: string, opts: RenderOptions = {}): Rendered {
	md ??= build();
	const problems: Problem[] = [];
	const headings: Rendered['headings'] = [];
	const { yaml, body, bodyLine } = splitFrontmatter(src);
	let fm: Record<string, unknown> | null = null;
	if (yaml !== null) {
		try {
			const v = parseYAML(yaml);
			if (v && typeof v === 'object' && !Array.isArray(v)) fm = v as Record<string, unknown>;
			else problems.push({ line: 0, message: 'frontmatter must be a mapping (key: value)', severity: 'error' });
		} catch (e) {
			problems.push({ line: 0, message: 'frontmatter: ' + (e as Error).message.split('\n')[0], severity: 'error' });
		}
	}
	const topLevel = opts.path && !opts.path.includes('/') && /\.md$/i.test(opts.path) && !/^readme\.md$/i.test(opts.path);
	if (topLevel) {
		if (!fm) problems.push({ line: 0, message: 'a top-level document needs frontmatter with doc_type and title', severity: 'error' });
		else {
			if (!fm.doc_type) problems.push({ line: 0, message: 'frontmatter: doc_type is missing', severity: 'error' });
			if (!fm.title) problems.push({ line: 0, message: 'frontmatter: title is missing', severity: 'error' });
		}
	}
	const env: Env = { bodyLine, opts, problems, headings };
	const tokens = md.parse(body, env as any);

	// Lint from the tokens: broken wiki links, duplicate headings.
	const seen = new Map<string, number>();
	for (let i = 0; i < tokens.length; i++) {
		const t = tokens[i];
		const line = (t.map?.[0] ?? 0) + bodyLine;
		if (t.type === 'heading_open') {
			const text = tokens[i + 1]?.content ?? '';
			// The anchor id markdown-it-anchor gave it (a repeat gets -1, -2): what links,
			// references (docver:<set>/<path>#<slug>) and docver's server address it by.
			const id = t.attrGet('id');
			const slug = id != null ? String(id) : slugify(text);
			headings.push({ level: Number(t.tag.slice(1)), text, slug, line });
			const base = slugify(text);
			if (seen.has(base)) problems.push({ line, message: `duplicate heading "${text}" (also on line ${seen.get(base)! + 1})`, severity: 'warning' });
			else seen.set(base, line);
		}
		if (t.type === 'inline' && opts.paths) {
			for (const c of t.children ?? []) {
				if (c.type !== 'wikilink') continue;
				const target = c.content.split('|')[0].split('#')[0];
				if (target.trim() && !beadTarget(target) && !resolveWiki(target, opts.paths)) {
					problems.push({ line, message: `[[${target}]] doesn't match a document in this set`, severity: 'error' });
				}
			}
		}
	}
	const html = (fm ? frontmatterCard(fm) : '') + md.renderer.render(tokens, md.options, env as any);
	const title = (fm?.title as string | undefined) ?? headings.find((h) => h.level === 1)?.text ?? null;
	return { html, frontmatter: fm, title, problems, headings };
}


