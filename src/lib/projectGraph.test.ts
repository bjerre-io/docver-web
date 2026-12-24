import { describe, expect, it } from 'vitest';
import { collapse, elkGraph, foldShown, positions } from './projectGraph.js';
import { STACK_ID, STACK_KEY } from './beadGraph.js';
import type { BeadGraph, GraphNode } from './beadGraph.js';

const n = (id: string, more: Partial<GraphNode> = {}): GraphNode => ({
	database: 'db', id, title: id, status: 'open', issue_type: 'task', ready: false, updated_at: '', ref: '', path: '', section: '', role: '', drift: '', refs: [], ...more
});
const k = (id: string) => 'db\n' + id;
// Epic E holds a, b (closed); epic F holds c; d alone. a blocks c; b blocks d; c blocks a? no: d blocks a.
const g: BeadGraph = {
	set: 's',
	nodes: [n('E', { issue_type: 'epic' }), n('a', { parent: 'E' }), n('b', { parent: 'E', status: 'closed' }), n('F', { issue_type: 'epic' }), n('c', { parent: 'F' }), n('d')],
	edges: [
		{ database: 'db', from: 'c', to: 'a', type: 'blocks' },
		{ database: 'db', from: 'd', to: 'b', type: 'blocks' },
		{ database: 'db', from: 'a', to: 'b', type: 'blocks' }, // inside E
		{ database: 'db', from: 'a', to: 'E', type: 'parent-child' }
	]
};
const edges = (s: ReturnType<typeof collapse>) => s.graph.edges.map((e) => `${e.to}>${e.from}`).sort();

describe('project graph', () => {
	it('collapses every epic to one node, moving its children’s edges onto it', () => {
		const s = collapse(g, new Set());
		expect(s.nodes.map((x) => `${x.bead.id}:${x.kind}`)).toEqual(['E:epic', 'F:epic', 'd:bead']);
		expect(s.nodes[0]).toMatchObject({ total: 2, closed: 1 });
		expect(edges(s)).toEqual(['E>F', 'E>d']); // a→c becomes E→F, b→d becomes E→d; a→b inside E goes
	});
	it('expands an epic into a box around its children', () => {
		const s = collapse(g, new Set([k('E')]));
		expect(s.nodes.map((x) => `${x.bead.id}:${x.kind}${x.group ? '@' + x.group.split('\n')[1] : ''}`)).toEqual(['E:group', 'a:bead@E', 'b:bead@E', 'F:epic', 'd:bead']);
		expect(edges(s)).toEqual(['a>F', 'b>a', 'b>d']);
		const elk = elkGraph(s);
		const box = elk.children!.find((c) => c.id === k('E'))!;
		expect(box.children!.map((c) => c.id)).toEqual([k('a'), k('b')]);
		expect(elk.edges!.find((e) => e.sources[0] === k('a') && e.targets[0] === k('F'))).toBeTruthy(); // an arrow leaves the box
	});
	it('nests an epic in an epic; a cycle of parents stops', () => {
		const nested: BeadGraph = { set: 's', nodes: [n('O', { issue_type: 'epic' }), n('I', { issue_type: 'epic', parent: 'O' }), n('x', { parent: 'I' })], edges: [] };
		expect(collapse(nested, new Set()).nodes.map((x) => x.bead.id)).toEqual(['O']);
		expect(collapse(nested, new Set([k('O')])).nodes.map((x) => `${x.bead.id}:${x.kind}`)).toEqual(['O:group', 'I:epic']);
		expect(collapse(nested, new Set([k('O'), k('I')])).nodes.map((x) => `${x.bead.id}:${x.kind}`)).toEqual(['O:group', 'I:group', 'x:bead']);
		const cyc: BeadGraph = { set: 's', nodes: [n('P', { issue_type: 'epic', parent: 'Q' }), n('Q', { issue_type: 'epic', parent: 'P' })], edges: [] };
		expect(() => collapse(cyc, new Set())).not.toThrow();
	});
	it('reads positions relative to the parent', () => {
		const p = positions({ id: 'root', children: [{ id: 'g', x: 10, y: 20, width: 300, height: 200, children: [{ id: 'a', x: 14, y: 40, width: 220, height: 78 }] }] });
		expect(p.get('a')).toEqual({ x: 14, y: 40, w: 220, h: 78 });
		expect(p.get('g')!.w).toBe(300);
	});
});

describe('project graph, board v2', () => {
	it('draws an edge moved onto a collapsed epic by its worst blocker', () => {
		const h: BeadGraph = {
			set: 's',
			nodes: [n('E', { issue_type: 'epic' }), n('a', { parent: 'E', status: 'closed' }), n('b', { parent: 'E', status: 'in_progress' }), n('z')],
			edges: [{ database: 'db', from: 'z', to: 'a', type: 'blocks' }, { database: 'db', from: 'z', to: 'b', type: 'blocks' }]
		};
		const s = collapse(h, new Set());
		expect(s.graph.edges).toEqual([{ database: 'db', from: 'z', to: 'E', type: 'blocks', blocker: 'in_progress' }]);
	});
	it('folds closed beads into the stack, which ELK leaves out', () => {
		const s = foldShown(collapse(g, new Set([k('E')])), n('closed-stack', { status: 'closed' }));
		expect(s.closedCount).toBe(1);
		expect(s.nodes.map((x) => `${x.bead.id}:${x.kind}`)).toEqual(['E:group', 'a:bead', 'F:epic', 'd:bead', 'closed-stack:stack']);
		// b (closed) blocked a and d: one arrow each from the stack
		expect(s.graph.edges.filter((e) => e.to === STACK_ID).map((e) => e.from).sort()).toEqual(['a', 'd']);
		const elk = elkGraph(s);
		expect(elk.children!.map((c) => c.id)).not.toContain(STACK_KEY);
		expect(elk.edges!.every((e) => !e.sources[0].endsWith(STACK_ID))).toBe(true);
	});
});
