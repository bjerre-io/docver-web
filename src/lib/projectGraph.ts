// The project board's Graph (docver changes/bead-boards.md, 6): every bead of the
// project, epics collapsed to one node each until expanded into a box around their
// children; ELK lays it out (in a worker). Pure: what to show and the ELK graph;
// the component runs ELK and Svelte Flow draws.
import type { ElkNode } from 'elkjs/lib/elk-api.js';
import { CARD, DRAWN, STACK_ID, STACK_KEY, nodeKey, worstBlocker, type BeadGraph, type GraphEdge, type GraphNode } from './beadGraph.js';
import { boardColumn } from './beads.js';

export interface ShownNode {
	key: string;
	kind: 'bead' | 'epic' | 'group' | 'stack'; // group: an expanded epic, a box; stack: the closed beads
	bead: GraphNode;
	group?: string; // the expanded epic it sits in
	total?: number; // an epic's children
	closed?: number;
}
export interface Shown {
	nodes: ShownNode[]; // a group before what it holds
	graph: BeadGraph; // the shown beads with their edges moved onto collapsed epics: for the critical path and hover
}

const isEpic = (n: GraphNode) => n.issue_type === 'epic';

/** What the Graph shows with these epics expanded (node keys). */
export function collapse(g: BeadGraph, expanded: Set<string>): Shown {
	const byKey = new Map(g.nodes.map((n) => [nodeKey(n), n]));
	const parentEpic = (n: GraphNode) => {
		const p = n.parent ? byKey.get(n.database + '\n' + n.parent) : undefined;
		return p && isEpic(p) ? nodeKey(p) : null;
	};
	// Epic ancestors, nearest first; a cycle stops the walk.
	const ancestors = (k: string): string[] => {
		const out: string[] = [];
		for (let p = parentEpic(byKey.get(k)!); p && !out.includes(p) && p !== k; p = parentEpic(byKey.get(p)!)) out.push(p);
		return out;
	};
	const anc = new Map(g.nodes.map((n) => [nodeKey(n), ancestors(nodeKey(n))]));
	// A bead is shown as the outermost collapsed epic above it, or as itself.
	const rep = (k: string) => [...anc.get(k)!].reverse().find((a) => !expanded.has(a)) ?? k;
	const children = new Map<string, GraphNode[]>();
	for (const n of g.nodes) {
		const p = parentEpic(n);
		if (p) children.set(p, [...(children.get(p) ?? []), n]);
	}
	const shown = g.nodes.filter((n) => rep(nodeKey(n)) === nodeKey(n));
	const nodes: ShownNode[] = shown.map((n) => {
		const k = nodeKey(n);
		const kids = children.get(k) ?? [];
		const kind = isEpic(n) && kids.length ? (expanded.has(k) ? 'group' : 'epic') : 'bead';
		return { key: k, kind, bead: n, group: anc.get(k)![0], total: kids.length, closed: kids.filter((c) => c.status === 'closed').length };
	});
	// Groups first, outer before inner, so Svelte Flow sees a parent before its children.
	const depth = (s: ShownNode) => anc.get(s.key)!.length;
	nodes.sort((a, b) => Number(b.kind === 'group') - Number(a.kind === 'group') || (a.kind === 'group' ? depth(a) - depth(b) : 0));
	// An edge moved onto a collapsed epic is drawn by the worst of the blockers it
	// stands for (changes/board-v2.md 1), not by the epic's own state.
	const seen = new Map<string, GraphEdge>();
	const edges: GraphEdge[] = [];
	for (const e of g.edges) {
		if (!DRAWN.has(e.type)) continue;
		const from = rep(e.database + '\n' + e.from);
		const to = rep(e.database + '\n' + e.to);
		if (from === to || !byKey.has(from) || !byKey.has(to)) continue;
		const id = `${from}\n${to}\n${e.type}`;
		const b = byKey.get(e.database + '\n' + e.to);
		const st = b ? (b.status === 'closed' ? 'closed' : boardColumn(b)) : 'open';
		const had = seen.get(id);
		if (had) {
			had.blocker = worstBlocker(had.blocker, st);
			continue;
		}
		const out: GraphEdge = { database: e.database, from: byKey.get(from)!.id, to: byKey.get(to)!.id, type: e.type, blocker: st };
		seen.set(id, out);
		edges.push(out);
	}
	return { nodes, graph: { ...g, nodes: shown, edges } };
}

export const GROUP_PAD = { top: 40, side: 14 };

/** The ELK graph: layered, left to right (a blocker before what it blocks), groups
 * holding their children, edges across group boundaries. */
export function elkGraph(s: Shown): ElkNode {
	const elk = new Map<string, ElkNode>();
	for (const n of s.nodes) {
		if (n.kind === 'stack') continue;
		elk.set(n.key, n.kind === 'group'
			? { id: n.key, children: [], layoutOptions: { 'elk.padding': `[top=${GROUP_PAD.top},left=${GROUP_PAD.side},bottom=${GROUP_PAD.side},right=${GROUP_PAD.side}]` } }
			: { id: n.key, width: CARD.w, height: CARD.h });
	}
	const root: ElkNode = {
		id: 'root',
		layoutOptions: {
			'elk.algorithm': 'layered', 'elk.direction': 'RIGHT', 'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
			'elk.layered.spacing.nodeNodeBetweenLayers': String(CARD.gapX), 'elk.spacing.nodeNode': String(CARD.gapY),
			'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
			// Beads nothing blocks in the first layer: ready at the left (board v2, 3).
			'elk.layered.layering.strategy': 'LONGEST_PATH_SOURCE'
		},
		children: [],
		// The closed stack is placed by the component, after the open graph.
		edges: s.graph.edges.filter((e) => elk.has(e.database + '\n' + e.to) && elk.has(e.database + '\n' + e.from)).map((e) => ({ id: `${e.database}\n${e.from}\n${e.to}\n${e.type}`, sources: [e.database + '\n' + e.to], targets: [e.database + '\n' + e.from] }))
	};
	for (const n of s.nodes) if (elk.has(n.key)) (n.group && elk.has(n.group) ? elk.get(n.group)!.children! : root.children!).push(elk.get(n.key)!);
	return root;
}

/** Positions from a laid-out ELK graph, relative to the parent (as Svelte Flow wants). */
export function positions(root: ElkNode): Map<string, { x: number; y: number; w: number; h: number }> {
	const out = new Map<string, { x: number; y: number; w: number; h: number }>();
	const walk = (n: ElkNode) => {
		for (const c of n.children ?? []) {
			out.set(c.id, { x: c.x ?? 0, y: c.y ?? 0, w: c.width ?? CARD.w, h: c.height ?? CARD.h });
			walk(c);
		}
	};
	walk(root);
	return out;
}

/** The shown graph with closed beads and collapsed closed epics folded into the
 * closed stack (changes/board-v2.md 3); expanded epics stay, as boxes. */
export function foldShown(s: Shown, stackBead: GraphNode): Shown & { closedCount: number } {
	const gone = new Set(s.nodes.filter((n) => n.kind !== 'group' && n.bead.status === 'closed').map((n) => n.key));
	if (!gone.size) return { ...s, closedCount: 0 };
	const fromStack = new Set<string>();
	const edges: GraphEdge[] = [];
	for (const e of s.graph.edges) {
		const f = gone.has(e.database + '\n' + e.from);
		const t = gone.has(e.database + '\n' + e.to);
		if (!f && !t) edges.push(e);
		else if (!f && t && e.type === 'blocks' && !fromStack.has(e.database + '\n' + e.from)) {
			fromStack.add(e.database + '\n' + e.from);
			edges.push({ database: e.database, from: e.from, to: STACK_ID, type: 'blocks', blocker: 'closed' });
		}
	}
	const nodes = s.nodes.filter((n) => !gone.has(n.key));
	nodes.push({ key: STACK_KEY, kind: 'stack', bead: stackBead, total: gone.size });
	return { nodes, graph: { ...s.graph, nodes: s.graph.nodes.filter((n) => !gone.has(nodeKey(n))), edges }, closedCount: gone.size };
}
