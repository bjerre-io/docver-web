<script lang="ts">
	// The editor. Saving is automatic, in three layers (see the design, "Persistent edits"):
	// every change goes to the local buffer at once, to a draft on the server a second
	// after typing stops (at most every 5 s while typing), and into git when committed
	// (Mod-s, submitting a round, or docver's autosave after 10 idle minutes).
	import { onMount, onDestroy, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { EditorView } from '@codemirror/view';
	import { EditorState, Compartment } from '@codemirror/state';
	import { unifiedMergeView } from '@codemirror/merge';
	import Doc from '../components/Doc.svelte';
	import { render } from '../render/index.js';
	import { extensions } from './setup.js';
	import { livePreview } from './livePreview.js';
	import { makeClient, HttpError, type Draft, type FileAt } from './client.js';
	import { readBuffer, writeBuffer, clearBuffer } from './buffer.js';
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
	const template = !path.includes('/') && path.endsWith('.md') && !/^readme\.md$/i.test(path) ? '---\ndoc_type: \ntitle: \n---\n\n# \n' : '';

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

	// Preview, debounced.
	let html = $state('');
	let renderTimer: ReturnType<typeof setTimeout>;
	const allPaths = () => Array.from(new Set([...props.paths, ...myDrafts, path]));
	function rerender() {
		html = render(text, { paths: allPaths(), path, link: (p, h) => viewURL(set.slug, p, branch) + (h ? '#' + h : '') }).html;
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

	function changed(t: string) {
		text = t;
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
				schedule(5000);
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
		if (status === 'conflict') {
			message = 'Merge first: the file changed on the branch.';
			return;
		}
		committing = false;
		await flush();
		if (status !== 'saved') return;
		try {
			const r = await client.commit(commitMsg.trim() || `Edit ${myDrafts.join(', ') || path}`);
			commitMsg = '';
			committedNote = `Committed ${short(r.commit)}: ${r.committed.join(', ') || 'nothing new'}`;
			setTimeout(() => (committedNote = ''), 6000);
			await draftGone(); // my draft is in git now; continue from the branch
			myDrafts = [];
			checkStatus();
		} catch (e) {
			if (e instanceof HttpError && e.problem.conflict === 'file-changed') {
				if ((e.problem.paths ?? []).includes(path)) await startMerge();
				else message = e.message;
			} else message = (e as Error).message;
		}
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

	async function toggleDelete() {
		if (!deleted && !confirm(`Delete ${path} on ${branch}? It goes when your drafts are committed.`)) return;
		deleted = !deleted;
		saved = '\u0000';
		await save();
	}

	function newFile() {
		const p = prompt('New file (e.g. notes/meeting.md):', '');
		if (!p) return;
		const clean = p.trim().replace(/^\/+/, '');
		if (!clean || clean.split('/').some((s) => s === '..' || s === '.' || s === '') || clean.startsWith('.git/')) {
			alert('Not a valid path');
			return;
		}
		goto(editURL(set.slug, branch, clean));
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
		if (text === saved || status === 'saved') return;
		// Best effort: the local buffer has the text anyway.
		const h: Record<string, string> = { 'content-type': 'application/json' };
		if (version > 0) h['if-match'] = `"${version}"`;
		fetch(`/api/v1/sets/${encodeURIComponent(set.slug)}/drafts/file?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}`, {
			method: 'PUT',
			keepalive: true,
			headers: h,
			body: JSON.stringify({ content: deleted ? null : text, base_commit: base.commit, base_blob_sha: base.blob })
		});
		e.preventDefault();
	}

	// Mod-s commits wherever the focus is on this page (CodeMirror's keymap only sees it
	// while the editor has focus), and never opens the browser's "save page".
	function keydown(e: KeyboardEvent) {
		if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
			e.preventDefault();
			if (!view?.hasFocus) committing = true;
		}
	}

	let poll: ReturnType<typeof setInterval>;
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
					live.of(formatted ? livePreview() : [])
				]
			})
		});
		rerender();
		if (status === 'unsaved') schedule(0);
		if (untrack(() => props.draft?.status) === 'conflict') startMerge();
		poll = setInterval(checkStatus, 30000);
		return () => view.destroy();
	});
	onDestroy(() => {
		clearInterval(poll);
		clearTimeout(saveTimer);
		clearTimeout(renderTimer);
	});

	const statusText = $derived(
		{
			saved: hasDraft ? 'Saved (draft, not committed yet)' : 'Saved',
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

<svelte:window onbeforeunload={beforeUnload} onkeydown={keydown} />

<div class="shell">
	<div class="bar">
		<a href="/s/{set.slug}">{set.title}</a>
		<span class="muted">/</span>
		<span class="mono">{branch}</span>
		<span class="muted">/</span>
		<b class="mono">{path}</b>
		{#if deleted}<span class="badge changes_requested">deleted</span>{/if}
		<span class="muted small mono" title="The draft builds on this blob">{base.blob ? 'base ' + short(base.blob) : 'new file'}</span>
		<span class="small status {status}">{statusText}</span>
		<span class="spacer"></span>
		{#if committedNote}<span class="ok small">{committedNote}</span>{/if}
		<div class="seg" title="How the editor shows the text">
			<button class:on={formatted} onclick={() => setFormatted(true)}>Formatted</button>
			<button class:on={!formatted} onclick={() => setFormatted(false)}>Markdown</button>
		</div>
		<div class="seg" title="Mod-Shift-p: editor and preview side by side">
			<button class:on={mode === 'source'} onclick={() => setMode('source')}>Editor</button>
			<button class:on={mode === 'split'} onclick={() => setMode('split')}>Split</button>
			<button class:on={mode === 'preview'} onclick={() => setMode('preview')}>Preview</button>
		</div>
		<button class="primary" onclick={() => (committing = true)} title="Mod-s: commit my drafts on this branch">Commit…</button>
		{#if props.change}<a class="button" href="/s/{set.slug}/changes/{props.change.number}">Change #{props.change.number}</a>{/if}
	</div>

	{#if committing}
		<form class="bar notice" onsubmit={(e) => (e.preventDefault(), commit())}>
			<span class="small">Commit my drafts on {branch} ({myDrafts.length ? myDrafts.join(', ') : path}):</span>
			<!-- svelte-ignore a11y_autofocus -->
			<input bind:value={commitMsg} placeholder="Message (what changed)" style="flex:1" autofocus />
			<button class="primary">Commit</button>
			<button type="button" onclick={() => (committing = false)}>Cancel</button>
		</form>
	{/if}
	{#if status === 'stale'}
		<div class="bar notice warn small">{message} <button onclick={reloadDraft}>Load it</button> <button onclick={keepMine}>Keep mine</button></div>
	{:else if status === 'conflict'}
		<div class="bar notice warn small">
			This file changed on {branch} since your draft started. The editor shows your text against the branch's
			(red: only on the branch, green: only yours); keep or undo each change, then
			<button class="primary" onclick={finishMerge}>Done merging</button>
		</div>
	{:else if message}
		<div class="bar notice small {status === 'error' ? 'bad' : ''}">{message}</div>
	{/if}
	{#if othersHere.length}
		<div class="bar notice small">{othersHere.map((o) => o.username).join(', ')} {othersHere.length === 1 ? 'is' : 'are'} editing this file too (saved {ago(othersHere[0].updated_at)}).</div>
	{/if}

	<div class="body" class:source={mode === 'source'} class:preview={mode === 'preview'}>
		<nav class="tree small">
			{#each allPaths().sort() as p (p)}
				<div>
					<a href={editURL(set.slug, branch, p)} class:cur={p === path}>{p}</a>
					{#if myDrafts.includes(p)}<span title="Your draft" class="warn">●</span>{/if}
					{#if others.some((o) => o.paths.includes(p))}<span title="Someone else is editing" class="muted">◆</span>{/if}
				</div>
			{/each}
			<div class="tree-actions">
				<button onclick={newFile}>New file</button>
				{#if hasDraft}<button onclick={discard}>Discard my draft</button>{/if}
				{#if props.file || hasDraft}<button class="danger" onclick={toggleDelete}>{deleted ? 'Restore file' : 'Delete file'}</button>{/if}
				<a href={viewURL(set.slug, path, branch)}>Read view</a>
			</div>
		</nav>
		<div class="editor" bind:this={host}></div>
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div class="preview-pane" bind:this={pane} onscroll={previewScrolled} onclick={previewClick}>
			<Doc {html} bind:el={docEl} />
		</div>
	</div>
</div>

<style>
	.shell { display: flex; flex-direction: column; height: calc(100vh - 46px); }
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
	.body { flex: 1; display: grid; grid-template-columns: 220px minmax(0, 1fr) minmax(0, 1fr); min-height: 0; }
	.body.source, .body.preview { grid-template-columns: 220px minmax(0, 1fr); }
	.body.source .preview-pane, .body.preview .editor { display: none; }
	.tree { border-right: 1px solid var(--line); padding: 0.6rem; overflow: auto; background: var(--bg2); }
	.tree a.cur { font-weight: 600; }
	.tree-actions { display: grid; gap: 0.4rem; margin-top: 1rem; justify-items: start; }
	.editor { min-height: 0; min-width: 0; overflow: hidden; border-right: 1px solid var(--line); }
	.editor :global(.cm-editor) { height: 100%; }
	.preview-pane { overflow: auto; padding: 1rem 1.4rem 40vh; min-height: 0; min-width: 0; }
</style>
