import { describe, expect, it } from 'vitest';
import { chain, criticalPath, depths, filterGraph, layout, nodeKey, type BeadGraph, type GraphNode } from './beadGraph.js';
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
