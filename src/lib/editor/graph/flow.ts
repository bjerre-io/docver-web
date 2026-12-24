// The Graph's edges as Svelte Flow draws them, shared by the document and project
// graphs (changes/board-v2.md 1): an arrow runs from the bead that has to finish
// first to the bead waiting for it; open blockers are solid in the blocker's state
// colour, closed ones faint and dashed, discovered-from dotted without a head.
import { MarkerType, type Edge } from '@xyflow/svelte';
import { edgeEnds, edgeKey, edgeStyle, type BeadGraph, type GraphNode } from '../../beadGraph.js';

/** Arrowhead colours by edge style (the CSS colours the line the same). */
const COLOUR: Record<string, string> = {
	'from-ready': '#2da44e',
	'from-open': '#6e7781',
	'from-in_progress': '#d29922',
	'from-blocked': '#cf222e',
	'from-deferred': '#8c959f',
	done: '#8c959f'
};

export const fid = (k: string) => k.replace('\n', '/');

export function flowEdges(
	g: BeadGraph,
	opts: { byKey: Map<string, GraphNode>; lit: Set<string> | null; critical: Set<string>; real?: Set<string> }
): Edge[] {
	return g.edges.map((e) => {
		const k = edgeKey(e);
		const style = edgeStyle(e, opts.byKey);
		const { source, target } = edgeEnds(e);
		const crit = opts.critical.has(k);
		return {
			id: k.replaceAll('\n', '/'),
			source: fid(source),
			target: fid(target),
			class: ['dep', style, { critical: crit, lit: !!opts.lit?.has(k), dim: !!opts.lit && !opts.lit.has(k) }],
			markerEnd: e.type === 'blocks' ? { type: MarkerType.ArrowClosed, width: 16, height: 16, color: COLOUR[style] ?? COLOUR['from-open'] } : undefined,
			focusable: false,
			zIndex: 1,
			// Only a real blocks edge can be removed: not one moved onto an epic or from the stack.
			data: { type: e.to.endsWith('closed-stack') || (opts.real && !opts.real.has(k)) ? 'moved' : e.type }
		} satisfies Edge;
	});
}
