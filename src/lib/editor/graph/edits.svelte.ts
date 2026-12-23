// Drawing and removing blocks edges in a bead graph through docver's bead gateway
// (docver changes/bead-boards.md, 7. Writing): drag from a bead's right handle to
// another bead to say it blocks that one; click a blocks arrow to remove it. Node ids
// are "<database>/<id>"; both ends must be in the same database.
import { addBlocks, removeBlocks } from '../../beadActions.js';

const split = (fid: string) => {
	const i = fid.indexOf('/');
	return { database: fid.slice(0, i), id: fid.slice(i + 1) };
};

export class GraphEdits {
	busy = $state(false);
	status = $state('');
	failed = $state(false);
	constructor(private reload: () => Promise<void>) {}

	private async run(what: string, f: () => Promise<unknown>) {
		this.busy = true;
		this.status = '';
		this.failed = false;
		try {
			await f();
			this.status = what;
			await this.reload();
		} catch (e) {
			this.failed = true;
			this.status = String((e as Error)?.message ?? e);
		} finally {
			this.busy = false;
		}
	}

	/** A connection from source (the blocker) to target (the blocked). */
	connect(source: string, target: string) {
		const a = split(source), b = split(target);
		if (this.busy || a.database !== b.database || a.id === b.id) return;
		this.run(`${a.id} now blocks ${b.id}`, () => addBlocks(a.database, a.id, b.id));
	}

	/** A click on an edge: a blocks edge is removed after asking. */
	remove(edge: { source: string; target: string; data?: Record<string, unknown> }) {
		if (this.busy || edge.data?.type !== 'blocks') return;
		const a = split(edge.source), b = split(edge.target);
		if (!confirm(`Remove the dependency: ${a.id} blocks ${b.id}?`)) return;
		this.run(`${a.id} no longer blocks ${b.id}`, () => removeBlocks(a.database, a.id, b.id));
	}
}
