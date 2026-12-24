// The document board's Graph (docver changes/bead-boards.md, 5): the layered layout
// (our own, as beadscope does), the critical path, and what a bead blocks and is
// blocked by. Pure: Svelte Flow draws what this returns.
import { boardColumn, matches, STATUSES, type Bead, type BeadFilter } from './beads.js';

export interface GraphNode extends Bead {
	refs: { path: string; section: string; heading?: string; drift: string }[];
	outside?: boolean; // not in the document or the filter: a node is blocked by it
}
/** From depends on To; for blocks, To blocks From. */
export interface GraphEdge {
	database: string;
	from: string;
	to: string;
	type: string;
	/** The worst state of the blockers an edge stands for, when it isn't simply To's:
	 * an edge moved onto a collapsed epic, or from the closed stack (board v2, 1). */
	blocker?: string;
}
export interface BeadGraph {
	set: string;
	path?: string;
	nodes: GraphNode[];
	edges: GraphEdge[];
}

const key = (db: string, id: string) => db + '\n' + id;
export const nodeKey = (n: Pick<Bead, 'database' | 'id'>) => key(n.database, n.id);
export const edgeKey = (e: GraphEdge) => `${e.database}\n${e.from}\n${e.to}\n${e.type}`;
/** The edges drawn: blocks (solid) and discovered-from (dashed). */
export const DRAWN = new Set(['blocks', 'discovered-from']);

/** The graph the filters leave: the Beads tab's, except status and ready (as the
 * Lists). A bead the filters leave out that blocks a kept one stays, faded (outside),
 * as an outside blocker does. */
export function filterGraph(g: BeadGraph, f: BeadFilter): BeadGraph {
	const all = { ...f, status: [...STATUSES], ready: false };
	const keep = new Set(g.nodes.filter((n) => !n.outside && matches(n, all)).map(nodeKey));
	const edges = g.edges.filter((e) => DRAWN.has(e.type) && keep.has(key(e.database, e.from)) && (keep.has(key(e.database, e.to)) || e.type === 'blocks'));
	const blockers = new Set(edges.map((e) => key(e.database, e.to)));
	const nodes = g.nodes
		.filter((n) => keep.has(nodeKey(n)) || blockers.has(nodeKey(n)))
		.map((n) => (keep.has(nodeKey(n)) ? n : { ...n, outside: true }));
	const have = new Set(nodes.map(nodeKey));
	return { ...g, nodes, edges: edges.filter((e) => have.has(key(e.database, e.to))) };
}

/** Each node's column: its depth in the chain of open blocks (0 = nothing open in the
 * graph blocks it, so the ready beads are at the left; changes/board-v2.md 3). A closed
 * blocker no longer counts; a cycle is cut where it closes. */
export function depths(g: BeadGraph): Map<string, number> {
	const status = new Map(g.nodes.map((n) => [nodeKey(n), n.status]));
	const blockers = new Map<string, string[]>();
	for (const e of g.edges) {
		if (e.type !== 'blocks' || status.get(key(e.database, e.to)) === 'closed' || status.get(key(e.database, e.from)) === 'closed') continue;
		blockers.set(key(e.database, e.from), [...(blockers.get(key(e.database, e.from)) ?? []), key(e.database, e.to)]);
	}
	const d = new Map<string, number>();
	const visiting = new Set<string>();
	const depth = (k: string): number => {
		if (d.has(k)) return d.get(k)!;
		if (visiting.has(k)) return 0;
		visiting.add(k);
		let n = 0;
		for (const b of blockers.get(k) ?? []) n = Math.max(n, depth(b) + 1);
		visiting.delete(k);
		d.set(k, n);
		return n;
	};
	for (const n of g.nodes) depth(nodeKey(n));
	return d;
}

export const CARD = { w: 220, h: 92, gapX: 70, gapY: 22 };

/** The closed stack's node (board v2, 3): closed beads folded into one card. */
export const STACK_ID = 'closed-stack';
export const STACK_KEY = '\n' + STACK_ID;

/** Positions: a column per depth (ready first, then priority, then id); closed beads
 * in a last column of their own, or the closed stack there (STACK_KEY) when the
 * graph has one. */
export function layout(g: BeadGraph, stack = false): Map<string, { x: number; y: number; col: number }> {
	const d = depths(g);
	const cols = new Map<number, GraphNode[]>();
	let last = 0;
	for (const n of g.nodes) if (n.status !== 'closed') last = Math.max(last, d.get(nodeKey(n)) ?? 0);
	const closedCol = g.nodes.some((n) => n.status !== 'closed') ? last + 1 : 0;
	for (const n of g.nodes) {
		const c = n.status === 'closed' ? closedCol : (d.get(nodeKey(n)) ?? 0);
		cols.set(c, [...(cols.get(c) ?? []), n]);
	}
	const out = new Map<string, { x: number; y: number; col: number }>();
	for (const [c, ns] of cols) {
		ns.sort((a, b) => Number(b.ready) - Number(a.ready) || (a.priority ?? 9) - (b.priority ?? 9) || a.id.localeCompare(b.id));
		ns.forEach((n, i) => out.set(nodeKey(n), { x: c * (CARD.w + CARD.gapX), y: i * (CARD.h + CARD.gapY), col: c }));
	}
	if (stack) out.set(STACK_KEY, { x: (g.nodes.length ? last + 1 : 0) * (CARD.w + CARD.gapX), y: 0, col: last + 1 });
	return out;
}

/** The graph with its closed beads folded into the closed stack: they leave, and an
 * open bead one of them blocked gets one faint arrow from the stack instead, so the
 * history stays visible without pushing the open graph apart. */
export function foldClosed(g: BeadGraph): { graph: BeadGraph; closed: GraphNode[] } {
	const closed = g.nodes.filter((n) => n.status === 'closed');
	if (!closed.length) return { graph: g, closed };
	const gone = new Set(closed.map(nodeKey));
	const fromStack = new Set<string>();
	const edges: GraphEdge[] = [];
	for (const e of g.edges) {
		const f = gone.has(key(e.database, e.from));
		const t = gone.has(key(e.database, e.to));
		if (!f && !t) edges.push(e);
		else if (!f && t && e.type === 'blocks' && !fromStack.has(key(e.database, e.from))) {
			fromStack.add(key(e.database, e.from));
			edges.push({ database: e.database, from: e.from, to: STACK_ID, type: 'blocks', blocker: 'closed' });
		}
	}
	return { graph: { ...g, nodes: g.nodes.filter((n) => !gone.has(nodeKey(n))), edges }, closed };
}

/** An edge's source key (the blocker, where the arrow starts) and target key. */
export function edgeEnds(e: GraphEdge): { source: string; target: string } {
	return { source: e.to === STACK_ID ? STACK_KEY : key(e.database, e.to), target: key(e.database, e.from) };
}

/** How an edge is drawn (board v2, 1): blocks by its blocker's state, solid while it
 * still blocks (`from-<column>`), faint dashed once the blocker is closed (`done`);
 * discovered-from dotted without a head (`disc`). */
export function edgeStyle(e: GraphEdge, byKey: Map<string, GraphNode>): string {
	if (e.type !== 'blocks') return 'disc';
	const b = byKey.get(key(e.database, e.to));
	const st = e.blocker ?? (b ? (b.status === 'closed' ? 'closed' : boardColumn(b)) : 'open');
	return st === 'closed' ? 'done' : 'from-' + st;
}

/** The worst of two blocker states, for an edge standing for several (blocked first). */
export function worstBlocker(a: string | undefined, b: string): string {
	const order = ['blocked', 'in_progress', 'open', 'ready', 'deferred', 'closed'];
	if (a === undefined) return b;
	const ia = order.indexOf(a), ib = order.indexOf(b);
	return (ia < 0 ? 2 : ia) <= (ib < 0 ? 2 : ib) ? a : b;
}

/** For each node: the open beads it waits for and the open beads waiting for it,
 * through blocks (board v2, 3). A blocker the graph doesn't have counts as open. */
export function blockCounts(g: BeadGraph): Map<string, { waits: number; unblocks: number }> {
	const status = new Map(g.nodes.map((n) => [nodeKey(n), n.status]));
	const out = new Map<string, { waits: number; unblocks: number }>();
	const at = (k: string) => out.get(k) ?? (out.set(k, { waits: 0, unblocks: 0 }), out.get(k)!);
	for (const e of g.edges) {
		if (e.type !== 'blocks' || e.to === STACK_ID) continue;
		const f = key(e.database, e.from), t = key(e.database, e.to);
		if (status.get(t) !== 'closed') at(f).waits++;
		if (status.has(f) && status.get(f) !== 'closed') at(t).unblocks++;
	}
	return out;
}

/** The critical path: the longest blocks chain of beads not closed (two or more),
 * as node keys and edge keys. Ties go to the higher priority, then the lower id. */
export function criticalPath(g: BeadGraph): { nodes: Set<string>; edges: Set<string> } {
	const open = new Set(g.nodes.filter((n) => n.status !== 'closed').map(nodeKey));
	const blocks = g.edges.filter((e) => e.type === 'blocks' && open.has(key(e.database, e.from)) && open.has(key(e.database, e.to)));
	const blockedBy = new Map<string, GraphEdge[]>();
	for (const e of blocks) blockedBy.set(key(e.database, e.from), [...(blockedBy.get(key(e.database, e.from)) ?? []), e]);
	const byKey = new Map(g.nodes.map((n) => [nodeKey(n), n]));
	const best = new Map<string, { len: number; via: GraphEdge | null }>();
	const visiting = new Set<string>();
	const longest = (k: string): number => {
		if (best.has(k)) return best.get(k)!.len;
		if (visiting.has(k)) return 0;
		visiting.add(k);
		let len = 1;
		let via: GraphEdge | null = null;
		const es = [...(blockedBy.get(k) ?? [])].sort((a, b) => (byKey.get(key(a.database, a.to))?.priority ?? 9) - (byKey.get(key(b.database, b.to))?.priority ?? 9) || a.to.localeCompare(b.to));
		for (const e of es) {
			const l = longest(key(e.database, e.to)) + 1;
			if (l > len) (len = l), (via = e);
		}
		visiting.delete(k);
		best.set(k, { len, via });
		return len;
	};
	let end: string | null = null;
	const ends = [...open].sort((a, b) => (byKey.get(a)?.priority ?? 9) - (byKey.get(b)?.priority ?? 9) || a.localeCompare(b));
	for (const k of ends) if (end === null || longest(k) > longest(end)) end = k;
	const nodes = new Set<string>();
	const edges = new Set<string>();
	if (end === null || longest(end) < 2) return { nodes, edges };
	for (let k: string | null = end; k; ) {
		nodes.add(k);
		const via: GraphEdge | null = best.get(k)?.via ?? null;
		if (!via) break;
		edges.add(edgeKey(via));
		k = key(via.database, via.to);
	}
	return { nodes, edges };
}

/** Everything a bead blocks (downstream) and everything blocking it (upstream), the
 * bead included, with the blocks edges between them: what hover highlights. */
export function chain(g: BeadGraph, k: string): { nodes: Set<string>; edges: Set<string> } {
	const blocks = g.edges.filter((e) => e.type === 'blocks');
	const nodes = new Set([k]);
	const edges = new Set<string>();
	const walk = (from: string, up: boolean) => {
		for (const e of blocks) {
			const a = key(e.database, up ? e.from : e.to);
			const b = key(e.database, up ? e.to : e.from);
			if (a !== from || edges.has(edgeKey(e))) continue;
			edges.add(edgeKey(e));
			nodes.add(b);
			walk(b, up);
		}
	};
	walk(k, true);
	walk(k, false);
	return { nodes, edges };
}

/** The Lists' column a node would be in (ready, in_progress, ...): its colour. */
export const nodeColumn = (n: GraphNode) => boardColumn(n);

/** The graph narrowed to these beads (node keys); a bead outside them that blocks one
 * of them stays, as an outside node (the project board's `?pdoc=`). */
export function scopeGraph(g: BeadGraph, keep: Set<string>): BeadGraph {
	const blockers = new Set(g.edges.filter((e) => e.type === 'blocks' && keep.has(e.database + '\n' + e.from)).map((e) => e.database + '\n' + e.to));
	const nodes = g.nodes.filter((n) => keep.has(nodeKey(n)) || blockers.has(nodeKey(n))).map((n) => (keep.has(nodeKey(n)) ? n : { ...n, outside: true }));
	const ks = new Set(nodes.map(nodeKey));
	return { ...g, nodes, edges: g.edges.filter((e) => ks.has(e.database + '\n' + e.from) && ks.has(e.database + '\n' + e.to)) };
}
