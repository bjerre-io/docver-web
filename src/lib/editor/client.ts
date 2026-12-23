// The editor's calls to docver, through the app's same-origin /api proxy.
import type { DocBeads, BeadDetail, BeadPrefix } from '../beads.js';
import type { BeadGraph } from '../beadGraph.js';
export class HttpError extends Error {
	constructor(
		public status: number,
		public problem: Record<string, any>
	) {
		super(String(problem.detail ?? problem.title ?? `HTTP ${status}`));
	}
}

async function call<T>(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ body: T; etag: string | null }> {
	const init: RequestInit = { method, headers: { ...headers }, credentials: 'same-origin' };
	if (body instanceof Blob) init.body = body;
	else if (body !== undefined) {
		init.body = JSON.stringify(body);
		(init.headers as Record<string, string>)['content-type'] = 'application/json';
	}
	if (method === 'POST') (init.headers as Record<string, string>)['idempotency-key'] ??= crypto.randomUUID();
	const r = await fetch('/api/v1' + url, init);
	const text = await r.text();
	let parsed: any = null;
	try {
		parsed = text ? JSON.parse(text) : null;
	} catch {
		parsed = { detail: text.slice(0, 200) };
	}
	if (!r.ok) throw new HttpError(r.status, parsed ?? {});
	return { body: parsed as T, etag: r.headers.get('etag') };
}

export interface Draft {
	branch: string;
	path: string;
	username: string;
	content?: string | null;
	deleted: boolean;
	base_commit: string;
	base_blob_sha?: string;
	version: number;
	updated_at: string;
	status?: 'clean' | 'conflict' | 'unchanged' | 'branch-gone';
}

export interface FileAt {
	path: string;
	ref: string;
	content: string;
	blob_sha: string;
	commit: string;
}

export function makeClient(set: string, branch: string) {
	const s = encodeURIComponent(set);
	const b = encodeURIComponent(branch);
	const fq = (path: string) => `/sets/${s}/drafts/file?branch=${b}&path=${encodeURIComponent(path)}`;
	return {
		async saveDraft(path: string, content: string | null, base_commit: string, base_blob_sha: string, version: number) {
			const h: Record<string, string> = version > 0 ? { 'if-match': `"${version}"` } : {};
			return (await call<Draft>('PUT', fq(path), { content, base_commit, base_blob_sha }, h)).body;
		},
		async getDraft(path: string): Promise<Draft | null> {
			try {
				return (await call<Draft>('GET', fq(path))).body;
			} catch (e) {
				if (e instanceof HttpError && e.status === 404) return null;
				throw e;
			}
		},
		async discard(path: string) {
			await call('DELETE', fq(path));
		},
		async drafts() {
			return (await call<{ head: string; mine: Draft[]; others: { username: string; paths: string[]; updated_at: string }[] }>('GET', `/sets/${s}/drafts?branch=${b}`)).body;
		},
		async commit(message: string, paths?: string[]) {
			return (await call<{ commit: string; committed: string[]; unchanged?: string[] }>('POST', `/sets/${s}/drafts/commit`, { branch, message, ...(paths ? { paths } : {}) })).body;
		},
		async fileAt(path: string, ref = branch): Promise<FileAt | null> {
			const enc = path.split('/').map(encodeURIComponent).join('/');
			try {
				return (await call<FileAt>('GET', `/sets/${s}/files/${enc}?ref=${encodeURIComponent(ref)}`)).body;
			} catch (e) {
				if (e instanceof HttpError && e.status === 404) return null;
				throw e;
			}
		},
		/** Commits on the branch, newest first; of one file when path is given. */
		async history(path = '', limit = 50) {
			const q = new URLSearchParams({ ref: branch, limit: String(limit) });
			if (path) q.set('path', path);
			return (await call<{ commits: Commit[] }>('GET', `/sets/${s}/history?${q}`)).body.commits;
		},
		/** The branch's files and its head. */
		async tree() {
			return (await call<{ commit: string; files: { path: string }[] }>('GET', `/sets/${s}/tree?ref=${b}`)).body;
		},
		async organizePlan() {
			return (await call<{ commit: string; moves: { from: string; to: string }[] }>('GET', `/sets/${s}/organize`)).body;
		},
		async organize(commit: string) {
			return (await call<{ commit: string }>('POST', `/sets/${s}/organize`, { commit })).body;
		},
		/** The set's documents on main, from the library index: titles and kinds. */
		async library() {
			return (await call<{ docs: DocMeta[] }>('GET', `/docs?set=${s}&limit=500`)).body.docs;
		},
		/** Comment threads on a document, open and resolved. */
		async threads(path: string) {
			return (await call<{ threads: Thread[] }>('GET', `/comments?set=${s}&path=${encodeURIComponent(path)}`)).body.threads;
		},
		async comment(t: { path: string; quote: string; prefix: string; suffix: string; commit: string; body: string }) {
			return (await call<Thread>('POST', `/sets/${s}/comments`, t)).body;
		},
		async reply(id: number, body: string) {
			return (await call<Thread>('POST', `/comments/${id}/replies`, { body })).body;
		},
		async resolve(id: number, resolved: boolean) {
			return (await call<Thread>('POST', `/comments/${id}/resolve`, { resolved })).body;
		},
		async shares(path: string) {
			return (await call<{ shares: ShareLink[] }>('GET', `/sets/${s}/shares?path=${encodeURIComponent(path)}`)).body.shares;
		},
		async share(path: string, days: number) {
			return (await call<ShareLink>('POST', `/sets/${s}/shares`, { path, days })).body;
		},
		async revokeShare(id: number) {
			await call('POST', `/shares/${id}/revoke`);
		},
		/** Each spec document with the QA documents that link to it. */
		async coverage() {
			return (await call<{ spec: { path: string; title: string; covered_by: { path: string; title: string; last_run?: string; last_result?: string }[] }[] }>('GET', `/sets/${s}/coverage`)).body.spec;
		},
		/** The beads pointing into a document, or (no path) the whole set with counts per document. */
		async beads(path?: string) {
			return (await call<DocBeads>('GET', `/sets/${s}/beads${path ? `?path=${encodeURIComponent(path)}` : ''}`)).body;
		},
		/** Every bead of the set: those pointing into it and those of its databases pointing nowhere. */
		async setBeads() {
			return (await call<DocBeads>('GET', `/sets/${s}/beads?linked=any`)).body;
		},
		/** A document's beads as a dependency graph, with what blocks them from outside it. */
		async beadGraph(path: string) {
			return (await call<BeadGraph>('GET', `/sets/${s}/beads/graph?path=${encodeURIComponent(path)}`)).body;
		},
		/** One bead in detail: its references, edges both ways, and bd show's text and comments. */
		async bead(database: string, id: string) {
			return (await call<BeadDetail>('GET', `/beads/${encodeURIComponent(database)}/${encodeURIComponent(id)}`)).body;
		},
		/** Each beads database's id prefix. */
		async beadPrefixes() {
			return (await call<{ prefixes: BeadPrefix[] }>('GET', `/beads/prefixes`)).body.prefixes;
		},
		async backlinks(path: string) {
			return (await call<{ backlinks: any[] }>('GET', `/sets/${s}/backlinks?path=${encodeURIComponent(path)}`)).body.backlinks;
		},
		async upload(file: Blob, alt: string) {
			return (await call<{ url: string; markdown: string }>('POST', `/assets?alt=${encodeURIComponent(alt)}`, file, { 'content-type': file.type || 'application/octet-stream' })).body;
		}
	};
}

export type Client = ReturnType<typeof makeClient>;

export interface Commit {
	commit: string;
	message: string;
	author: string;
	login?: string;
	at: string;
	url: string;
}

/** A document as the library index has it (main). */
export interface DocMeta {
	path: string;
	title: string;
	kind: string;
	status: string;
	stage?: string;
	last_run?: string;
	last_result?: string;
}

export interface Comment {
	id: number;
	author: string;
	guest?: boolean;
	via: string;
	body: string;
	created_at: string;
}
export interface Thread extends Comment {
	path: string;
	quote: string;
	prefix: string;
	suffix: string;
	resolved_at?: string;
	resolved_by?: string;
	replies: Comment[];
}
export interface ShareLink {
	id: number;
	path: string;
	created_by: string;
	created_at: string;
	expires_at: string;
	revoked_at?: string;
	token?: string;
	comments: number;
}
