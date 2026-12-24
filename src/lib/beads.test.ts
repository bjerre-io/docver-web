import { describe, expect, it } from 'vitest';
import { cardFacts, scopeToDoc, docProgress, beadGaps, epicSummaries, projectLanes, boardColumns, boardLanes, viewParam, beadIdRegex, beadTarget, findBeadIds, beadParam, databaseFor, depGroups, bySection, chip, glyph, groupBeads, isBeadID, matches, parseFilter, tabCount, wantsBeadsTab, writeFilter, type Bead } from './beads.js';

const b = (id: string, section: string, status = 'open', drift: Bead['drift'] = 'current'): Bead => ({
	database: 'docver',
	id,
	title: id,
	status,
	issue_type: 'task',
	ready: false,
	updated_at: '',
	ref: '',
	path: 'spec/x.md',
	section,
	role: 'spec',
	drift
});

describe('beads', () => {
	it('groups by section in heading order, whole document first', () => {
		const g = bySection([b('a', 'plan'), b('b', ''), b('c', 'design'), b('d', 'gone'), b('a', 'plan')], ['design', 'plan']);
		expect(g.map((x) => x.section)).toEqual(['', 'design', 'plan', 'gone']);
		expect(g[2].beads.map((x) => x.id)).toEqual(['a']);
	});
	it('chips count by status and rebase', () => {
		const c = chip([b('a', 's', 'in_progress'), b('b', 's'), b('c', 's'), b('d', 's', 'closed'), b('e', 's', 'open', 'changed'), b('f', 's', 'closed', 'changed')]);
		expect(c.map((x) => `${x.glyph}${x.n}`).join(' ')).toBe('◐1 ○3 ✓2 ⟲1');
	});
	it('knows glyphs and bead ids', () => {
		expect(glyph('closed')).toBe('✓');
		expect(isBeadID('dv-a1b')).toBe(true);
		expect(isBeadID('dv-qtv.1')).toBe(true);
		expect(isBeadID('checkout flow')).toBe(false);
	});
});

describe('the Beads tab', () => {
	const q = (s: string) => new URLSearchParams(s);
	it('reads and writes filters in the URL, defaults left out', () => {
		const f = parseFilter(q('view=x'));
		expect(f).toMatchObject({ scope: 'doc', status: ['open', 'in_progress'], ready: false, group: null, sort: 'priority' });
		expect(writeFilter(f, q('view=x')).toString()).toBe('view=x');
		expect(wantsBeadsTab(q('view=x'))).toBe(false);
		const g = parseFilter(q('beads=open,ready,needs&btype=bug&bprio=1&bwho=-&bq=Key&bscope=set&bgroup=epic&bsort=updated'));
		expect(g).toMatchObject({ scope: 'set', status: ['open'], ready: true, needs: true, type: 'bug', priority: 1, assignee: '-', q: 'Key', group: 'epic', sort: 'updated' });
		expect(parseFilter(writeFilter(g, q(''))).status).toEqual(['open']);
		expect(writeFilter({ ...g, status: ['open', 'in_progress', 'blocked', 'closed'] }, q('')).get('beads')).toBe('all,ready,needs');
		expect(parseFilter(q('beads=all')).status).toHaveLength(4);
		expect(parseFilter(q('bprio=9')).priority).toBeNull();
		expect(wantsBeadsTab(q('bscope=set'))).toBe(true);
	});
	it('filters', () => {
		const f = parseFilter(q(''));
		const x = { ...b('dw-1', 's'), ready: true, priority: 1, assignee: 'dan', labels: ['ui'] };
		expect(matches(x, f)).toBe(true);
		expect(matches({ ...x, status: 'closed' }, f)).toBe(false);
		expect(matches({ ...x, status: 'hooked' }, f)).toBe(true);
		expect(matches(x, parseFilter(q('beads=ready')))).toBe(true);
		expect(matches({ ...x, ready: false }, parseFilter(q('beads=ready')))).toBe(false);
		expect(matches(x, parseFilter(q('beads=needs')))).toBe(false);
		expect(matches({ ...x, drift: 'behind' }, parseFilter(q('beads=needs')))).toBe(true);
		expect(matches({ ...x, drift: '', ref: '' }, parseFilter(q('beads=needs')))).toBe(false);
		expect(matches(x, parseFilter(q('bwho=-')))).toBe(false);
		expect(matches(x, parseFilter(q('blabel=ui&bprio=1&bq=DW-')))).toBe(true);
		expect(matches(x, parseFilter(q('btype=bug')))).toBe(false);
	});
	it('groups by document and by epic, one row per bead', () => {
		const epic = { ...b('dw-e', ''), issue_type: 'epic', ref: '', path: '', drift: '' as const, role: '' as const };
		const c1 = { ...b('dw-e.1', 's'), parent: 'dw-e', ref: 'r', path: 'a.md' };
		const c1b = { ...c1, path: 'b.md' };
		const sub = { ...b('dw-e.1.1', 's'), parent: 'dw-e.1', ref: 'r', path: 'a.md', priority: 0 };
		const loose = { ...b('dw-x', ''), ref: '', path: '', drift: '' as const, role: '' as const };
		const byDoc = groupBeads([c1, c1b, sub, loose], 'doc', 'priority', { titles: { 'a.md': 'A' } });
		expect(byDoc.map((g) => [g.label, g.beads.map((x) => x.id)])).toEqual([['A', ['dw-e.1.1', 'dw-e.1']], ['b.md', ['dw-e.1']], ['Not in a document', ['dw-x']]]);
		const byEpic = groupBeads([c1, c1b, sub, loose], 'epic', 'priority', { all: [epic] });
		expect(byEpic.map((g) => [g.key, g.beads.map((x) => x.id)])).toEqual([['docver dw-e', ['dw-e.1.1', 'dw-e.1']], ['', ['dw-x']]]);
		expect(byEpic[0].label).toBe('dw-e dw-e');
		expect(groupBeads([c1, c1b], 'flat', 'priority')[0].beads).toHaveLength(1);
		expect(groupBeads([c1, { ...b('z', 'plan') }], 'section', 'priority', { slugs: ['plan', 's'], headings: { plan: 'Plan' } }).map((g) => g.label)).toEqual(['Plan', '#s']);
		expect(tabCount([c1, c1b, { ...sub, status: 'closed' }])).toEqual({ closed: 1, total: 2 });
	});
});

describe('the bead view', () => {
	it('finds a bead\'s database by its prefix, the longest first', () => {
		const ps = [{ database: 'docver', prefix: 'dv' }, { database: 'web', prefix: 'dw' }, { database: 'webx', prefix: 'dw-x' }];
		expect(databaseFor('dw-aij.3', ps)).toBe('web');
		expect(databaseFor('DV-a1b', ps)).toBe('docver');
		expect(databaseFor('dw-x-abc', ps)).toBe('webx');
		expect(databaseFor('zz-abc', ps)).toBeNull();
		expect(databaseFor('dvx-abc', ps)).toBeNull();
	});
	it('lists edges by kind, both ways', () => {
		const g = depGroups({
			depends_on: [{ id: 'e', type: 'parent-child' }, { id: 'k', type: 'blocks' }, { id: 'r', type: 'related' }, { id: 's', type: 'supersedes' }],
			dependents: [{ id: 'c', type: 'blocks' }, { id: 'f', type: 'discovered-from' }]
		});
		expect(g.map((x) => `${x.label}:${x.edges.map((e) => e.id).join(',')}`)).toEqual(['Blocked by:k', 'Blocks:c', 'Parent:e', 'Discovered here:f', 'Related:r', 'Other:s']);
	});
	it('reads ?bead=', () => {
		expect(beadParam(new URLSearchParams('bead=dw-aij.3'))).toBe('dw-aij.3');
		expect(beadParam(new URLSearchParams('bead=<b>'))).toBeNull();
		expect(beadParam(new URLSearchParams(''))).toBeNull();
	});
});

describe('bead ids in text', () => {
	const re = beadIdRegex(['dv', 'dw']);
	const known = new Set(['dv-a1b', 'dw-aij.3', 'dw-aij']);
	const ids = (t: string) => findBeadIds(t, re, (id) => known.has(id.toLowerCase())).map((x) => `${x.id}@${x.from}`);
	it('finds known beads as whole tokens', () => {
		expect(ids('See dv-a1b and dw-aij.3.')).toEqual(['dv-a1b@4', 'dw-aij.3@15']);
		expect(ids('(dw-aij), dw-aij:')).toEqual(['dw-aij@1', 'dw-aij@10']);
		expect(ids('DV-A1B')).toEqual(['DV-A1B@0']);
	});
	it('leaves other tokens alone', () => {
		expect(ids('dv-zzz names no bead')).toEqual([]);
		expect(ids('xdv-a1b dv-a1bc a/dv-a1b #dv-a1b dv-a1b-x dv-a1b.md')).toEqual([]);
		expect(ids('zz-a1b')).toEqual([]);
		expect(findBeadIds('dv-a1b', beadIdRegex([]), () => true)).toEqual([]);
	});
	it('reads [[bead:id]]', () => {
		expect(beadTarget('bead:zz-9q1')).toBe('zz-9q1');
		expect(beadTarget(' bead: dv-a1b ')).toBe('dv-a1b');
		expect(beadTarget('spec/beads')).toBeNull();
		expect(beadTarget('bead:not an id')).toBeNull();
	});
});

describe('document board', () => {
	it('puts beads in columns by where they stand; filters apply except status', () => {
		const ready = { ...b('a-1', 's'), ready: true };
		const hooked = b('a-2', 's', 'hooked');
		const deferred = b('a-3', 's', 'deferred');
		const bug = { ...b('a-4', 's', 'blocked'), issue_type: 'bug' };
		const done = b('a-5', 's', 'closed');
		const all = [ready, hooked, deferred, bug, done, ready]; // a bead with two references counts once
		const f = parseFilter(new URLSearchParams()); // open + in progress by default
		const c = boardColumns(all, f);
		expect(Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.map((x) => x.id)]))).toEqual({
			ready: ['a-1'], in_progress: ['a-2'], blocked: ['a-4'], open: ['a-3'], closed: ['a-5']
		});
		expect(boardColumns(all, parseFilter(new URLSearchParams('btype=bug'))).blocked.map((x) => x.id)).toEqual(['a-4']);
		expect(boardColumns(all, parseFilter(new URLSearchParams('btype=bug'))).ready).toEqual([]);
	});
	it('lays swimlanes per section in document order, whole document first', () => {
		const x = { ...b('a-1', 'second'), heading: 'Second' };
		const y = { ...b('a-2', 'first'), ready: true };
		const z = b('a-3', '');
		const gone = b('a-4', 'old-heading');
		const both = [b('a-5', 'first', 'closed'), b('a-5', 'second', 'closed')];
		const lanes = boardLanes([x, y, z, gone, ...both], parseFilter(new URLSearchParams()), ['first', 'second']);
		expect(lanes.map((l) => `${l.section}:${l.n}`)).toEqual([':1', 'first:2', 'second:2', 'old-heading:1']);
		expect(lanes[1].cols.ready.map((b) => b.id)).toEqual(['a-2']);
		expect(lanes[2].heading).toBe('Second');
		// a lane the filters empty is left out
		expect(boardLanes([x, y], parseFilter(new URLSearchParams('bq=a-2')), ['first', 'second']).map((l) => l.section)).toEqual(['first']);
	});
	it('reads ?view=board', () => {
		expect(viewParam(new URLSearchParams('view=board'))).toBe('board');
		expect(viewParam(new URLSearchParams('view=x'))).toBe('doc');
		expect(viewParam(new URLSearchParams())).toBe('doc');
	});
});

describe('project board', () => {
	const epic = { ...b('p-1', ''), issue_type: 'epic', title: 'Caching', path: 'changes/c.md', ref: 'docver:s/changes/c.md' };
	const linked = { ref: 'docver:s/spec/x.md#s' };
	const done = { ...b('p-1.1', 's', 'closed'), ...linked, parent: 'p-1' };
	const ready = { ...b('p-1.2', 's'), ...linked, parent: 'p-1', ready: true, assignee: 'dan' };
	const waiting = { ...b('p-1.3', 's', 'open', 'changed'), ...linked, parent: 'p-1', path: 'spec/y.md' };
	const loose = { ...b('p-2', ''), ref: '', path: '', role: '' as const, drift: '' as const };
	const all = [epic, done, ready, waiting, loose, { ...ready, path: 'spec/y.md' }];
	const f = parseFilter(new URLSearchParams());
	const lanes = (by: Parameters<typeof projectLanes>[2]) => projectLanes(all, f, by, { titles: { 'spec/x.md': 'X' } }).map((l) => `${l.label}:${l.n}`);
	it('lays lanes by epic, document, assignee or none', () => {
		expect(lanes('epic')).toEqual(['Caching (p-1):3', 'No epic:1']);
		expect(lanes('doc')).toEqual(['changes/c.md:1', 'X:2', 'spec/y.md:2', 'Not in docver:1']);
		expect(lanes('who')).toEqual(['dan:1', 'Nobody:4']);
		expect(lanes('none')).toEqual(['All beads:5']);
	});
	it('sums each epic’s progress', () => {
		const [s] = epicSummaries(all);
		expect([s.total, s.closed, s.ready, s.waiting, s.drift, s.path]).toEqual([3, 1, 1, 1, 1, 'changes/c.md']);
	});
	it('finds the gaps', () => {
		const g = beadGaps(all);
		expect(g.unlinked.map((x) => x.id)).toEqual(['p-2']);
		expect(g.rebase.map((x) => x.id)).toEqual(['p-1.3']);
	});
});

describe('board links', () => {
	const b = (id: string, more: Partial<Bead> = {}): Bead => ({ database: 'db', id, title: id, status: 'open', issue_type: 'task', ready: false, updated_at: '', ref: '', path: '', section: '', role: '', drift: '', ...more } as Bead);
	const beads = [
		b('E', { issue_type: 'epic', path: 'changes/x.md' }),
		b('a', { parent: 'E', path: 'changes/x.md', status: 'closed' }),
		b('a', { parent: 'E', path: 'spec/y.md', status: 'closed' }), // a second reference
		b('c', { parent: 'E' }), // under the epic, pointing nowhere
		b('d', { path: 'spec/y.md' })
	];
	it('scopes the board to a document, its epic and the epic’s beads', () => {
		expect(scopeToDoc(beads, 'changes/x.md').map((x) => x.id + ':' + x.path)).toEqual(['E:changes/x.md', 'a:changes/x.md', 'a:spec/y.md', 'c:']);
		expect(scopeToDoc(beads, 'spec/y.md').map((x) => x.id)).toEqual(['a', 'a', 'd']);
	});
	it('counts a document’s beads, epics left out', () => {
		expect(docProgress(scopeToDoc(beads, 'changes/x.md'))).toEqual({ closed: 1, total: 2 });
	});
});

describe('cards (board v2, 4)', () => {
	const base = { database: 'db', title: 'T', status: 'open', issue_type: 'task', ready: false, updated_at: '', ref: 'docver:s/spec/pay.md#refunds', path: 'spec/pay.md', section: 'refunds', heading: 'Refunds', role: 'spec', drift: 'current' } as const;
	const epic = { ...base, id: 'dv-e', title: 'Payments', issue_type: 'epic' };
	const byId = new Map([['db\ndv-e', epic as Bead]]);
	it('shows the summary, three labels and how many more, the epic, where, and open blockers', () => {
		const f = cardFacts({ ...base, id: 'dv-1', summary: 'Pay back what was charged', labels: ['a', 'b', 'c', 'd', 'e'], parent: 'dv-e', blocked_by: ['dv-2'] } as Bead, byId, true);
		expect(f).toEqual({ summary: 'Pay back what was charged', labels: ['a', 'b', 'c'], moreLabels: 2, epic: 'Payments', where: 'pay › Refunds', waits: ['dv-2'] });
	});
	it('leaves out what the board already says, a summary equal to the title, and a closed bead\u2019s blockers', () => {
		const f = cardFacts({ ...base, id: 'dv-1', status: 'closed', summary: 'T', parent: 'dv-x', blocked_by: ['dv-2'] } as Bead, byId, false);
		expect(f).toMatchObject({ summary: '', epic: 'dv-x', where: '', waits: [], moreLabels: 0 });
	});
	it('shows the summary as plain text', () => {
		expect(cardFacts({ ...base, id: 'dv-1', summary: 'Tag **v1** with `git tag`, see [the plan](https://x.y)' } as Bead, byId, false).summary).toBe('Tag v1 with git tag, see the plan');
	});
});
