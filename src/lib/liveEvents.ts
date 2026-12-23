// What a set's events mean for the page on screen (docver changes/live-updates.md,
// 4. What each page does with an event). Pure, so it's tested without a browser; the
// poller that fetches them is live.svelte.ts.

/** One row of GET /v1/sets/{set}/events (docver internal/service/events.go). */
export interface SetEvent {
	id: number;
	kind: 'commit' | 'beads' | 'comments' | 'drafts' | string;
	branch: string; // commit, drafts
	head: string; // commit: the new head; beads: the database head
	paths: string[]; // commit: the files it touched (a move lists both); comments, drafts: the file
	author: string;
	via: string; // web, mcp, git
	database: string; // beads
	at: string;
}

export interface EventList {
	cursor: number;
	events: SetEvent[];
	reset?: boolean;
}

/** A batch handed to the pages: the events since the last poll, or a reset (reload everything). */
export interface LiveBatch {
	events: SetEvent[];
	reset: boolean;
}

export interface EditorContext {
	branch: string;
	path: string;
	/** Heads of commits this tab made: their events are mine, already on screen. */
	mine: Set<string>;
	me: string;
}

export interface EditorMeaning {
	/** The newest commit by someone else on my branch touching the open document. */
	open: SetEvent | null;
	/** A commit on my branch (or main, where titles and stages come from): reload the tree and the library. */
	tree: boolean;
	/** Files someone else's commits on my branch touched: a new one among them is highlighted in the tree. */
	touched: Set<string>;
	beads: boolean;
	comments: boolean;
	/** Someone else commented on the open document. */
	commentsHere: boolean;
	drafts: boolean;
}

export function editorMeaning(events: SetEvent[], ctx: EditorContext): EditorMeaning {
	const m: EditorMeaning = { open: null, tree: false, touched: new Set(), beads: false, comments: false, commentsHere: false, drafts: false };
	for (const e of events) {
		switch (e.kind) {
			case 'commit': {
				if (e.branch === ctx.branch || e.branch === 'main') m.tree = true;
				if (e.branch !== ctx.branch || ctx.mine.has(e.head)) break;
				for (const p of e.paths) m.touched.add(p);
				if (e.paths.includes(ctx.path)) m.open = e; // oldest first: the last one wins
				break;
			}
			case 'beads':
				m.beads = true;
				break;
			case 'comments':
				m.comments = true;
				if (e.paths.includes(ctx.path) && e.author !== ctx.me) m.commentsHere = true;
				break;
			case 'drafts':
				if (!e.branch || e.branch === ctx.branch) m.drafts = true;
				break;
		}
	}
	return m;
}

/** The read view at a branch: whether a newer version of its document is in. */
export function readViewMeaning(events: SetEvent[], ref: string, path: string, commit: string): { newer: boolean; beads: boolean } {
	let newer = false;
	let beads = false;
	for (const e of events) {
		if (e.kind === 'commit' && e.branch === ref && e.head !== commit && e.paths.includes(path)) newer = true;
		if (e.kind === 'beads') beads = true;
	}
	return { newer, beads };
}

/** Where a document went, when a commit removed it: a move lists both paths, and the new
 * one is the file that now exists and didn't before. null: deleted (or can't tell). */
export function movedTo(e: SetEvent, path: string, before: string[], after: string[]): string | null {
	const had = new Set(before);
	const has = new Set(after);
	const fresh = e.paths.filter((p) => p !== path && has.has(p) && !had.has(p));
	if (fresh.length <= 1) return fresh[0] ?? null;
	// Several new files: the one with the same name, else the same extension.
	const name = path.slice(path.lastIndexOf('/') + 1);
	const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')) : '';
	return fresh.find((p) => p.endsWith('/' + name) || p === name) ?? fresh.find((p) => ext && p.endsWith(ext)) ?? fresh[0];
}

/** How a commit came in, for the note: "via MCP". */
export function viaLabel(via: string): string {
	return ({ mcp: 'MCP', web: 'web', git: 'git' } as Record<string, string>)[via] ?? (via || 'git');
}

/** The smallest single change turning a into b: the common start and end are kept, so
 * the cursor and the scroll position move only where the text did. */
export function minimalChange(a: string, b: string): { from: number; to: number; insert: string } | null {
	if (a === b) return null;
	let start = 0;
	const max = Math.min(a.length, b.length);
	while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++;
	let end = 0;
	while (end < max - start && a.charCodeAt(a.length - 1 - end) === b.charCodeAt(b.length - 1 - end)) end++;
	return { from: start, to: a.length - end, insert: b.slice(start, b.length - end) };
}

/** Cards that changed column since the board was last drawn (keys of cards on both). */
export function movedCards(before: Map<string, string>, after: Map<string, string>): string[] {
	const out: string[] = [];
	for (const [k, col] of after) {
		const was = before.get(k);
		if (was !== undefined && was !== col) out.push(k);
	}
	return out;
}

// Polling (3. Asking): every 12 s while visible; after errors back off to 60 s; say
// nothing until it has failed for two minutes.
export const POLL_MS = 12_000;
export const BACKOFF_MAX_MS = 60_000;
export const QUIET_MS = 120_000;

/** The wait before the next poll: the interval, doubled per failure up to 60 s. */
export function nextDelay(failures: number, base = POLL_MS): number {
	if (failures <= 0) return base;
	return Math.min(BACKOFF_MAX_MS, base * 2 ** failures);
}

/** Whether the failures have lasted long enough to show the offline status. */
export function isDown(failingSince: number, now: number): boolean {
	return failingSince > 0 && now - failingSince >= QUIET_MS;
}
