// Beads (bd issues) pointing into documents, as docver caches them from Dolt
// (docver changes/beads-integration.md, Beads in docver-web). Bead text is written by
// agents: show it as plain text only.

export interface Bead {
	database: string;
	set?: string;
	id: string;
	title: string;
	status: string; // open, in_progress, blocked, deferred, closed, ...
	priority?: number;
	issue_type: string;
	assignee?: string;
	parent?: string;
	ready: boolean;
	updated_at: string;
	ref: string;
	path: string;
	section: string; // the heading's slug now; '' = the whole document
	heading?: string;
	item?: string;
	docver_sha?: string;
	role: 'spec' | 'source' | 'related';
	drift: Drift;
	external_ref?: string;
}

export type Drift = 'current' | 'behind' | 'changed' | 'moved' | 'orphaned';

export interface BeadSource {
	database: string;
	read_at?: string;
	stale: boolean;
	error?: string;
}

export interface BeadCounts {
	total: number;
	closed: number;
	in_progress: number;
	drifted: number;
}

export interface DocBeads {
	set: string;
	path?: string;
	beads: Bead[];
	sources: BeadSource[];
	docs?: Record<string, BeadCounts>;
}

/** One glyph per status: ○ open, ◐ in progress, ✓ closed, ⊘ blocked. */
export function glyph(status: string): string {
	switch (status) {
		case 'closed':
			return '✓';
		case 'in_progress':
		case 'hooked':
			return '◐';
		case 'blocked':
			return '⊘';
		default:
			return '○';
	}
}

/** What a drift means, for a title. */
export const driftText: Record<Drift, string> = {
	current: 'up to date with the design',
	behind: 'the document changed since this bead was planned, not its section',
	moved: 'its section was renamed or moved; the text is the same',
	changed: 'its section (or item) changed since this bead was planned',
	orphaned: 'its section or item is gone'
};

/** Drift that wants a look: needs a rebase (⟲) or is gone. */
export const needsRebase = (b: Bead) => b.status !== 'closed' && b.drift !== 'current';

/** Beads of a document grouped by the section they point at, in the document's
 *  heading order; the whole-document group first, unknown sections last. A bead with
 *  several references to one section is listed once there. */
export function bySection(beads: Bead[], slugs: string[]): { section: string; beads: Bead[] }[] {
	const groups = new Map<string, Bead[]>();
	for (const b of beads) {
		const g = groups.get(b.section) ?? [];
		if (!g.some((x) => x.database === b.database && x.id === b.id)) g.push(b);
		groups.set(b.section, g);
	}
	const rank = (s: string) => (s === '' ? -1 : slugs.indexOf(s) < 0 ? slugs.length : slugs.indexOf(s));
	return [...groups.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0])).map(([section, beads]) => ({ section, beads }));
}

/** Counts per status for a section's chip: `◐ 1  ○ 2  ✓ 3`, plus `⟲ n`. */
export function chip(beads: Bead[]): { glyph: string; n: number; status: string }[] {
	const order = ['in_progress', 'blocked', 'open', 'closed'];
	const m = new Map<string, number>();
	for (const b of beads) {
		const s = order.includes(b.status) ? b.status : b.status === 'hooked' ? 'in_progress' : 'open';
		m.set(s, (m.get(s) ?? 0) + 1);
	}
	const out = order.filter((s) => m.has(s)).map((s) => ({ glyph: glyph(s), n: m.get(s)!, status: s }));
	const r = beads.filter(needsRebase).length;
	if (r) out.push({ glyph: '⟲', n: r, status: 'rebase' });
	return out;
}

/** A bead id as bd makes them: prefix-hash, with .n for children. */
export const isBeadID = (q: string) => /^[a-z][a-z0-9_]*-[a-z0-9]{2,}(\.\d+)*$/i.test(q.trim());
