// Bead text in the bead view (docver changes/board-v2.md 4): description, design and
// notes as Markdown, acceptance as a checklist, bd's audit events as a timeline. Bead
// text is written by agents, so it stays inert: markdown-it with html off (a tag shows
// as text), no images, links only to http(s) and docver's own pages.
import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({ html: false, linkify: true, breaks: true });
md.disable(['image']);
md.validateLink = (url: string) => /^(https?:\/\/|\/(?!\/)|#)/i.test(url.trim());
const defaultLink = md.renderer.rules.link_open ?? ((t, i, o, _e, s) => s.renderToken(t, i, o));
md.renderer.rules.link_open = (tokens, idx, opts, env, self) => {
	const t = tokens[idx];
	if (/^https?:/i.test(String(t.attrGet('href') ?? ''))) {
		t.attrSet('rel', 'noopener noreferrer nofollow');
		t.attrSet('target', '_blank');
	}
	return defaultLink(tokens, idx, opts, env, self);
};

/** Bead text as safe HTML. */
export const beadMarkdown = (text: string) => md.render(text ?? '');

/** Acceptance criteria as checklist items: its list items when it has any, else its
 * sentences. */
export function acceptanceItems(text: string): string[] {
	const lines = (text ?? '').split('\n');
	const items: string[] = [];
	for (const l of lines) {
		const m = l.match(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*\S)\s*$/);
		if (m) items.push(m[1]);
		else if (items.length && /^\s{2,}\S/.test(l)) items[items.length - 1] += ' ' + l.trim();
	}
	if (items.length) return items;
	return (text ?? '')
		.replace(/\s+/g, ' ')
		.split(/(?<=[.!?;])\s+(?=[A-Z0-9`"(])/)
		.map((s) => s.trim())
		.filter(Boolean);
}

/** One of bd's audit events (bd history --events --json). */
export interface BeadEvent {
	id: string;
	event_type: string;
	actor: string;
	old_value?: string;
	new_value?: string;
	created_at: string;
}

/** A short value worth showing (not one of bd's whole-issue snapshots). */
const shortValue = (v?: string) => (v && v.length <= 80 && !/^[[{]/.test(v.trim()) ? v : '');

/** An event in words: "claimed", "status: open → in_progress", "closed: <reason>". */
export function eventText(e: BeadEvent): string {
	const kind = e.event_type.replace(/_/g, ' ');
	const from = shortValue(e.old_value), to = shortValue(e.new_value);
	if (e.event_type === 'closed') return to ? `closed: ${to}` : 'closed';
	if (from && to) return `${kind}: ${from} → ${to}`;
	if (to) return `${kind}: ${to}`;
	return kind;
}
