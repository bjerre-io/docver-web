<script lang="ts">
	// The editor. Saving is automatic, in three layers (see the design, "Persistent edits"):
	// every change goes to the local buffer at once, to a draft on the server a second
	// after typing stops (at most every 5 s while typing), and into git when committed
	// (Mod-s, submitting a round, or docver's autosave after 10 idle minutes).
	import { onMount, onDestroy, untrack, tick } from 'svelte';
	import { goto, replaceState } from '$app/navigation';
	import { EditorView } from '@codemirror/view';
	import { EditorState, Compartment } from '@codemirror/state';
	import { unifiedMergeView } from '@codemirror/merge';
	import Doc from '../components/Doc.svelte';
	import Tree from './Tree.svelte';
	import Context from './Context.svelte';
	import BeadsTab from './BeadsTab.svelte';
	import Pending from './Pending.svelte';
	import History from './History.svelte';
	import type { Commit } from './client.js';
	import { render, resolveWiki } from '../render/index.js';
	import { templateFor } from '../library.js';
	import { page } from '$app/state';
	import { stages, results, stageOf, setFrontmatter, appendRun, runLine, stageLabel } from '../work.js';
	import type { DocMeta, Thread, ShareLink } from './client.js';
	import Comments from './Comments.svelte';
	import { commentMarks, plainQuote, locate } from './comments.js';
	import { ORDER_FILE, readOrder, writeOrder, drop, dirOf, nameOf, type Order } from '../order.js';
	import { extensions, remoteChange } from './setup.js';
	import { follow, liveStatus, type LiveBatch } from '../live.svelte.js';
	import { editorMeaning, movedTo, viaLabel, minimalChange, type SetEvent } from '../liveEvents.js';
	import { livePreview } from './livePreview.js';
	import { makeClient, HttpError, type Draft, type FileAt } from './client.js';
	import { readBuffer, writeBuffer, clearBuffer } from './buffer.js';
	import { parseFilter, writeFilter, wantsBeadsTab, tabCount, beadParam, databaseFor, beadIdRegex, beadIndex, viewParam, type Bead, type BeadPrefix, type DocBeads, type BeadCounts, type BeadFilter, docProgress } from '../beads.js';
	import { beadChips, beadLinks } from './beadChips.js';
	import BeadPop from '../components/BeadPop.svelte';
	import DocBoard from './DocBoard.svelte';
	import { ago, short, editURL, viewURL } from '../format.js';

	interface Props {
		set: any;
		branch: string;
		path: string;
		head: string;
		paths: string[];
		file: FileAt | null;
		draft: Draft | null;
		drafts: { mine: Draft[]; others: { username: string; paths: string[]; updated_at: string }[] };
		change: any;
	}
	let props: Props = $props();
	// The page remounts this component per file ({#key}), so the props are read once.
	const { set, branch, path } = untrack(() => props);
	const client = makeClient(set.slug, branch);

	// What the server has, and what the draft builds on.
	let base = untrack(() =>
		props.draft
			? { commit: props.draft.base_commit, blob: props.draft.base_blob_sha ?? '' }
			: { commit: props.head, blob: props.file?.blob_sha ?? '' }
	);
	let version = untrack(() => props.draft?.version ?? 0);
	let deleted = $state(untrack(() => props.draft?.deleted ?? false));
	let saved: string = untrack(() => (props.draft ? (props.draft.content ?? '') : (props.file?.content ?? '')));
	const isNew = untrack(() => !props.file && !props.draft);
	const template = templateFor(path);

	let text = $state(isNew ? template : saved);
	let status: 'saved' | 'unsaved' | 'saving' | 'offline' | 'stale' | 'conflict' | 'error' = $state(untrack(() => (props.draft ? 'saved' : 'saved')));
	let message = $state('');
	let queued = $state(0);
	let hasDraft = $state(untrack(() => !!props.draft));
	let others = $state(untrack(() => props.drafts.others));
	let myDrafts = $state(untrack(() => props.drafts.mine.map((d) => d.path)));
	let theirs: FileAt | null = $state(null);
	// The layout is remembered in this browser; the default is one pane. The editor always
	// opens formatted, as in SilverBullet (Markdown marks hidden except where the cursor is):
	// Markdown is a toggle for the current page only, never remembered.
	const pref = (k: string) => (typeof localStorage === 'undefined' ? null : localStorage.getItem('docver.' + k));
	const savePref = (k: string, v: string) => {
		try {
			localStorage.setItem('docver.' + k, v);
		} catch {}
	};
	const savedMode = pref('layout');
	let mode: 'split' | 'source' | 'preview' = $state(savedMode === 'split' || savedMode === 'preview' ? savedMode : 'source');
	let formatted = $state(true);
	const live = new Compartment();
	function setFormatted(on: boolean) {
		formatted = on;
		view?.dispatch({ effects: live.reconfigure(on ? livePreview() : []) });
	}
	function setMode(m: typeof mode) {
		mode = m;
		savePref('layout', m);
	}
	let committing = $state(false);
	let commitMsg = $state('');
	let committedNote = $state('');

	// The local buffer wins if it is newer than the server's draft (closed tab, offline).
	const buf = readBuffer(set.slug, branch, path);
	if (buf && buf.text !== text && (!props.draft || buf.at > Date.parse(props.draft.updated_at))) {
		text = buf.text;
		status = 'unsaved';
		message = 'Restored edits kept in this browser.';
	}

	let host: HTMLDivElement;
	let pane: HTMLDivElement | undefined = $state();
	let docEl: HTMLElement | undefined = $state();
	let view: EditorView;
	const merge = new Compartment();

	// Preview, outline and links, debounced.
	let html = $state('');
	let headings: { level: number; text: string; slug: string; line: number }[] = $state([]);
	let renderTimer: ReturnType<typeof setTimeout>;
	// The branch's files: from the page load (again after invalidateAll: organizing, moving),
	// and from live updates in between (a document added or moved by someone else).
	let treePaths: string[] = $derived(props.paths);
	const allPaths = () => Array.from(new Set([...treePaths, ...myDrafts, path]));
	function rerender() {
		const r = render(text, { paths: allPaths(), path, link: (p, h) => editURL(set.slug, branch, p) + (h ? '#' + h : '') });
		html = r.html;
		headings = r.headings.filter((h) => h.level <= 4);
	}
	// [[links]] in the text, outside fenced code.
	const wikiRe = /\[\[([^\]|#\n]+)(#[^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/g;
	const links = $derived.by(() => {
		const out = new Map<string, string>();
		const body = text.replace(/^(```|~~~)[\s\S]*?^\1/gm, '').replace(/`[^`\n]*`/g, '');
		for (const m of body.matchAll(wikiRe)) {
			const p = resolveWiki(m[1], allPaths());
			if (p && p !== path && !out.has(p)) out.set(p, m[3] || m[1]);
		}
		return [...out].map(([p, label]) => ({ path: p, label }));
	});
	// Titles and kinds from the library index (main), and what links here.
	let titles: Record<string, string> = $state({});
	let meta: Record<string, DocMeta> = $state({});
	let uncovered: { path: string; title: string }[] = $state([]);
	let backlinks: any[] | null = $state(null);
	// Beads pointing at this document (docver reads them from Dolt every 15 s), and
	// counts per document for the sidebar. null: docver has none or can't say.
	let docBeads: DocBeads | null = $state(null);
	let setBeads: Record<string, BeadCounts> = $state({});
	let hasBeads = $state(false); // the set has a beads database: the Board link shows
	// Every bead of the set and the known prefixes: bead ids in the text are linked when
	// they name one (docver changes/bead-boards.md, 3). Loaded once per page.
	let allBeads: Map<string, Bead> = $state(new Map());
	let prefixes: BeadPrefix[] = $state([]);
	let setBeadsP: Promise<DocBeads> | null = null;
	const loadSetBeads = () => (setBeadsP ??= client.setBeads());
	async function loadBeads() {
		try {
			const [d, all] = await Promise.all([client.beads(path), client.beads()]);
			docBeads = d.sources.length ? d : null;
			setBeads = all.docs ?? {};
			hasBeads = all.sources.length > 0;
		} catch {
			docBeads = null;
		}
		if (!docBeads) return;
		Promise.all([loadSetBeads(), client.beadPrefixes()]).then(([sb, ps]) => {
			allBeads = beadIndex([...(docBeads?.beads ?? []), ...sb.beads]);
			prefixes = ps;
		}, () => {});
	}
	const findBead = (id: string) => allBeads.get(id.toLowerCase());
	// After a bead changed through the gateway: docver has reread it, so load again.
	const canWriteBeads = $derived(!!(page.data.user as any)?.canWrite);
	async function beadsChanged() {
		setBeadsP = null;
		graphVersion++;
		await loadBeads();
	}
	let graphVersion = $state(0);
	// The sidebar order, from docver.yaml on this branch.
	let orderDoc: Record<string, any> = {};
	let order: Order = $state({});
	async function loadOrder() {
		const f = await client.fileAt(ORDER_FILE).catch(() => null);
		({ doc: orderDoc, order } = readOrder(f?.content));
	}
	async function loadLibrary() {
		loadOrder();
		try {
			const docs = await client.library();
			titles = Object.fromEntries(docs.map((d) => [d.path, d.title]));
			meta = Object.fromEntries(docs.map((d) => [d.path, d]));
			if (set.kind === 'project') client.coverage().then((c) => (uncovered = c.filter((x) => !x.covered_by.length)), () => {});
			loadBeads();
			if (branch === 'main') backlinks = await client.backlinks(path);
		} catch {
			/* the panel stays without them */
		}
	}
	function toLine(line: number) {
		if (!view) return;
		const l = view.state.doc.line(Math.min(line + 1, view.state.doc.lines));
		view.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: 'start', yMargin: 12 }) });
		view.focus();
	}
	/** A click on a [[link]] in the formatted editor (Mod-click in Markdown) opens it here. */
	function linkClick(e: MouseEvent, v: EditorView): boolean {
		const el = (e.target as Element).closest('.cm-lp-wiki, .cm-lp-link');
		if (!(el && formatted) && !(e.ctrlKey || e.metaKey)) return false;
		const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
		if (pos == null) return false;
		const line = v.state.doc.lineAt(pos);
		for (const m of line.text.matchAll(wikiRe)) {
			const from = line.from + (m.index ?? 0);
			if (pos < from || pos > from + m[0].length) continue;
			const p = resolveWiki(m[1], allPaths());
			const anchor = m[2] ? m[2].slice(1).trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-') : '';
			e.preventDefault();
			goto(editURL(set.slug, branch, p ?? m[1].trim() + '.md') + (anchor ? '#' + anchor : ''));
			return true;
		}
		const md = /\[[^\]]*\]\(([^)\s]+)[^)]*\)/g;
		for (const m of line.text.matchAll(md)) {
			const from = line.from + (m.index ?? 0);
			if (pos < from || pos > from + m[0].length || !/^https?:/.test(m[1])) continue;
			e.preventDefault();
			window.open(m[1], '_blank', 'noopener');
			return true;
		}
		return false;
	}
	$effect(() => {
		text;
		clearTimeout(renderTimer);
		renderTimer = setTimeout(rerender, 150);
	});

	// Saving.
	let saveTimer: ReturnType<typeof setTimeout>;
	let firstPending = 0;
	let saving = false;
	let again = false;
	let failed = 0; // saves in a row that didn't arrive

	function changed(t: string) {
		text = t;
		updated = null; // the note stays until dismissed or the next edit
		writeBuffer(set.slug, branch, path, { text: t, base_commit: base.commit, base_blob_sha: base.blob, version, at: Date.now() });
		queued++;
		if (status === 'saved' || status === 'saving') status = 'unsaved';
		schedule();
	}

	function schedule(delay = 1000) {
		clearTimeout(saveTimer);
		const now = Date.now();
		firstPending ||= now;
		saveTimer = setTimeout(save, Math.min(delay, Math.max(0, firstPending + 5000 - now)));
	}

	/** Tries a save that didn't arrive again: after 5 seconds, then longer each time, up to a
	 * minute. Not by schedule(), whose limit counts from the first unsaved edit and has long
	 * passed by then: it would try again at once, without end. */
	function retry() {
		clearTimeout(saveTimer);
		firstPending = 0;
		saveTimer = setTimeout(save, Math.min(60_000, 5000 * 2 ** failed++));
	}
	/** Back in this tab, perhaps from signing in in another one, or the network is back. */
	function back() {
		if (status !== 'offline' || document.hidden) return;
		clearTimeout(saveTimer);
		save();
	}

	async function save(): Promise<void> {
		if (status === 'stale' || status === 'conflict') return;
		if (saving) {
			again = true;
			return;
		}
		const t = text;
		const content = deleted ? null : t;
		if (hasDraft && content === saved && !deleted) {
			done(t);
			return;
		}
		if (!hasDraft && !deleted && t === saved && !isNew) {
			done(t);
			return;
		}
		saving = true;
		status = 'saving';
		try {
			const d = await client.saveDraft(path, content, base.commit, base.blob, version);
			version = d.version;
			saved = t;
			hasDraft = true;
			if (!myDrafts.includes(path)) myDrafts = [...myDrafts, path];
			done(t);
			checkStatus();
		} catch (e) {
			if (e instanceof HttpError && e.status === 412) {
				if (e.problem.conflict === 'draft-gone') await draftGone();
				else {
					status = 'stale';
					message = 'A newer version of this draft was saved in another tab or device.';
				}
			} else if (e instanceof HttpError && e.status !== 0 && e.status < 500 && e.status !== 401) {
				status = 'error';
				message = e.message;
			} else {
				status = 'offline';
				message = e instanceof HttpError && e.status === 401 ? 'Signed out: sign in again in another tab; edits are kept here.' : '';
				retry();
			}
		} finally {
			saving = false;
			if (again) {
				again = false;
				if (text !== saved) save();
			}
		}
	}

	function done(t: string) {
		firstPending = 0;
		failed = 0;
		if (text === t) {
			queued = 0;
			status = 'saved';
			message = '';
			clearBuffer(set.slug, branch, path);
		} else schedule();
	}

	/** The draft was committed elsewhere (autosave, a round, another tab): start over from the branch. */
	async function draftGone() {
		const f = await client.fileAt(path);
		base = { commit: f?.commit ?? base.commit, blob: f?.blob_sha ?? '' };
		version = 0;
		hasDraft = false;
		saved = f?.content ?? '';
		status = 'unsaved';
		if (text !== saved) schedule(0);
		else done(text);
	}

	/** Others editing this branch, and whether my draft of this file conflicts. */
	async function checkStatus() {
		try {
			const l = await client.drafts();
			others = l.others;
			myDrafts = l.mine.map((d) => d.path);
			const mine = l.mine.find((d) => d.path === path);
			if (mine?.status === 'conflict' && status !== 'conflict') await startMerge();
		} catch {
			/* next time */
		}
	}

	async function startMerge() {
		theirs = await client.fileAt(path);
		status = 'conflict';
		message = '';
		view.dispatch({ effects: merge.reconfigure(unifiedMergeView({ original: theirs?.content ?? '', mergeControls: true, highlightChanges: true })) });
	}

	async function finishMerge() {
		view.dispatch({ effects: merge.reconfigure([]) });
		base = { commit: theirs?.commit ?? props.head, blob: theirs?.blob_sha ?? '' };
		theirs = null;
		status = 'unsaved';
		saved = '\u0000'; // force a save on the new base
		await save();
	}

	async function reloadDraft() {
		const d = await client.getDraft(path);
		if (!d) return draftGone();
		version = d.version;
		base = { commit: d.base_commit, blob: d.base_blob_sha ?? '' };
		saved = d.content ?? '';
		deleted = d.deleted;
		setText(saved);
		status = 'saved';
		message = '';
		clearBuffer(set.slug, branch, path);
	}

	async function keepMine() {
		const d = await client.getDraft(path);
		version = d?.version ?? 0;
		hasDraft = !!d;
		status = 'unsaved';
		message = '';
		saved = '\u0000';
		await save();
	}

	function setText(t: string) {
		view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: t } });
		text = t;
	}

	async function flush() {
		clearTimeout(saveTimer);
		await save();
		while (saving) await new Promise((r) => setTimeout(r, 100));
	}

	async function commit() {
		await commitPaths(null, commitMsg.trim());
	}
	// Commits this tab makes: their events are already on screen (live updates). An event
	// arriving while a commit is on its way waits until its head is known.
	const myHeads = new Set<string>();
	let committingNow = 0;
	let deferred: SetEvent[] = [];
	async function commitNow(msg: string, paths?: string[]) {
		committingNow++;
		try {
			const r = await client.commit(msg, paths);
			myHeads.add(r.commit);
			return r;
		} finally {
			committingNow--;
			if (!committingNow && deferred.length) onLive({ events: deferred.splice(0), reset: false });
		}
	}
	/** Commits my drafts on this branch: all of them, or the paths picked. */
	// Where work stands: a change's stage, a QA run. Both edit this document's text
	// and commit it at once, so the stage and the run are in git with the document.
	const workHere = $derived(branch === 'main' && set.policy?.editing !== 'reviewed' && !deleted);
	const isChangeDoc = path.startsWith('changes/');
	const isQADoc = path.startsWith('qa/');
	const stage = $derived(isChangeDoc ? stageOf(text) : '');
	let doneNote = $state(false);
	let running = $state(false);
	let runResult = $state('pass');
	let runNote = $state('');
	const specLinks = $derived(links.filter((l) => l.path.startsWith('spec/')));
	async function setStage(to: string) {
		if (to === stage) return;
		setText(setFrontmatter(text, 'status', to));
		await commitPaths([path], `${titles[path] ?? path}: ${stageLabel(to).toLowerCase()}`);
		if (to === 'done') doneNote = true;
		loadLibrary();
	}
	async function recordRun() {
		const who = (page.data.user as any)?.username ?? 'someone';
		setText(appendRun(text, runLine(runResult, who, runNote)));
		running = false;
		await commitPaths([path], `QA run of ${titles[path] ?? path}: ${runResult}`);
		runNote = '';
		loadLibrary();
	}
	async function commitPaths(paths: string[] | null, msg: string) {
		if (status === 'conflict') {
			message = 'Merge first: the file changed on the branch.';
			return;
		}
		committing = false;
		await flush();
		if (status !== 'saved') return;
		const which = paths ?? myDrafts;
		try {
			const r = await commitNow(msg || `Edit ${which.join(', ') || path}`, paths ?? undefined);
			commitMsg = '';
			committedNote = `Committed ${short(r.commit)}: ${r.committed.join(', ') || 'nothing new'}`;
			setTimeout(() => (committedNote = ''), 6000);
			if (which.includes(path) || !paths) {
				stopDiff();
				await draftGone(); // my draft is in git now; continue from the branch
			}
			myDrafts = myDrafts.filter((p) => !which.includes(p));
			historyTick++;
			checkStatus();
		} catch (e) {
			if (e instanceof HttpError && e.problem.conflict === 'file-changed') {
				if ((e.problem.paths ?? []).includes(path)) await startMerge();
				else message = e.message;
			} else message = (e as Error).message;
		}
	}

	// The right panel, and comparing or restoring versions.
	let tab: 'doc' | 'beads' | 'links' | 'pending' | 'history' | 'comments' = $state(wantsBeadsTab(page.url.searchParams) || beadParam(page.url.searchParams) ? 'beads' : 'doc');
	// The Beads tab's filter lives in the URL (?beads=open,ready&btype=bug...), so a
	// filtered view is linkable; changing it replaces the history entry.
	// replaceState doesn't move page.url, so the filter is our state, read from the URL once.
	let beadFilter: BeadFilter = $state(parseFilter(page.url.searchParams));
	// The bead open in the Beads tab: ?bead=<id> in the URL, its database found by prefix.
	let openBead: { database: string; id: string } | null = $state(null);
	// Doc | Board in the middle column (docver changes/bead-boards.md, 5): `?view=board`,
	// kept from document to document. Full width folds the tree and the panel away.
	let docView: 'doc' | 'board' = $state(viewParam(page.url.searchParams));
	let fullWidth = $state(false);
	// Lists or Graph on the board: `?blayout=graph`. The graph (Svelte Flow) loads when first shown.
	let boardLayout: 'lists' | 'graph' = $state(page.url.searchParams.get('blayout') === 'graph' ? 'graph' : 'lists');
	const loadGraph = () => import('./graph/DocGraph.svelte');
	async function setView(v: 'doc' | 'board', at?: string) {
		docView = v;
		if (v === 'doc') fullWidth = false;
		writeURL();
		if (v !== 'doc' || at === undefined) return;
		await tick();
		requestAnimationFrame(() => {
			view?.requestMeasure();
			const h = headings.find((x) => x.slug === at);
			toLine(h ? h.line : 0);
		});
	}
	function writeURL() {
		const q = writeFilter(beadFilter, new URL(location.href).searchParams);
		if (docView === 'board') q.set('view', 'board');
		else q.delete('view');
		if (docView === 'board' && boardLayout === 'graph') q.set('blayout', 'graph');
		else q.delete('blayout');
		if (openBead) q.set('bead', openBead.id);
		else q.delete('bead');
		const qs = q.toString();
		replaceState(location.pathname + (qs ? '?' + qs.replaceAll('%2C', ',') : '') + location.hash, page.state); // commas read better
	}
	function setBeadFilter(f: BeadFilter) {
		beadFilter = f;
		writeURL();
	}
	function showBead(b: { database: string; id: string } | null) {
		openBead = b;
		if (b) openTab('beads');
		writeURL();
	}
	onMount(() => {
		const id = beadParam(page.url.searchParams);
		if (!id) return;
		client.beadPrefixes().then((ps) => {
			const database = databaseFor(id, ps);
			if (database) {
				openBead = { database, id };
				openTab('beads');
			}
		}, () => {});
	});
	const beadCount = $derived.by(() => {
		const d = docBeads as DocBeads | null;
		return d ? tabCount(d.beads) : null;
	});
	/** On narrow screens the documents list and the side panel are drawers (only CSS looks at this). */
	let drawer: 'tree' | 'side' | null = $state(null);
	function openTab(t: typeof tab) {
		tab = t;
		drawer = 'side';
	}

	// Comments: threads on this document, highlighted where their quote is.
	const marks = new Compartment();
	// Bead chips after headings and on task items; follow the outline and the beads.
	const chips = new Compartment();
	$effect(() => {
		const ext = [beadChips(headings, docBeads?.beads ?? []), beadLinks(beadIdRegex(prefixes.map((p) => p.prefix)), (id) => allBeads.get(id.toLowerCase()))];
		untrack(() => view?.dispatch({ effects: chips.reconfigure(ext) }));
	});
	let threads: Thread[] = $state([]);
	let shares: ShareLink[] = $state([]);
	let focusedThread: number | null = $state(null);
	const canShare = $derived(!!(page.data.user as any)?.canWrite && branch === 'main');
	const openCount = $derived(threads.filter((t) => !t.resolved_at).length);
	async function loadThreads() {
		try {
			threads = await client.threads(path);
		} catch {
			return;
		}
		view?.dispatch({ effects: marks.reconfigure(commentMarks(threads.filter((t) => !t.resolved_at), openThread)) });
	}
	async function loadShares() {
		if (canShare) shares = await client.shares(path).catch(() => []);
	}
	function openThread(id: number) {
		tab = 'comments';
		focusedThread = id;
	}
	function selectionQuote() {
		const sel = view?.state.selection.main;
		if (!sel || sel.empty) return null;
		const doc = view.state.doc.toString();
		const raw = doc.slice(sel.from, sel.to);
		const plain = plainQuote(raw);
		if (!plain) return null;
		return { quote: plain === raw.trim() ? raw.trim() : plain, prefix: doc.slice(Math.max(0, sel.from - 32), sel.from), suffix: doc.slice(sel.to, sel.to + 32) };
	}
	function focusThread(t: Thread) {
		focusedThread = t.id;
		const r = locate(view.state.doc.toString(), t);
		if (r) {
			view.dispatch({ selection: { anchor: r[0], head: r[1] }, effects: EditorView.scrollIntoView(r[0], { y: 'center' }) });
			view.focus();
		}
	}
	let historyTick = $state(0);
	let diffing: string | null = $state(null); // what the editor's text is compared with
	let viewing: (Commit & { content: string; html: string; latest: boolean }) | null = $state(null);
	const boardOn = $derived(docView === 'board' && !viewing); // a version shown wins
	function diffWith(label: string, original: string) {
		if (status === 'conflict') return;
		view.dispatch({ effects: merge.reconfigure(unifiedMergeView({ original, mergeControls: true, highlightChanges: true })) });
		diffing = label;
	}
	function stopDiff() {
		if (!diffing || status === 'conflict') return;
		view.dispatch({ effects: merge.reconfigure([]) });
		diffing = null;
	}
	/** My uncommitted edits against the committed file, in the editor. */
	async function showChanges() {
		if (diffing) return stopDiff();
		const f = await client.fileAt(path);
		diffWith('the committed version', f?.content ?? '');
	}
	async function openVersion(c: Commit, latest: boolean) {
		const f = await client.fileAt(path, c.commit);
		if (!f) {
			message = `${path} isn't in ${short(c.commit)}.`;
			return;
		}
		viewing = { ...c, latest, content: f.content, html: render(f.content, { paths: allPaths(), path, link: (p, h) => editURL(set.slug, branch, p) + (h ? '#' + h : '') }).html };
	}
	function compareVersion() {
		if (!viewing) return;
		diffWith(`${short(viewing.commit)} (${ago(viewing.at)})`, viewing.content);
		viewing = null;
	}
	function restoreVersion() {
		if (!viewing) return;
		const v = viewing;
		viewing = null;
		stopDiff();
		setText(v.content); // a normal edit: saved as a draft, committed like any other
		message = `Restored the version of ${ago(v.at)} (${short(v.commit)}). Commit to keep it.`;
	}
	async function discardFile(p: string) {
		if (p === path) return discard();
		if (!confirm(`Discard your uncommitted edits to ${p}?`)) return;
		await client.discard(p);
		clearBuffer(set.slug, branch, p);
		myDrafts = myDrafts.filter((x) => x !== p);
		checkStatus();
	}

	async function discard() {
		if (!confirm(`Discard your unsaved changes to ${path}? The branch's version stays.`)) return;
		clearTimeout(saveTimer);
		try {
			if (hasDraft) await client.discard(path);
		} catch (e) {
			if (!(e instanceof HttpError && e.status === 404)) throw e;
		}
		clearBuffer(set.slug, branch, path);
		stopDiff();
		const f = await client.fileAt(path);
		if (!f) return goto(`/s/${set.slug}`);
		base = { commit: f.commit, blob: f.blob_sha };
		version = 0;
		hasDraft = false;
		deleted = false;
		saved = f.content;
		setText(f.content);
		status = 'saved';
		queued = 0;
		myDrafts = myDrafts.filter((p) => p !== path);
	}

	function cleanPath(p: string | null): string | null {
		if (!p) return null;
		let clean = p.trim().replace(/^\/+/, '');
		if (clean && !/\.[a-z0-9]+$/i.test(clean)) clean += '.md';
		if (!clean || clean.split('/').some((s) => s === '..' || s === '.' || s === '') || clean.startsWith('.git/')) {
			alert('Not a valid path');
			return null;
		}
		return clean;
	}
	function newFile(folder = '') {
		const p = cleanPath(prompt('New document (a name, or folder/name):', folder));
		if (p) goto(editURL(set.slug, branch, p));
	}
	/** Moving an older set's documents into the spaces: the plan, then one commit. */
	async function organize() {
		await flush();
		const plan = await client.organizePlan();
		if (!plan.moves.length) return alert('Nothing to move: every document is in a space (or its place there is taken).');
		const list = plan.moves.map((m) => `${m.from}  →  ${m.to}`).join('\n');
		if (!confirm(`Move these documents into the spaces, as one commit?\n\n${list}\n\nLinks keep working.`)) return;
		try {
			committingNow++;
			try {
				myHeads.add((await client.organize(plan.commit)).commit);
			} finally {
				committingNow--;
			}
			const moved = plan.moves.find((m) => m.from === path);
			goto(moved ? editURL(set.slug, branch, moved.to) : location.href, { invalidateAll: true });
		} catch (e) {
			message = `Organizing: ${(e as Error).message}`;
		}
	}
	/** Commits files as one commit: content, or null to delete. Others' drafts stay. */
	async function commitFiles(ops: { path: string; content: string | null }[], msg: string) {
		const d = await client.drafts();
		const paths: string[] = [];
		for (const op of ops) {
			// A draft just committed is removed by the server a moment later: if it went
			// between reading it and saving, save again as a new draft.
			for (let attempt = 0; ; attempt++) {
				const draft = await client.getDraft(op.path);
				const f = await client.fileAt(op.path);
				if (op.content === null && !f) {
					if (draft) await client.discard(op.path).catch(() => {});
					break;
				}
				try {
					const head = attempt ? (await client.drafts()).head : d.head;
					await client.saveDraft(op.path, op.content, draft?.base_commit ?? head, draft?.base_blob_sha ?? f?.blob_sha ?? '', draft?.version ?? 0);
					paths.push(op.path);
					break;
				} catch (e) {
					if (attempt || !(e instanceof HttpError && e.status === 412 && e.problem.conflict === 'draft-gone')) throw e;
				}
			}
		}
		if (paths.length) await commitNow(msg, paths);
	}
	/** Moves a document (with the new sidebar order, if given) in one commit. */
	async function moveTo(from: string, to: string, orderYAML?: string) {
		if (from === path) await flush();
		const draft = await client.getDraft(from);
		const f = await client.fileAt(from);
		const content = from === path ? text : (draft?.content ?? f?.content ?? '');
		await commitFiles(
			[{ path: to, content }, { path: from, content: null }, ...(orderYAML ? [{ path: ORDER_FILE, content: orderYAML }] : [])],
			`Move ${from} to ${to}`
		);
		clearBuffer(set.slug, branch, from);
		await goto(from === path ? editURL(set.slug, branch, to) : location.href, { invalidateAll: true });
		if (from !== path) loadLibrary(); // same document open: refresh titles and order
	}
	/** Rename or move by name (the ⋯ menu). */
	async function moveFile(from: string) {
		const to = cleanPath(prompt(`Rename or move ${from} to:`, from));
		if (!to || to === from) return;
		if (allPaths().includes(to)) return alert(`${to} exists already.`);
		const old = order[dirOf(from)];
		const next = old?.includes(nameOf(from)) ? { ...order, [dirOf(from)]: old.filter((n) => n !== nameOf(from)) } : null;
		try {
			await moveTo(from, to, next ? writeOrder(orderDoc, next) : undefined);
			if (next) order = next;
		} catch (e) {
			message = `Moving ${from}: ${(e as Error).message}`;
		}
	}
	/** A document dragged in the sidebar: reorder within its folder, or move it. */
	async function dropDoc(from: string, dir: string, before: string | null, shown: string[]) {
		const r = drop(order, from, dir, before, shown);
		if (r.to !== from && allPaths().includes(r.to)) return alert(`${r.to} exists already.`);
		const yaml = writeOrder(orderDoc, r.order);
		const prev = order;
		order = r.order; // shown at once; put back if the commit fails
		try {
			if (r.to === from) await commitFiles([{ path: ORDER_FILE, content: yaml }], `Reorder ${dir === '/' ? 'the top level' : dir}`);
			else await moveTo(from, r.to, yaml);
		} catch (e) {
			order = prev;
			message = `Moving ${from}: ${(e as Error).message}`;
		}
	}
	async function deleteFile(p: string) {
		if (!confirm(`Delete ${p}? It stays in the history.`)) return;
		try {
			if (p === path) clearTimeout(saveTimer);
			const d = await client.drafts();
			const draft = await client.getDraft(p);
			const f = await client.fileAt(p);
			if (f) {
				await client.saveDraft(p, null, draft?.base_commit ?? d.head, draft?.base_blob_sha ?? f.blob_sha, draft?.version ?? 0);
				await commitNow(`Delete ${p}`, [p]);
			} else if (draft) await client.discard(p);
			clearBuffer(set.slug, branch, p);
			goto(p === path ? editURL(set.slug, branch) : location.href, { invalidateAll: true });
		} catch (e) {
			message = `Deleting ${p}: ${(e as Error).message}`;
		}
	}

	async function pasteImages(files: File[], v: EditorView) {
		for (const f of files) {
			const alt = f.name.replace(/\.[^.]+$/, '') || 'image';
			const placeholder = `![Uploading ${alt}…]()`;
			const at = v.state.selection.main;
			v.dispatch({ changes: { from: at.from, to: at.to, insert: placeholder }, selection: { anchor: at.from + placeholder.length } });
			let replacement = '';
			try {
				replacement = (await client.upload(f, alt)).markdown;
			} catch (e) {
				message = `Image ${f.name}: ${(e as Error).message}`;
			}
			const doc = v.state.doc.toString();
			const i = doc.indexOf(placeholder);
			if (i >= 0) v.dispatch({ changes: { from: i, to: i + placeholder.length, insert: replacement } });
		}
	}

	// Scroll sync, both ways, through data-line.
	let lock = 0;
	function editorScrolled(line: number) {
		if (Date.now() < lock || !pane || !docEl || mode !== 'split') return;
		const blocks = Array.from(docEl.querySelectorAll<HTMLElement>('[data-line]'));
		let target: HTMLElement | null = null;
		for (const b of blocks) {
			if (Number(b.dataset.line) <= line) target = b;
			else break;
		}
		lock = Date.now() + 150;
		pane.scrollTop = target ? target.offsetTop - docEl.offsetTop : 0;
	}
	function previewScrolled() {
		if (Date.now() < lock || !pane || !docEl || !view || mode !== 'split') return;
		const blocks = Array.from(docEl.querySelectorAll<HTMLElement>('[data-line]'));
		const top = pane.scrollTop + docEl.offsetTop;
		const b = blocks.find((x) => x.offsetTop + x.offsetHeight > top);
		if (!b) return;
		const line = Math.min(Number(b.dataset.line) + 1, view.state.doc.lines);
		lock = Date.now() + 150;
		view.scrollDOM.scrollTop = view.lineBlockAt(view.state.doc.line(line).from).top;
	}
	function previewClick(e: MouseEvent) {
		if ((e.target as Element).closest('a')) return;
		const b = (e.target as Element).closest<HTMLElement>('[data-line]');
		if (!b || !view) return;
		const line = view.state.doc.line(Math.min(Number(b.dataset.line) + 1, view.state.doc.lines));
		view.dispatch({ selection: { anchor: line.from }, scrollIntoView: true });
		view.focus();
	}

	function beforeUnload(e: BeforeUnloadEvent) {
		if (saveNow()) e.preventDefault();
	}
	/** Sends unsaved text now, without waiting (leaving the page or the document). */
	function saveNow(): boolean {
		if (text === saved || status === 'saved' || status === 'stale' || status === 'conflict') return false;
		// Best effort: the local buffer has the text anyway.
		const h: Record<string, string> = { 'content-type': 'application/json' };
		if (version > 0) h['if-match'] = `"${version}"`;
		fetch(`/api/v1/sets/${encodeURIComponent(set.slug)}/drafts/file?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}`, {
			method: 'PUT',
			keepalive: true,
			headers: h,
			body: JSON.stringify({ content: deleted ? null : text, base_commit: base.commit, base_blob_sha: base.blob })
		});
		return true;
	}

	// Mod-s commits wherever the focus is on this page (CodeMirror's keymap only sees it
	// while the editor has focus), and never opens the browser's "save page".
	function keydown(e: KeyboardEvent) {
		if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
			e.preventDefault();
			if (!view?.hasFocus) committing = true;
		}
	}

	// Live updates (docver changes/live-updates.md, 4. What each page does with an event).
	const me = (page.data.user as any)?.username ?? '';
	const liveState = liveStatus(set.slug);
	/** The open document changed on the branch with no edits here: who, how, and the compare link. */
	let updated: { author: string; via: string; at: string; from: string; to: string } | null = $state(null);
	/** The open document was deleted or moved on the branch. */
	let gone: { to: string | null; author: string } | null = $state(null);
	let fresh: string[] = $state([]); // documents just added by someone else, highlighted in the tree
	let freshTimer: ReturnType<typeof setTimeout>;
	let newThreads = $state(0); // threads opened by others on this document, until the Comments tab is seen
	let beadTick = $state(0); // the graph, the Beads tab and the bead view reload in place
	const localEdits = () => hasDraft || text !== saved || status !== 'saved';

	function onLive(b: LiveBatch) {
		if (committingNow) {
			deferred.push(...b.events);
			if (!b.reset) return;
		}
		if (b.reset) {
			// Too far behind to apply events: load what the page shows again.
			reloadTree([]);
			loadLibrary();
			loadThreads();
			checkStatus();
			liveBeads();
			openChanged(null);
			return;
		}
		const m = editorMeaning(b.events, { branch, path, mine: myHeads, me });
		if (m.open) openChanged(m.open);
		if (m.tree) reloadTree([...m.touched]).then(() => loadLibrary());
		if (m.beads) liveBeads();
		if (m.comments) liveComments(m.commentsHere);
		if (m.drafts) checkStatus();
	}
	async function reloadTree(touched: string[]) {
		const t = await client.tree().catch(() => null);
		if (!t) return;
		const before = treePaths;
		treePaths = t.files.map((f) => f.path);
		const added = treePaths.filter((p) => !before.includes(p) && touched.includes(p));
		if (added.length) {
			fresh = added;
			clearTimeout(freshTimer);
			freshTimer = setTimeout(() => (fresh = []), 4000);
		}
	}
	function liveBeads() {
		setBeadsP = null;
		beadTick++;
		loadBeads();
	}
	async function liveComments(here: boolean) {
		const had = new Set(threads.map((t) => t.id));
		await loadThreads();
		if (here && tab !== 'comments') newThreads += threads.filter((t) => !had.has(t.id) && t.author !== me).length;
	}
	$effect(() => {
		if (tab === 'comments') newThreads = 0;
	});
	/** The open document changed on the branch (e), or may have (null, after a reset). */
	async function openChanged(e: SetEvent | null) {
		if (deleted) return;
		const before = treePaths;
		const f = await client.fileAt(path).catch(() => undefined);
		if (f === undefined) return; // offline: the next event tries again
		if (!f) {
			if (isNew && !e) return;
			if (!e) return;
			const t = await client.tree().catch(() => null);
			gone = { to: t ? movedTo(e, path, before, t.files.map((x) => x.path)) : null, author: e.author };
			return;
		}
		gone = null;
		if (f.blob_sha === base.blob) return; // what I have (a replayed event, or my own commit)
		if (status === 'conflict') {
			// Merging already: merge against the newest text.
			await startMerge();
			return;
		}
		if (localEdits()) {
			// My edits meet theirs now, not at the next save.
			stopDiff();
			await startMerge();
			return;
		}
		const from = base.commit;
		base = { commit: f.commit, blob: f.blob_sha };
		saved = f.content;
		applyRemote(f.content);
		updated = { author: e?.author ?? '', via: e?.via ?? '', at: e?.at ?? new Date().toISOString(), from, to: e?.head || f.commit };
	}
	/** Replaces the text in place with the smallest change, so the cursor and the scroll stay. */
	function applyRemote(t: string) {
		stopDiff();
		const c = minimalChange(view.state.doc.toString(), t);
		if (c) view.dispatch({ changes: c, annotations: remoteChange.of(true) });
		text = t;
		clearBuffer(set.slug, branch, path);
	}
	/** The document is gone from the branch: keep my text as a new document at this path. */
	async function keepAsNew() {
		const t = await client.tree().catch(() => null);
		gone = null;
		base = { commit: t?.commit ?? base.commit, blob: '' };
		saved = '\u0000'; // a save on the new base
		status = 'unsaved';
		schedule(0);
	}

	onMount(() => {
		view = new EditorView({
			parent: host,
			state: EditorState.create({
				doc: text,
				extensions: [
					extensions({
						paths: allPaths,
						path,
						kind: set.kind,
						onChange: changed,
						onCommit: () => (committing = true),
						onTogglePreview: () => setMode(mode === 'split' ? 'source' : 'split'),
						onScroll: editorScrolled,
						onPasteImages: pasteImages
					}),
					merge.of([]),
					marks.of([]),
					chips.of([]),
					live.of(formatted ? livePreview() : []),
					EditorView.domEventHandlers({ mousedown: linkClick })
				]
			})
		});
		rerender();
		loadLibrary();
		loadThreads();
		loadShares();
		// A #heading in the URL (from a [[doc#heading]] link) scrolls there.
		const want = decodeURIComponent(location.hash.slice(1));
		if (want) {
			const r = render(text, { path });
			const h = r.headings.find((x) => x.slug === want);
			if (h) setTimeout(() => toLine(h.line), 50);
		}
		if (status === 'unsaved') schedule(0);
		if (untrack(() => props.draft?.status) === 'conflict') startMerge();
		// The poller replaces the 30 s drafts check: a drafts event runs it.
		const unfollow = follow(set.slug, onLive);
		return () => {
			unfollow();
			view.destroy();
		};
	});
	onDestroy(() => {
		// Opening another document: what isn't saved yet goes now.
		saveNow();
		clearTimeout(freshTimer);
		clearTimeout(saveTimer);
		clearTimeout(renderTimer);
	});

	// Two minutes without an answer from the change signal: the offline status shows.
	const shownStatus = $derived(status === 'saved' && liveState.down ? 'offline' : status);
	const statusText = $derived(
		status === 'saved' && liveState.down ? 'Offline: changes elsewhere show when the connection is back' : {
			saved: hasDraft ? 'Saved · not committed' : 'Saved',
			unsaved: 'Unsaved…',
			saving: 'Saving…',
			offline: `Offline, ${queued} edit${queued === 1 ? '' : 's'} kept in this browser`,
			stale: 'Newer version elsewhere',
			conflict: 'Conflict: merge needed',
			error: 'Not saved'
		}[status]
	);
	const othersHere = $derived(others.filter((o) => o.paths.includes(path)));
</script>

<svelte:window onbeforeunload={beforeUnload} onkeydown={keydown} ononline={back} />
<svelte:document onvisibilitychange={back} />

<div class="shell">
	<div class="bar">
		<button class="tree-btn" aria-label="Documents" aria-expanded={drawer === 'tree'} onclick={() => (drawer = drawer === 'tree' ? null : 'tree')}>☰</button>
		<a class="set" href="/s/{set.slug}">{set.title}</a>
		{#if hasBeads}<a class="board-link small" href="/s/{set.slug}/board" title="Every bead of the set: lists, graph, epics and gaps">Board</a>{/if}
		<span class="muted">/</span>
		<b class="title">{titles[path] ?? path}</b>
		{#if titles[path]}<span class="muted small mono path">{path}</span>{/if}
		{#if branch !== 'main'}<span class="badge pqa" title="Edits here go to this branch, not to the live documents">branch {branch}</span>{/if}
		{#if deleted}<span class="badge changes_requested">deleted</span>{/if}
		<span class="small status {shownStatus}" title={base.blob ? 'Builds on ' + short(base.blob) : 'New file'}>{statusText}</span>
		{#if isChangeDoc && docBeads}
			{@const p = docProgress(docBeads.beads)}
			{#if p.total}<a class="small beads-progress" href="/s/{set.slug}/board?pdoc={encodeURIComponent(path)}" title="This change's beads on the project board">{p.closed}/{p.total} beads</a>{/if}
		{/if}
		{#if isChangeDoc && workHere}
			<select class="stage {stage}" value={stage} onchange={(e) => setStage((e.currentTarget as HTMLSelectElement).value)} title="Where this change stands (its status), committed when changed">
				{#each stages as s (s.id)}<option value={s.id}>{s.label}</option>{/each}
			</select>
		{/if}
		{#if isQADoc && workHere}
			<button onclick={() => (running = !running)} class:on={running} title="Record a run of this procedure under Runs">Record run…</button>
			{#if meta[path]?.last_result}<span class="small run {meta[path].last_result}">last run {meta[path].last_result}, {meta[path].last_run?.slice(0, 10)}</span>{/if}
		{/if}
		{#if docBeads}
			<div class="seg view-seg" title="The document, or its beads as a board">
				<button class:on={docView === 'doc'} aria-pressed={docView === 'doc'} onclick={() => setView('doc')}>Doc</button>
				<button class:on={docView === 'board'} aria-pressed={docView === 'board'} onclick={() => setView('board')}>Board</button>
			</div>
			{#if boardOn}<button class="full-btn" class:on={fullWidth} aria-pressed={fullWidth} onclick={() => (fullWidth = !fullWidth)} title="Fold the documents list and the panel away">Full width</button>{/if}
		{/if}
		<span class="spacer"></span>
		{#if committedNote}<span class="ok small">{committedNote}</span>{/if}
		<div class="seg" title="How the editor shows the text">
			<button class:on={formatted} onclick={() => setFormatted(true)}>Formatted</button>
			<button class:on={!formatted} onclick={() => setFormatted(false)}>Markdown</button>
		</div>
		<button class="split-btn" class:on={mode === 'split'} onclick={() => setMode(mode === 'split' ? 'source' : 'split')} title="Mod-Shift-p: the rendered page beside the editor">Side by side</button>
		<button class="pill" class:dirty={myDrafts.length > 0} onclick={() => openTab('pending')} title="What isn't committed yet">
			{branch === 'main' ? 'Live' : branch} · {myDrafts.length ? `${myDrafts.length} uncommitted` : 'all committed'}</button>
		<button class:primary={myDrafts.length > 0} disabled={!myDrafts.length && !hasDraft} onclick={() => (committing = true)}
			title="Mod-s. Uncommitted edits commit themselves after 10 quiet minutes.">Commit…</button>
		<button class="history-btn" onclick={() => openTab('history')} class:on={tab === 'history'}>History</button>
		<details class="versions">
			<summary class="button">More</summary>
			<div class="menu small">
				<a href="/s/{set.slug}/history{branch !== 'main' ? '?ref=' + encodeURIComponent(branch) : ''}">Full history of the set (page)</a>
				<a href={viewURL(set.slug, path, branch)}>Read-only view (any branch or tag)</a>
				{#if props.change}<a href="/s/{set.slug}/changes/{props.change.number}">Review #{props.change.number}</a>{/if}
				{#if branch !== 'main' && set.policy?.editing !== 'reviewed'}<a href={editURL(set.slug, 'main', path)}>The live documents (main)</a>{/if}
				<a href="/s/{set.slug}/activity">Activity: branches, reviews, stages</a>
				{#if hasDraft}<button onclick={discard}>Discard my uncommitted edits</button>{/if}
			</div>
		</details>
		<button class="panel-btn" aria-expanded={drawer === 'side'} onclick={() => (drawer = drawer === 'side' ? null : 'side')}
			title="Outline, uncommitted edits, history and comments">Panel{openCount ? ` · ${openCount}` : ''}{#if newThreads}<span class="new-count" title="New comment threads">{newThreads} new</span>{/if}</button>
	</div>

	{#if running}
		<form class="bar notice" onsubmit={(e) => (e.preventDefault(), recordRun())}>
			<span class="small">Run of this procedure:</span>
			<div class="seg">
				{#each results as r (r)}<button type="button" class:on={runResult === r} onclick={() => (runResult = r)}>{r}</button>{/each}
			</div>
			<!-- svelte-ignore a11y_autofocus -->
			<input bind:value={runNote} placeholder="Note: build tested, what failed (optional)" style="flex:1" autofocus />
			<button class="primary">Record</button>
			<button type="button" onclick={() => (running = false)}>Cancel</button>
		</form>
	{/if}
	{#if doneNote}
		<div class="bar notice small done">
			<span>Done. Bring the spec up to date with what this change did{specLinks.length ? ':' : ' (it links to no spec documents; see its Spec updates).'}</span>
			{#each specLinks as l (l.path)}<a href={editURL(set.slug, branch, l.path)}>{titles[l.path] ?? l.label}</a>{/each}
			<span class="spacer"></span>
			<button onclick={() => (doneNote = false)}>Later</button>
		</div>
	{/if}
	{#if committing}
		<form class="bar notice" onsubmit={(e) => (e.preventDefault(), commit())}>
			<span class="small">Commit {myDrafts.length ? myDrafts.join(', ') : path}{branch !== 'main' ? ' to ' + branch : ''}:</span>
			<!-- svelte-ignore a11y_autofocus -->
			<input bind:value={commitMsg} placeholder="What changed (optional)" style="flex:1" autofocus />
			<button class="primary">Commit</button>
			<button type="button" onclick={() => (committing = false)}>Cancel</button>
		</form>
	{/if}
	{#if status === 'stale'}
		<div class="bar notice warn small">{message} <button onclick={reloadDraft}>Load it</button> <button onclick={keepMine}>Keep mine</button></div>
	{:else if status === 'conflict'}
		<div class="bar notice warn small">
			This file changed since your edits started. The editor shows your text against the current one
			(red: only in the current file, green: only yours); keep or undo each change, then
			<button class="primary" onclick={finishMerge}>Done merging</button>
		</div>
	{:else if message}
		<div class="bar notice small {status === 'error' ? 'bad' : ''}">{message}</div>
	{/if}
	{#if gone}
		<div class="bar notice warn small live-gone" role="status">
			<span>{gone.author || 'Someone'} {gone.to ? `moved this document to ${gone.to}` : `deleted this document${branch !== 'main' ? ' on ' + branch : ''}`}.</span>
			{#if gone.to}<a class="button" href={editURL(set.slug, branch, gone.to)}>Open {gone.to}</a>{/if}
			<button onclick={keepAsNew}>Keep my text as a new document</button>
		</div>
	{:else if updated}
		<div class="bar notice small live-updated" role="status">
			<span>Updated by <b>{updated.author || 'someone'}</b> via {viaLabel(updated.via)} · {ago(updated.at)} ·
				<a href="/s/{set.slug}/compare?base={encodeURIComponent(updated.from)}&head={encodeURIComponent(updated.to)}">What changed</a></span>
			<span class="spacer"></span>
			<button class="dismiss" aria-label="Dismiss" onclick={() => (updated = null)}>×</button>
		</div>
	{/if}
	{#if diffing}
		<div class="bar notice small">Showing what changed since {diffing}. Accept keeps an edit, Reject undoes it.
			<button onclick={stopDiff}>Done</button></div>
	{/if}
	{#if othersHere.length}
		<div class="bar notice small">{othersHere.map((o) => o.username).join(', ')} {othersHere.length === 1 ? 'is' : 'are'} editing this document too (saved {ago(othersHere[0].updated_at)}).</div>
	{/if}

	<div class="body" class:split={mode === 'split' && !boardOn} class:full={boardOn && fullWidth}>
		<div class="tree-wrap" class:open={drawer === 'tree'}>
		<Tree set={set.slug} {branch} paths={allPaths().filter((p) => p !== ORDER_FILE)} current={path} mine={myDrafts.filter((p) => p !== ORDER_FILE)} {others} {titles} {meta} {uncovered} beads={setBeads} {order} {fresh} onDrop={dropDoc} query={docView === 'board' ? 'view=board' : ''}
			canOrganize={branch === 'main' && set.policy?.editing !== 'reviewed' && set.kind === 'project'}
			onNew={newFile} onMove={moveFile} onDelete={deleteFile} onOrganize={organize} />
		</div>
		<div class="editor" class:formatted class:hidden={!!viewing || boardOn} bind:this={host}></div>
		{#if boardOn}
			<div class="board-wrap">
				<div class="board-bar small">
					<div class="seg" title="The board as lists or as a dependency graph">
						<button class:on={boardLayout === 'lists'} aria-pressed={boardLayout === 'lists'} onclick={() => ((boardLayout = 'lists'), writeURL())}>Lists</button>
						<button class:on={boardLayout === 'graph'} aria-pressed={boardLayout === 'graph'} onclick={() => ((boardLayout = 'graph'), writeURL())}>Graph</button>
					</div>
				</div>
				{#if boardLayout === 'graph'}
					{#await loadGraph()}
						<p class="muted small" style="padding:1rem">Loading the graph…</p>
					{:then m}
						{#key graphVersion}<m.default load={() => client.beadGraph(path)} refresh={beadTick} filter={beadFilter} open={openBead?.id ?? null} canWrite={canWriteBeads}
							onOpen={(b) => { fullWidth = false; showBead({ database: b.database, id: b.id }); }} onChanged={loadBeads} />{/key}
					{/await}
				{:else}
					<DocBoard beads={docBeads?.beads ?? []} filter={beadFilter} {headings} open={openBead?.id ?? null} canWrite={canWriteBeads} onChanged={beadsChanged}
						onOpen={(b) => { fullWidth = false; showBead({ database: b.database, id: b.id }); }}
						onSection={(slug) => setView('doc', slug)} onClearFilter={() => setBeadFilter(parseFilter(new URLSearchParams()))} />
				{/if}
			</div>
		{/if}
		<BeadPop root={host} find={findBead} section={(slug) => (docBeads?.beads ?? []).filter((b) => b.section === slug)}
			loadDetail={(db, id) => client.bead(db, id)} onOpen={(b) => showBead({ database: b.database, id: b.id })} />
		{#if viewing}
			<div class="version">
				<div class="vbar small">
					<b>{viewing.latest ? 'The last committed version' : 'An earlier version'}</b>
					<span class="muted">{viewing.message.split('\n')[0]} · {viewing.login || viewing.author}, {ago(viewing.at)} · {short(viewing.commit)}</span>
					<span class="spacer"></span>
					<button onclick={compareVersion}>Compare with current</button>
					{#if !viewing.latest || hasDraft}<button onclick={restoreVersion}>Restore this version</button>{/if}
					<button class="primary" onclick={() => (viewing = null)}>Back to current</button>
				</div>
				<div class="vdoc"><Doc html={viewing.html} /></div>
			</div>
		{/if}
		{#if mode === 'split' && !boardOn}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div class="preview-pane" bind:this={pane} onscroll={previewScrolled} onclick={previewClick}>
				<Doc {html} bind:el={docEl} />
			</div>
		{/if}
		{#if drawer}<button class="scrim for-{drawer}" aria-label="Close" onclick={() => (drawer = null)}></button>{/if}
		<aside class="side" class:open={drawer === 'side'} aria-label="About this document">
			<div class="tabs small" role="tablist">
				<button role="tab" aria-selected={tab === 'doc'} class:on={tab === 'doc'} onclick={() => (tab = 'doc')}>Outline</button>
				{#if docBeads}<button role="tab" aria-selected={tab === 'beads'} class:on={tab === 'beads'} onclick={() => (tab = 'beads')} title="Beads: closed / all pointing at this document">Beads{beadCount?.total ? ` ${beadCount.closed}/${beadCount.total}` : ''}</button>{/if}
				<button role="tab" aria-selected={tab === 'links'} class:on={tab === 'links'} onclick={() => (tab = 'links')} title="Links to and from this document">Links</button>
				<button role="tab" aria-selected={tab === 'pending'} class:on={tab === 'pending'} onclick={() => (tab = 'pending')}>Uncommitted{myDrafts.length ? ` (${myDrafts.length})` : ''}</button>
				<button role="tab" aria-selected={tab === 'history'} class:on={tab === 'history'} onclick={() => (tab = 'history')}>History</button>
				<button role="tab" aria-selected={tab === 'comments'} class:on={tab === 'comments'} onclick={() => (tab = 'comments')}>Comments{openCount ? ` (${openCount})` : ''}{#if newThreads}<span class="new-count" title="New comment threads since you looked">{newThreads} new</span>{/if}</button>
			</div>
			{#if tab === 'doc'}
				<Context part="outline" set={set.slug} {branch} {path} {headings} {links} {backlinks} {titles} beads={docBeads} onHeading={(l) => { drawer = null; toLine(l); }} />
			{:else if tab === 'beads' && docBeads}
				<BeadsTab set={set.slug} {branch} {headings} {titles} doc={docBeads} refresh={beadTick} filter={beadFilter} loadSet={loadSetBeads} onFilter={setBeadFilter} canWrite={canWriteBeads} onChanged={beadsChanged}
					open={openBead} loadBead={(db, id) => client.bead(db, id)} onOpen={showBead}
					onHeading={(l) => { drawer = null; toLine(l); }} />
			{:else if tab === 'beads'}
				<p class="muted small">Beads aren't available: docver has none for this set, or can't read them.</p>
			{:else if tab === 'links'}
				<Context part="links" set={set.slug} {branch} {path} {headings} {links} {backlinks} {titles} beads={docBeads} onHeading={(l) => { drawer = null; toLine(l); }} />
			{:else if tab === 'pending'}
				<Pending set={set.slug} {branch} current={path} mine={myDrafts} {others} {titles} showing={!!diffing}
					onShowChanges={showChanges} onCommit={(ps, m) => commitPaths(ps, m)} onDiscard={discardFile} />
			{:else if tab === 'comments'}
				<Comments {threads} focused={focusedThread} selection={selectionQuote} onFocus={focusThread}
					onStart={async (q, body) => { await client.comment({ path, quote: q?.quote ?? '', prefix: q?.prefix ?? '', suffix: q?.suffix ?? '', commit: base.commit, body }); await loadThreads(); }}
					onReply={async (id, body) => { await client.reply(id, body); await loadThreads(); }}
					onResolve={async (id, r) => { await client.resolve(id, r); await loadThreads(); }}
					{canShare} {shares}
					onShare={async (days) => { const s = await client.share(path, days); await loadShares(); return s; }}
					onRevoke={async (id) => { await client.revokeShare(id); await loadShares(); }} />
			{:else}
				<History {client} set={set.slug} {path} viewing={viewing?.commit ?? null} refresh={historyTick} onOpen={openVersion} />
			{/if}
		</aside>
	</div>
</div>

<style>
	.shell { display: flex; flex-direction: column; height: calc(100vh - 46px); height: calc(100dvh - 46px); }
	.bar { display: flex; gap: 0.6rem; align-items: center; padding: 0.35rem 0.8rem; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
	.bar.notice { border-radius: 0; border-left: 0; border-right: 0; border-top: 0; }
	.status.saved { color: var(--ok); }
	.status.unsaved, .status.saving { color: var(--muted); }
	.status.offline, .status.stale, .status.conflict { color: var(--warn); }
	.status.error { color: var(--bad); }
	.seg { display: inline-flex; }
	.seg button { border-radius: 0; margin-left: -1px; }
	.seg button:first-child { border-radius: var(--radius) 0 0 var(--radius); }
	.seg button:last-child { border-radius: 0 var(--radius) var(--radius) 0; }
	.seg button.on { background: var(--accent); color: #fff; border-color: var(--accent); }
	/* minmax(0, 1fr): a wide table or diagram scrolls inside its pane instead of widening
	   it. One-pane layouts have two columns: the hidden pane takes no grid cell, so a
	   0-width column for it would catch the visible one. */
	.body { flex: 1; display: grid; grid-template-columns: 240px minmax(0, 1fr) 320px; min-height: 0; }
	.body.split { grid-template-columns: 240px minmax(0, 1fr) minmax(0, 1fr) 320px; }
	/* The wrapper takes no grid cell on wide screens; on phones it is the drawer. */
	.tree-wrap { display: contents; }
	.tree-btn, .panel-btn, .scrim { display: none; }
	.editor { min-height: 0; min-width: 0; overflow: hidden; }
	.editor :global(.cm-content) { max-width: 820px; margin: 0 auto; padding: 1.2rem 1.6rem 40vh; }
	.body.split .editor { border-right: 1px solid var(--line); }
	/* Formatted reads as a page: no line numbers (lint marks still show in Markdown). */
	.editor.formatted :global(.cm-lineNumbers), .editor.formatted :global(.cm-foldGutter) { display: none !important; }
	.editor.formatted :global(.cm-gutters) { background: none; border: 0; }
	.bar a.set { font-weight: 600; }
	select.stage { font-size: 0.85rem; padding: 0.15rem 0.4rem; border-radius: 999px; }
	select.stage.in-progress { border-color: var(--accent); color: var(--accent); }
	select.stage.done { border-color: var(--ok); color: var(--ok); }
	select.stage.dropped { color: var(--muted); }
	.run.pass { color: var(--ok); }
	.run.fail { color: var(--bad); }
	.run.partial, .run.blocked { color: var(--warn); }
	.notice.done { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; }
	.pill { border-radius: 999px; padding: 0.15rem 0.7rem; font-size: 0.85rem; }
	.pill.dirty { border-color: var(--warn); color: var(--warn); }
	.editor.hidden { display: none; }
	.board-wrap { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
	.board-wrap > :global(*:last-child) { flex: 1; }
	.board-bar { display: flex; gap: 0.5rem; align-items: center; padding: 0.35rem 1rem; border-bottom: 1px solid var(--line); background: var(--bg); }
	/* Full width (board only): the middle column takes the row. */
	.body.full { grid-template-columns: minmax(0, 1fr); }
	.body.full .tree-wrap, .body.full .side { display: none; }
	.version { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--bg2); }
	.vbar { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; padding: 0.4rem 1rem; border-bottom: 1px solid var(--line); background: var(--bg); }
	.vdoc { overflow: auto; padding: 1.2rem 1.6rem 40vh; }
	.vdoc :global(.doc) { margin: 0 auto; background: var(--bg); padding: 1rem 1.4rem; border-radius: var(--radius); }
	.side { display: flex; flex-direction: column; min-height: 0; overflow-y: auto; overflow-x: hidden; min-width: 0; border-left: 1px solid var(--line); background: var(--bg2); padding: 0.5rem 0.7rem; }
	.tabs { display: flex; gap: 0; margin-bottom: 0.6rem; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; min-width: 0; flex-shrink: 0; border-bottom: 1px solid var(--line); }
	.tabs button { border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: none; padding: 0.3rem 0.35rem; white-space: nowrap; color: var(--muted); }
	.tabs button.on { color: var(--fg); border-bottom-color: var(--accent); }
	.bar button.on { background: var(--accent); color: #fff; border-color: var(--accent); }
	.versions { position: relative; }
	.versions summary { list-style: none; cursor: pointer; }
	.versions .menu { position: absolute; right: 0; top: 110%; z-index: 10; display: grid; min-width: 260px; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: 0 4px 14px rgba(0, 0, 0, 0.12); padding: 0.3rem 0; }
	.versions .menu a, .versions .menu button { padding: 0.4rem 0.9rem; text-align: left; border: 0; border-radius: 0; background: none; }
	.versions .menu a:hover, .versions .menu button:hover { background: var(--bg2); }
	.editor :global(.cm-editor) { height: 100%; }
	.preview-pane { overflow: auto; padding: 1rem 1.4rem 40vh; min-height: 0; min-width: 0; }

	/* Tablets: the side panel is a drawer from the right. */
	@media (max-width: 1100px) {
		.body { grid-template-columns: 200px minmax(0, 1fr); }
		.body.split { grid-template-columns: 200px minmax(0, 1fr) minmax(0, 1fr); }
		.panel-btn { display: inline-flex; }
		.history-btn { display: none; }
		.side {
			position: fixed; top: 0; right: 0; bottom: 0; z-index: 30; width: min(360px, 90vw);
			transform: translateX(100%); visibility: hidden; transition: transform 0.18s ease, visibility 0.18s;
		}
		.side.open { transform: none; visibility: visible; box-shadow: -6px 0 24px rgba(0, 0, 0, 0.18); }
		.scrim { display: block; position: fixed; inset: 0; z-index: 25; padding: 0; border: 0; border-radius: 0; width: 100%; height: 100%; background: rgba(0, 0, 0, 0.3); cursor: default; }
		.scrim.for-tree { display: none; }
	}
	/* Phones: one column. The documents list is a drawer from the left; side by side is off. */
	@media (max-width: 760px) {
		.body, .body.split { grid-template-columns: minmax(0, 1fr); }
		.preview-pane, .split-btn, .path, .pill, .full-btn { display: none; }
		.body.split .editor { border-right: 0; }
		.tree-btn { display: inline-flex; padding: 0.2rem 0.55rem; }
		.tree-wrap {
			display: block; position: fixed; top: 0; left: 0; bottom: 0; z-index: 30; width: min(300px, 86vw);
			transform: translateX(-100%); visibility: hidden; transition: transform 0.18s ease, visibility 0.18s;
		}
		.tree-wrap.open { transform: none; visibility: visible; box-shadow: 6px 0 24px rgba(0, 0, 0, 0.18); }
		.tree-wrap > :global(.tree) { height: 100%; }
		.scrim.for-tree { display: block; }
		.bar { gap: 0.4rem; padding: 0.35rem 0.5rem; }
		.bar .title { flex: 1 1 8rem; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
		.bar button, .bar :global(.button), .bar select { padding: 0.2rem 0.5rem; font-size: 0.9rem; }
		.editor :global(.cm-content) { padding: 0.8rem 0.9rem 40vh; }
		.vdoc { padding: 0.6rem 0.5rem 40vh; }
		.vdoc :global(.doc) { padding: 0.8rem 0.9rem; }
		.versions .menu { min-width: min(260px, 90vw); }
	}
	.board-link, .beads-progress { white-space: nowrap; }
	.new-count { margin-left: 0.3rem; padding: 0 0.35rem; border-radius: 999px; background: var(--accent); color: #fff; font-size: 0.75rem; }
	.live-updated .dismiss { border: 0; background: none; padding: 0 0.3rem; font-size: 1rem; line-height: 1; }
</style>
