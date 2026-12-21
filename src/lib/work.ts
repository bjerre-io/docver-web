// Where work stands, as text in the documents (docver reads the same):
// a change's stage is its frontmatter status; a QA run is a dated line under Runs.

export const stages = [
	{ id: 'proposed', label: 'Proposed' },
	{ id: 'ready', label: 'Ready' },
	{ id: 'in-progress', label: 'In progress' },
	{ id: 'done', label: 'Done' },
	{ id: 'dropped', label: 'Dropped' }
] as const;
export const results = ['pass', 'fail', 'partial', 'blocked'] as const;
export type Stage = (typeof stages)[number]['id'];

export const stageLabel = (s: string) => stages.find((x) => x.id === s)?.label ?? s;
export const isClosed = (s: string | undefined) => s === 'done' || s === 'dropped';

/** A change's stage from its text: proposed unless the frontmatter says otherwise. */
export function stageOf(doc: string): Stage {
	const m = /^---\n[\s\S]*?^status:\s*["']?([^"'\n]+)/m.exec(doc.replace(/\r\n/g, '\n'));
	const s = (m?.[1] ?? '').trim().toLowerCase().replace(/[ _]/g, '-');
	return (stages.find((x) => x.id === s)?.id ?? 'proposed') as Stage;
}

/** Sets one top-level frontmatter key, adding it or the frontmatter if missing. */
export function setFrontmatter(doc: string, key: string, value: string): string {
	doc = doc.replace(/\r\n/g, '\n');
	if (doc.startsWith('---\n')) {
		const end = doc.indexOf('\n---', 3);
		if (end >= 0) {
			const head = doc.slice(4, end);
			const rest = doc.slice(end);
			const lines = head ? head.split('\n') : [];
			const i = lines.findIndex((l) => l && !/^\s/.test(l) && l.split(':')[0].trim() === key);
			if (i >= 0) lines[i] = `${key}: ${value}`;
			else lines.push(`${key}: ${value}`);
			return '---\n' + lines.join('\n') + rest;
		}
	}
	return `---\n${key}: ${value}\n---\n\n` + doc;
}

function heading(line: string): [number, string] {
	const m = /^(#{1,6})(?:\s+(.*?))?\s*$/.exec(line);
	return m ? [m[1].length, (m[2] ?? '').trim()] : [0, ''];
}

/** The Runs section: [heading index, end (exclusive)], or [-1, n]. */
function runsSection(lines: string[]): [number, number] {
	let start = -1;
	let level = 0;
	let fence = false;
	for (let i = 0; i < lines.length; i++) {
		const t = lines[i].trim();
		if (t.startsWith('```') || t.startsWith('~~~')) {
			fence = !fence;
			continue;
		}
		if (fence) continue;
		const [n, h] = heading(lines[i]);
		if (!n) continue;
		if (start >= 0 && n <= level) return [start, i];
		if (start < 0 && h.toLowerCase() === 'runs') [start, level] = [i, n];
	}
	return [start, lines.length];
}

/** Adds a run line at the end of the Runs section (made if missing). */
export function appendRun(doc: string, line: string): string {
	doc = doc.replace(/\r\n/g, '\n');
	const lines = doc.replace(/\n+$/, '').split('\n');
	const [start, end] = runsSection(lines);
	if (start < 0) return doc.replace(/\n+$/, '') + '\n\n## Runs\n\n' + line + '\n';
	let at = end;
	while (at > start + 1 && !lines[at - 1].trim()) at--;
	const ins = at === start + 1 ? ['', line] : [line];
	if (at < lines.length && lines[at].trim()) ins.push('');
	return [...lines.slice(0, at), ...ins, ...lines.slice(at)].join('\n') + '\n';
}

/** A run line: "- 2026-12-21 · pass · dan — note". */
export function runLine(result: string, who: string, note: string, day = new Date().toISOString().slice(0, 10)): string {
	const n = note.split(/\s+/).filter(Boolean).join(' ');
	return `- ${day} · ${result} · ${who}` + (n ? ` — ${n}` : '');
}
