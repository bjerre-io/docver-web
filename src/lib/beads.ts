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
	labels?: string[];
	parent?: string;
	ready: boolean;
	created_at?: string;
	updated_at: string;
	closed_at?: string;
	close_reason?: string;
	estimate?: number; // minutes
	ref: string; // '' for a bead that points nowhere in docver (set scope)
	path: string;
	section: string; // the heading's slug now; '' = the whole document
	heading?: string;
	item?: string;
	docver_sha?: string;
	role: 'spec' | 'source' | 'related' | '';
	drift: Drift | '';
	external_ref?: string;
	summary?: string; // the description's first line (board v2, 4)
	blocked_by?: string[]; // open blockers' ids
	unblocks?: number; // open beads waiting for it
}

export type Drift = 'current' | 'behind' | 'changed' | 'moved' | 'orphaned';

export interface BeadSource {
	database: string;
	prefix?: string;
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
export const needsRebase = (b: Bead) => b.status !== 'closed' && b.drift !== '' && b.drift !== 'current';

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

// The Beads tab (docver changes/bead-boards.md, 2. The Beads tab): filters, kept in
// the URL so a filtered view is linkable, grouping and sorting. All in the browser.

export const STATUSES = ['open', 'in_progress', 'blocked', 'closed'] as const;
export const statusText: Record<string, string> = { open: 'open', in_progress: 'in progress', blocked: 'blocked', closed: 'closed' };

export type Scope = 'doc' | 'set';
export type Grouping = 'section' | 'doc' | 'epic' | 'flat';
export type Sorting = 'priority' | 'updated';

export interface BeadFilter {
	scope: Scope;
	status: string[]; // of STATUSES; another bd status counts as open
	ready: boolean; // only beads in bd ready
	needs: boolean; // only beads whose design moved on (⟲) or is gone
	type: string;
	priority: number | null;
	assignee: string; // '-' = nobody
	label: string;
	q: string;
	group: Grouping | null; // null: the scope's default
	sort: Sorting;
}

export const DEFAULT_STATUS = ['open', 'in_progress'];

/** Reads ?beads=open,ready&btype=&bprio=&bwho=&blabel=&bq=&bscope=set&bgroup=&bsort=. */
type Query = Pick<URLSearchParams, 'get' | 'has' | 'toString'>;

export function parseFilter(q: Query): BeadFilter {
	const toks = (q.get('beads') ?? '').split(',').map((t) => t.trim()).filter(Boolean);
	let status = toks.filter((t) => (STATUSES as readonly string[]).includes(t));
	if (toks.includes('all')) status = [...STATUSES];
	if (!status.length) status = [...DEFAULT_STATUS];
	const prio = q.get('bprio');
	const group = q.get('bgroup');
	return {
		scope: q.get('bscope') === 'set' ? 'set' : 'doc',
		status,
		ready: toks.includes('ready'),
		needs: toks.includes('needs'),
		type: q.get('btype') ?? '',
		priority: prio !== null && /^[0-4]$/.test(prio) ? Number(prio) : null,
		assignee: q.get('bwho') ?? '',
		label: q.get('blabel') ?? '',
		q: q.get('bq') ?? '',
		group: group === 'section' || group === 'doc' || group === 'epic' || group === 'flat' ? group : null,
		sort: q.get('bsort') === 'updated' ? 'updated' : 'priority'
	};
}

/** Writes the filter into the query, leaving other parameters alone; defaults are left out. */
export function writeFilter(f: BeadFilter, q: Query): URLSearchParams {
	const out = new URLSearchParams(q.toString());
	for (const k of ['beads', 'btype', 'bprio', 'bwho', 'blabel', 'bq', 'bscope', 'bgroup', 'bsort']) out.delete(k);
	const st = STATUSES.filter((s) => f.status.includes(s));
	const isDefault = st.length === DEFAULT_STATUS.length && DEFAULT_STATUS.every((s) => st.includes(s as any));
	const toks = [...(isDefault ? [] : st.length === STATUSES.length ? ['all'] : st), ...(f.ready ? ['ready'] : []), ...(f.needs ? ['needs'] : [])];
	if (toks.length) out.set('beads', toks.join(','));
	if (f.type) out.set('btype', f.type);
	if (f.priority !== null) out.set('bprio', String(f.priority));
	if (f.assignee) out.set('bwho', f.assignee);
	if (f.label) out.set('blabel', f.label);
	if (f.q) out.set('bq', f.q);
	if (f.scope === 'set') out.set('bscope', 'set');
	if (f.group) out.set('bgroup', f.group);
	if (f.sort !== 'priority') out.set('bsort', f.sort);
	return out;
}

/** Whether the URL asks for the Beads tab. */
export const wantsBeadsTab = (q: Query) => ['beads', 'btype', 'bprio', 'bwho', 'blabel', 'bq', 'bscope', 'bgroup', 'bsort'].some((k) => q.has(k));

const statusOf = (b: Bead) => ((STATUSES as readonly string[]).includes(b.status) ? b.status : b.status === 'hooked' ? 'in_progress' : 'open');

export function matches(b: Bead, f: BeadFilter): boolean {
	if (!f.status.includes(statusOf(b))) return false;
	if (f.ready && !b.ready) return false;
	if (f.needs && !needsRebase(b)) return false;
	if (f.type && b.issue_type !== f.type) return false;
	if (f.priority !== null && b.priority !== f.priority) return false;
	if (f.assignee === '-' ? !!b.assignee : f.assignee && b.assignee !== f.assignee) return false;
	if (f.label && !(b.labels ?? []).includes(f.label)) return false;
	if (f.q) {
		const q = f.q.toLowerCase();
		if (!b.id.toLowerCase().includes(q) && !b.title.toLowerCase().includes(q)) return false;
	}
	return true;
}

/** The values the filter menus offer: what the beads in scope have. */
export function facets(beads: Bead[]) {
	const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort();
	return {
		types: uniq(beads.map((b) => b.issue_type)),
		assignees: uniq(beads.map((b) => b.assignee)),
		labels: uniq(beads.flatMap((b) => b.labels ?? [])),
		priorities: [...new Set(beads.map((b) => b.priority).filter((p): p is number => p !== undefined && p !== null))].sort()
	};
}

const key = (b: Bead) => b.database + ' ' + b.id;

/** One row per bead (a bead with several references in a group shows once). */
export function uniqueBeads(beads: Bead[]): Bead[] {
	const seen = new Set<string>();
	return beads.filter((b) => (seen.has(key(b)) ? false : (seen.add(key(b)), true)));
}

export function sortBeads(beads: Bead[], by: Sorting): Bead[] {
	const closed = (b: Bead) => (b.status === 'closed' ? 1 : 0);
	return [...beads].sort((a, b) =>
		closed(a) - closed(b) ||
		(by === 'updated'
			? (b.closed_at ?? b.updated_at).localeCompare(a.closed_at ?? a.updated_at)
			: (a.priority ?? 9) - (b.priority ?? 9) || Number(b.ready) - Number(a.ready)) ||
		a.id.localeCompare(b.id, undefined, { numeric: true })
	);
}

export interface BeadGroup {
	key: string; // a section slug, a path, an epic's id; '' = none
	label: string;
	beads: Bead[];
}

/** Groups the (filtered) beads. section: in heading order, the whole document first;
 *  doc: by document, in path order, beads pointing nowhere last; epic: by the epic they
 *  are under (all is every bead of the scope, to find epics); flat: one group. */
export function groupBeads(beads: Bead[], g: Grouping, sort: Sorting, ctx: { slugs?: string[]; headings?: Record<string, string>; titles?: Record<string, string>; all?: Bead[] } = {}): BeadGroup[] {
	if (g === 'section') {
		return bySection(beads, ctx.slugs ?? []).map((x) => ({
			key: x.section,
			label: x.section === '' ? 'Whole document' : (ctx.headings?.[x.section] ?? '#' + x.section),
			beads: sortBeads(x.beads, sort)
		}));
	}
	if (g === 'flat') return [{ key: '', label: '', beads: sortBeads(uniqueBeads(beads), sort) }];
	const groups = new Map<string, Bead[]>();
	const add = (k: string, b: Bead) => {
		const list = groups.get(k) ?? [];
		if (!list.some((x) => key(x) === key(b))) list.push(b);
		groups.set(k, list);
	};
	if (g === 'doc') {
		for (const b of beads) add(b.ref ? b.path : '', b);
		return [...groups.entries()]
			.sort((a, b) => (a[0] === '' ? 1 : b[0] === '' ? -1 : a[0].localeCompare(b[0])))
			.map(([k, bs]) => ({ key: k, label: k === '' ? 'Not in a document' : (ctx.titles?.[k] ?? k), beads: sortBeads(bs, sort) }));
	}
	// epic: the nearest ancestor of type epic (or the bead itself, for an epic).
	const all = new Map<string, Bead>();
	for (const b of [...(ctx.all ?? []), ...beads]) if (!all.has(key(b))) all.set(key(b), b);
	const epicOf = (b: Bead): Bead | null => {
		let cur: Bead | undefined = b;
		for (let n = 0; cur && n < 32; n++) {
			if (cur.issue_type === 'epic') return cur;
			cur = cur.parent ? all.get(cur.database + ' ' + cur.parent) : undefined;
		}
		return null;
	};
	const epics = new Map<string, Bead>();
	for (const b of beads) {
		const e = epicOf(b);
		if (e) epics.set(key(e), e);
		add(e ? key(e) : '', b);
	}
	return [...groups.entries()]
		.sort((a, b) => (a[0] === '' ? 1 : b[0] === '' ? -1 : a[0].localeCompare(b[0], undefined, { numeric: true })))
		.map(([k, bs]) => ({ key: k, label: k === '' ? 'No epic' : `${epics.get(k)!.id} ${epics.get(k)!.title}`, beads: sortBeads(bs, sort) }));
}

/** The tab's count: closed/all beads in scope, one per bead. */
export function tabCount(beads: Bead[]): { closed: number; total: number } {
	const u = uniqueBeads(beads);
	return { closed: u.filter((b) => b.status === 'closed').length, total: u.length };
}

// One bead in detail (docver changes/bead-boards.md, 4. The bead view), from
// GET /v1/beads/{database}/{id}.

export interface BeadRef {
	set: string;
	ref: string;
	path: string;
	section: string;
	heading?: string;
	item?: string;
	docver_sha?: string;
	role: 'spec' | 'source' | 'related';
	drift: Drift;
}

export interface BeadEdge {
	id: string;
	type: string; // blocks, parent-child, discovered-from, related, ...
	title?: string; // when docver has the other bead
	status?: string;
	ready?: boolean;
}

export interface BeadComment {
	author: string;
	text: string;
	created_at: string;
}

export interface BeadDetail extends Bead {
	spec_id?: string;
	description?: string;
	acceptance?: string;
	refs: BeadRef[];
	depends_on: BeadEdge[];
	dependents: BeadEdge[];
	notes?: string;
	design?: string;
	comments: BeadComment[]; // newest first
	live: boolean; // notes and comments read from bd now
	live_error?: string;
	source: BeadSource;
}

export interface BeadPrefix {
	database: string;
	prefix: string;
}

/** The database a bead id belongs to, by the longest known prefix it starts with
 *  (`dw-aij.3` → the database whose prefix is `dw`). */
export function databaseFor(id: string, prefixes: BeadPrefix[]): string | null {
	let best: BeadPrefix | null = null;
	for (const p of prefixes) {
		if (id.toLowerCase().startsWith(p.prefix.toLowerCase() + '-') && (!best || p.prefix.length > best.prefix.length)) best = p;
	}
	return best?.database ?? null;
}

/** A bead's edges as the view lists them, in this order; empty groups left out. */
export function depGroups(d: Pick<BeadDetail, 'depends_on' | 'dependents'>): { label: string; edges: BeadEdge[] }[] {
	const out = (type: string) => d.depends_on.filter((e) => e.type === type);
	const inn = (type: string) => d.dependents.filter((e) => e.type === type);
	const known = ['blocks', 'parent-child', 'discovered-from', 'related'];
	const groups = [
		{ label: 'Blocked by', edges: out('blocks') },
		{ label: 'Blocks', edges: inn('blocks') },
		{ label: 'Parent', edges: out('parent-child') },
		{ label: 'Children', edges: inn('parent-child') },
		{ label: 'Discovered from', edges: out('discovered-from') },
		{ label: 'Discovered here', edges: inn('discovered-from') },
		{ label: 'Related', edges: [...out('related'), ...inn('related')] },
		{ label: 'Other', edges: [...d.depends_on, ...d.dependents].filter((e) => !known.includes(e.type)) }
	];
	return groups.filter((g) => g.edges.length);
}

/** The bead to open, from ?bead= (an id as bd makes them), or null. */
export const beadParam = (q: Pick<URLSearchParams, 'get'>) => {
	const v = q.get('bead')?.trim() ?? '';
	return isBeadID(v) ? v : null;
};

// Bead ids written in documents are linked automatically (docver
// changes/bead-boards.md, 3. Bead references in documents): a token with a known
// prefix that names an existing bead. `[[bead:<id>]]` links any id.

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A regex for bead ids with these prefixes, as whole tokens (null with none). */
export function beadIdRegex(prefixes: string[]): RegExp | null {
	const ps = [...new Set(prefixes.filter(Boolean))].sort((a, b) => b.length - a.length).map(escRe);
	if (!ps.length) return null;
	return new RegExp(`(?<![\\w.\\-/#])(?:${ps.join('|')})-[a-z0-9]{2,}(?:\\.\\d+)*(?![\\w\\-]|\\.\\w)`, 'gi');
}

/** The bead ids in a line of text that name beads we know, with their offsets. */
export function findBeadIds(text: string, re: RegExp | null, known: (id: string) => boolean): { from: number; to: number; id: string }[] {
	if (!re) return [];
	const out: { from: number; to: number; id: string }[] = [];
	for (const m of text.matchAll(re)) {
		if (known(m[0])) out.push({ from: m.index!, to: m.index! + m[0].length, id: m[0] });
	}
	return out;
}

/** The id in a `[[bead:<id>]]` wiki target, or null. */
export const beadTarget = (target: string): string | null => {
	const m = /^\s*bead:\s*(\S+)\s*$/i.exec(target);
	return m && isBeadID(m[1]) ? m[1] : null;
};

/** One bead per id, from rows that may repeat a bead (one per reference). */
export function beadIndex(beads: Bead[]): Map<string, Bead> {
	const m = new Map<string, Bead>();
	for (const b of beads) if (!m.has(b.id.toLowerCase())) m.set(b.id.toLowerCase(), b);
	return m;
}

// The document board (docver changes/bead-boards.md, 5): Lists in columns by where a
// bead stands. Ready = open and in bd ready; any other bd status counts as open.
export const BOARD_COLUMNS = [
	{ id: 'ready', label: 'Ready' },
	{ id: 'in_progress', label: 'In progress' },
	{ id: 'blocked', label: 'Blocked' },
	{ id: 'open', label: 'Open' },
	{ id: 'closed', label: 'Closed' }
] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number]['id'];

export function boardColumn(b: Bead): BoardColumn {
	const s = statusOf(b);
	if (s === 'open') return b.ready ? 'ready' : 'open';
	return s as BoardColumn;
}

/** The board's beads by column: the filters apply, except status and ready (the columns are those). */
export function boardColumns(beads: Bead[], f: BeadFilter): Record<BoardColumn, Bead[]> {
	const all = { ...f, status: [...STATUSES], ready: false };
	const out = Object.fromEntries(BOARD_COLUMNS.map((c) => [c.id, [] as Bead[]])) as Record<BoardColumn, Bead[]>;
	for (const b of sortBeads(uniqueBeads(beads), f.sort)) if (matches(b, all)) out[boardColumn(b)].push(b);
	return out;
}

/** `?view=board` on an editor URL. */
export const viewParam = (q: Pick<URLSearchParams, 'get'>): 'doc' | 'board' => (q.get('view') === 'board' ? 'board' : 'doc');

/** Swimlanes per section, in document order (the whole document first): each lane's
 * beads by column. A bead referenced from two sections is in both lanes; lanes the
 * filters empty are left out. */
export function boardLanes(beads: Bead[], f: BeadFilter, slugs: string[]): { section: string; heading: string; cols: Record<BoardColumn, Bead[]>; n: number }[] {
	return bySection(beads, slugs)
		.map((g) => {
			const cols = boardColumns(g.beads, f);
			return { section: g.section, heading: g.beads.find((b) => b.heading)?.heading ?? '', cols, n: BOARD_COLUMNS.reduce((n, c) => n + cols[c.id].length, 0) };
		})
		.filter((l) => l.n > 0);
}

// The project board (docver changes/bead-boards.md, 6): every bead of the set's
// databases in the same columns, with swimlanes by epic, document or assignee; the
// epics with their progress; and the gaps.

export interface Lane {
	key: string;
	label: string;
	cols: Record<BoardColumn, Bead[]>;
	n: number;
	gone?: boolean; // a section whose heading is gone
	section?: string; // the document board's lanes
	href?: string; // where the lane's label goes
}
export type LaneBy = 'epic' | 'doc' | 'who' | 'none';
export const LANES: { id: LaneBy; label: string }[] = [
	{ id: 'epic', label: 'Epic' },
	{ id: 'doc', label: 'Document' },
	{ id: 'who', label: 'Assignee' },
	{ id: 'none', label: 'None' }
];

const isEpic = (b: Bead) => b.issue_type === 'epic';

function lane(key: string, label: string, beads: Bead[], f: BeadFilter, more: Partial<Lane> = {}): Lane {
	const cols = boardColumns(beads, f);
	return { key, label, cols, n: BOARD_COLUMNS.reduce((n, c) => n + cols[c.id].length, 0), ...more };
}

/** The project board's lanes: by epic (each epic's children; the epics are the lanes,
 * open ones first by priority; then "No epic"), by document (a bead in two documents
 * is in both; "Not in docver" last), by assignee ("Nobody" last), or one lane. Lanes
 * the filters empty are left out. */
export function projectLanes(beads: Bead[], f: BeadFilter, by: LaneBy, ctx: { titles?: Record<string, string>; docURL?: (path: string) => string } = {}): Lane[] {
	const one = uniqueBeads(beads);
	let lanes: Lane[];
	if (by === 'epic') {
		const epics = one.filter(isEpic);
		const ids = new Set(epics.map(key));
		const by = new Map<string, Bead[]>();
		for (const b of one) {
			if (isEpic(b)) continue;
			const k = b.parent && ids.has(b.database + ' ' + b.parent) ? b.database + ' ' + b.parent : '';
			by.set(k, [...(by.get(k) ?? []), b]);
		}
		const order = [...epics].sort((a, b) => Number(a.status === 'closed') - Number(b.status === 'closed') || (a.priority ?? 9) - (b.priority ?? 9) || a.id.localeCompare(b.id));
		lanes = order.map((e) => lane(key(e), `${e.title} (${e.id})`, by.get(key(e)) ?? [], f, { href: e.ref && ctx.docURL ? ctx.docURL(e.path) : undefined }));
		lanes.push(lane('', 'No epic', by.get('') ?? [], f));
	} else if (by === 'doc') {
		const by = new Map<string, Bead[]>();
		for (const b of beads) by.set(b.ref ? b.path : '', [...(by.get(b.ref ? b.path : '') ?? []), b]);
		const paths = [...by.keys()].filter((p) => p).sort();
		lanes = paths.map((p) => lane(p, ctx.titles?.[p] ?? p, uniqueBeads(by.get(p)!), f, { href: ctx.docURL?.(p) }));
		lanes.push(lane('', 'Not in docver', by.get('') ?? [], f));
	} else if (by === 'who') {
		const by = new Map<string, Bead[]>();
		for (const b of one) by.set(b.assignee ?? '', [...(by.get(b.assignee ?? '') ?? []), b]);
		lanes = [...by.keys()].filter((w) => w).sort().map((w) => lane(w, w, by.get(w)!, f));
		lanes.push(lane('', 'Nobody', by.get('') ?? [], f));
	} else lanes = [lane('', 'All beads', one, f)];
	return lanes.filter((l) => l.n > 0);
}

export interface EpicSummary {
	epic: Bead;
	path: string; // its change document ('' when it points nowhere)
	children: Bead[];
	total: number;
	closed: number;
	inProgress: number;
	ready: number;
	waiting: number; // open and not ready, or blocked
	drift: number;
}
/** Each epic with its children's progress: open epics first, by priority. */
export function epicSummaries(beads: Bead[]): EpicSummary[] {
	const one = uniqueBeads(beads);
	return one
		.filter(isEpic)
		.map((e) => {
			const children = one.filter((b) => b.database === e.database && b.parent === e.id);
			const col = (c: BoardColumn) => children.filter((b) => boardColumn(b) === c).length;
			return {
				epic: e, path: e.ref ? e.path : '', children, total: children.length, closed: col('closed'), inProgress: col('in_progress'),
				ready: col('ready'), waiting: col('open') + col('blocked'), drift: children.filter(needsRebase).length
			};
		})
		.sort((a, b) => Number(a.epic.status === 'closed') - Number(b.epic.status === 'closed') || (a.epic.priority ?? 9) - (b.epic.priority ?? 9) || a.epic.id.localeCompare(b.epic.id));
}

/** The gaps: open beads that point nowhere in docver (unplanned work, epics aside),
 * and beads whose design moved on (they need a look). */
export function beadGaps(beads: Bead[]): { unlinked: Bead[]; rebase: Bead[] } {
	const one = uniqueBeads(beads);
	const rebase = uniqueBeads(beads.filter(needsRebase));
	return { unlinked: one.filter((b) => !b.ref && b.status !== 'closed' && !isEpic(b)), rebase };
}

/** A document's beads for the project board (`?pdoc=`): the beads that point into it,
 * the epics among them and every bead under those epics (a change document's epic
 * points at the document; its children point at their plan items). All rows kept. */
export function scopeToDoc(beads: Bead[], path: string): Bead[] {
	const k = (db: string, id: string) => db + ' ' + id;
	const here = new Set(beads.filter((b) => b.path === path).map((b) => k(b.database, b.id)));
	const epics = new Set(beads.filter((b) => b.issue_type === 'epic' && here.has(k(b.database, b.id))).map((b) => k(b.database, b.id)));
	return beads.filter((b) => here.has(k(b.database, b.id)) || (b.parent && epics.has(k(b.database, b.parent))));
}

/** "3/5 beads" for a document's header: closed and all of its beads, epics left out. */
export function docProgress(beads: Bead[]): { closed: number; total: number } {
	const one = uniqueBeads(beads).filter((b) => b.issue_type !== 'epic');
	return { closed: one.filter((b) => b.status === 'closed').length, total: one.length };
}

/** What a card shows besides its id, title and priority (docver changes/board-v2.md
 * 4): the description's first line, up to three labels (and how many more), the
 * parent epic's title, the section it implements (where the board doesn't already
 * say it), and the open beads it waits for. */
export interface CardFacts {
	summary: string;
	labels: string[];
	moreLabels: number;
	epic: string; // the parent's title, or its id when the board doesn't have it
	where: string; // "path › heading", or ''
	waits: string[];
}
/** A Markdown line as plain text for a card: links to their text, emphasis and code marks gone. */
const plainLine = (s: string) => s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(\*\*|__|\*|_|`)(?=\S)([^*_`]*?\S)\1/g, '$2');
export function cardFacts(b: Bead, byId: Map<string, Bead>, showWhere: boolean): CardFacts {
	const labels = b.labels ?? [];
	const parent = b.parent ? byId.get(b.database + '\n' + b.parent) : undefined;
	const doc = b.path ? b.path.replace(/^.*\//, '').replace(/\.md$/, '') : '';
	return {
		summary: b.summary && b.summary !== b.title ? plainLine(b.summary) : '',
		labels: labels.slice(0, 3),
		moreLabels: Math.max(0, labels.length - 3),
		epic: b.parent ? (parent?.title ?? b.parent) : '',
		where: showWhere && b.ref ? [doc, b.heading].filter(Boolean).join(' › ') : '',
		waits: b.status === 'closed' ? [] : (b.blocked_by ?? [])
	};
}
