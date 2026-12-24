import { describe, expect, it } from 'vitest';
import { STACK_ID, STACK_KEY, blockCounts, chain, criticalPath, depths, edgeEnds, edgeStyle, filterGraph, foldClosed, layout, nodeKey, worstBlocker, type BeadGraph, type GraphNode } from './beadGraph.js';
import { parseFilter } from './beads.js';

const n = (id: string, status = 'open', more: Partial<GraphNode> = {}): GraphNode => ({
	database: 'db', id, title: id, status, issue_type: 'task', ready: false, updated_at: '', ref: 'docver:s/a.md#x', path: 'a.md', section: 'x', role: 'spec', drift: 'current', refs: [], ...more
});
const blocks = (from: string, to: string) => ({ database: 'db', from, to, type: 'blocks' });
const k = (id: string) => 'db\n' + id;
const ids = (s: Set<string>) => [...s].map((x) => x.split('\n')[1]).sort();

describe('bead graph', () => {
	// a ← b ← c (a blocks b, b blocks c), d alone, e closed blocks c
	const g: BeadGraph = {
		set: 's',
		nodes: [n('a', 'open', { priority: 1 }), n('b'), n('c'), n('d', 'open', { priority: 0 }), n('e', 'closed')],
		edges: [blocks('b', 'a'), blocks('c', 'b'), blocks('c', 'e'), { database: 'db', from: 'd', to: 'a', type: 'discovered-from' }]
	};
	it('gives a blocks chain of three three columns', () => {
		const d = depths(g);
		expect([d.get(k('a')), d.get(k('b')), d.get(k('c')), d.get(k('d')), d.get(k('e'))]).toEqual([0, 1, 2, 0, 0]);
		const p = layout(g);
		expect(p.get(k('d'))!.y).toBe(0); // priority 0 first in its column
		expect(p.get(k('a'))!.y).toBeGreaterThan(0);
		expect(p.get(k('c'))!.x).toBeGreaterThan(p.get(k('b'))!.x);
	});
	it('marks the longest chain of open beads critical', () => {
		const c = criticalPath(g);
		expect(ids(c.nodes)).toEqual(['a', 'b', 'c']);
		expect(c.edges.size).toBe(2);
		expect(criticalPath({ set: 's', nodes: [n('x')], edges: [] }).nodes.size).toBe(0);
	});
	it('survives a cycle', () => {
		const cyc: BeadGraph = { set: 's', nodes: [n('a'), n('b')], edges: [blocks('a', 'b'), blocks('b', 'a')] };
		expect(depths(cyc).size).toBe(2);
		expect(criticalPath(cyc).nodes.size).toBe(2);
	});
	it('highlights what a bead blocks and what blocks it', () => {
		expect(ids(chain(g, k('b')).nodes)).toEqual(['a', 'b', 'c']);
		expect(ids(chain(g, k('e')).nodes)).toEqual(['c', 'e']);
		expect(ids(chain(g, k('d')).nodes)).toEqual(['d']);
	});
	it('filters like the Lists; an outside blocker stays while a kept bead needs it', () => {
		const out: BeadGraph = { set: 's', nodes: [n('a'), n('b', 'open', { issue_type: 'bug' }), n('z', 'open', { outside: true })], edges: [blocks('b', 'a'), blocks('a', 'z')] };
		const all = filterGraph(out, parseFilter(new URLSearchParams()));
		expect(all.nodes.map(nodeKey).map((x) => x.split('\n')[1])).toEqual(['a', 'b', 'z']);
		const bugs = filterGraph(out, parseFilter(new URLSearchParams('btype=bug')));
		// a is filtered out but blocks b: it stays, faded; z, which only a needs, goes
		expect(bugs.nodes.map((x) => `${x.id}${x.outside ? ' (outside)' : ''}`)).toEqual(['a (outside)', 'b']);
		expect(bugs.edges).toEqual([blocks('b', 'a')]);
	});
});

describe('board v2: arrows, counts, layout, the closed stack', () => {
	// x (closed) and y (in progress) block z; z blocks w; r ready alone
	const g: BeadGraph = {
		set: 's',
		nodes: [n('x', 'closed'), n('y', 'in_progress'), n('z'), n('w'), n('r', 'open', { ready: true, priority: 3 }), n('q', 'open', { priority: 0 })],
		edges: [blocks('z', 'x'), blocks('z', 'y'), blocks('w', 'z'), { database: 'db', from: 'w', to: 'r', type: 'discovered-from' }]
	};
	const byKey = new Map(g.nodes.map((x) => [nodeKey(x), x]));
	it('styles an arrow by its blocker: open solid in its colour, closed done, discovered dotted', () => {
		expect(edgeStyle(blocks('z', 'x'), byKey)).toBe('done');
		expect(edgeStyle(blocks('z', 'y'), byKey)).toBe('from-in_progress');
		expect(edgeStyle(blocks('w', 'z'), byKey)).toBe('from-open');
		expect(edgeStyle({ database: 'db', from: 'w', to: 'r', type: 'discovered-from' }, byKey)).toBe('disc');
		expect(edgeStyle({ ...blocks('w', 'z'), blocker: 'blocked' }, byKey)).toBe('from-blocked');
	});
	it('counts open beads only: waits for 1 (the closed blocker left out), unblocks', () => {
		const c = blockCounts(g);
		expect(c.get(k('z'))).toEqual({ waits: 1, unblocks: 1 });
		expect(c.get(k('y'))).toEqual({ waits: 0, unblocks: 1 });
		expect(c.get(k('x'))).toEqual({ waits: 0, unblocks: 1 });
		expect(c.get(k('w'))).toEqual({ waits: 1, unblocks: 0 });
	});
	it('puts ready beads first in the first column and closed beads in a last column', () => {
		const p = layout(g);
		expect(p.get(k('r'))!.col).toBe(0);
		expect(p.get(k('r'))!.y).toBe(0); // ready before the higher priority q
		expect(p.get(k('z'))!.col).toBe(1); // the closed x doesn't push it right
		expect(p.get(k('w'))!.col).toBe(2);
		expect(p.get(k('x'))!.col).toBe(3);
	});
	it('folds closed beads into the stack, with one faint arrow per bead they blocked', () => {
		const { graph, closed } = foldClosed(g);
		expect(closed.map((x) => x.id)).toEqual(['x']);
		expect(graph.nodes.map((x) => x.id)).not.toContain('x');
		const fromStack = graph.edges.filter((e) => e.to === STACK_ID);
		expect(fromStack).toEqual([{ database: 'db', from: 'z', to: STACK_ID, type: 'blocks', blocker: 'closed' }]);
		expect(edgeEnds(fromStack[0])).toEqual({ source: STACK_KEY, target: k('z') });
		expect(edgeStyle(fromStack[0], byKey)).toBe('done');
		expect(layout(graph, true).get(STACK_KEY)!.col).toBe(3);
	});
	it('takes the worst of several blockers', () => {
		expect(worstBlocker('closed', 'in_progress')).toBe('in_progress');
		expect(worstBlocker('blocked', 'open')).toBe('blocked');
		expect(worstBlocker(undefined, 'closed')).toBe('closed');
	});
});
