// Acting on beads through docver's bead gateway (docver changes/bead-boards.md, 7.
// Writing; changes/beads-integration.md, From docver itself): each action is one bd
// call that docver runs as the signed-in user (docs-write only). docver rereads the
// database after a write, so reloading the beads shows it at once.
import { boardColumn, type Bead, type BoardColumn } from './beads.js';

export interface BeadChange {
	title?: string;
	status?: 'open' | 'in_progress' | 'blocked' | 'deferred';
	priority?: number;
	assignee?: string; // '' unassigns
	append_notes?: string;
	add_deps?: { id: string; type?: string }[];
	remove_deps?: string[];
}

/** What dropping a card in a column does; null when it's already there. */
export type Move = { kind: 'claim' } | { kind: 'update'; change: BeadChange } | { kind: 'close' };

export function columnMove(b: { status: string; ready?: boolean; assignee?: string }, to: BoardColumn): Move | null {
	const from = boardColumn(b as Bead);
	if (from === to || (b.status === 'open' && (to === 'ready' || to === 'open'))) return null;
	switch (to) {
		case 'ready':
		case 'open':
			return { kind: 'update', change: { status: 'open' } }; // ready or not is bd's to say
		case 'in_progress':
			return b.assignee ? { kind: 'update', change: { status: 'in_progress' } } : { kind: 'claim' };
		case 'blocked':
			return { kind: 'update', change: { status: 'blocked' } };
		case 'closed':
			return { kind: 'close' };
	}
}

/** Describes a move for a status line: "dv-1 claimed". */
export function moveText(id: string, m: Move, to: BoardColumn): string {
	if (m.kind === 'claim') return `${id} claimed`;
	if (m.kind === 'close') return `${id} closed`;
	return `${id} moved to ${to === 'ready' ? 'open' : to.replace('_', ' ')}`;
}

async function call(method: string, path: string, body?: unknown): Promise<unknown> {
	const r = await fetch('/api/v1' + path, {
		method,
		credentials: 'same-origin',
		headers: body === undefined ? {} : { 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const out = await r.json().catch(() => null);
	if (!r.ok) throw new Error((out as { detail?: string } | null)?.detail ?? `HTTP ${r.status}`);
	return out;
}
const at = (database: string, id: string) => `/beads/${encodeURIComponent(database)}/${encodeURIComponent(id)}`;

export const claimBead = (database: string, id: string) => call('POST', at(database, id) + '/claim');
export const updateBead = (database: string, id: string, c: BeadChange) => call('PATCH', at(database, id), c);
export const closeBead = (database: string, id: string, reason: string) => call('POST', at(database, id) + '/close', { reason });

/** Runs a move; close needs its reason. */
export function runMove(b: Pick<Bead, 'database' | 'id'>, m: Move, reason = ''): Promise<unknown> {
	if (m.kind === 'claim') return claimBead(b.database, b.id);
	if (m.kind === 'close') return closeBead(b.database, b.id, reason);
	return updateBead(b.database, b.id, m.change);
}

/** Draws "from blocks to": to depends on from. */
export const addBlocks = (database: string, from: string, to: string) => updateBead(database, to, { add_deps: [{ id: from, type: 'blocks' }] });
export const removeBlocks = (database: string, from: string, to: string) => updateBead(database, to, { remove_deps: [from] });
