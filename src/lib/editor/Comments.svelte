<script lang="ts">
	// The Comments tab: threads on this document (anchored to quoted text), replies,
	// resolving, and share links that let people without an account comment.
	import type { Thread, ShareLink } from './client.js';
	import { ago } from '../format.js';

	interface Props {
		threads: Thread[];
		focused: number | null;
		/** The editor's selected text as a quote, if any. */
		selection: () => { quote: string; prefix: string; suffix: string } | null;
		onStart: (q: { quote: string; prefix: string; suffix: string } | null, body: string) => Promise<void>;
		onReply: (id: number, body: string) => Promise<void>;
		onResolve: (id: number, resolved: boolean) => Promise<void>;
		onFocus: (t: Thread) => void;
		canShare: boolean;
		shares: ShareLink[];
		onShare: (days: number) => Promise<ShareLink | undefined>;
		onRevoke: (id: number) => Promise<void>;
	}
	let { threads, focused, selection, onStart, onReply, onResolve, onFocus, canShare, shares, onShare, onRevoke }: Props = $props();

	let writing: { quote: string; prefix: string; suffix: string } | null | false = $state(false);
	let body = $state('');
	let replying: number | null = $state(null);
	let replyBody = $state('');
	let showResolved = $state(false);
	let busy = $state(false);
	let error = $state('');
	let days = $state(30);
	let made: string | null = $state(null);
	let copied = $state(false);

	const open = $derived(threads.filter((t) => !t.resolved_at));
	const resolved = $derived(threads.filter((t) => t.resolved_at));
	const live = $derived(shares.filter((s) => !s.revoked_at && new Date(s.expires_at) > new Date()));

	$effect(() => {
		if (focused == null) return;
		const t = threads.find((x) => x.id === focused);
		if (t?.resolved_at) showResolved = true;
		setTimeout(() => document.getElementById('thread-' + focused)?.scrollIntoView({ block: 'nearest' }), 0);
	});

	async function run(f: () => Promise<unknown>) {
		busy = true;
		error = '';
		try {
			await f();
			return true;
		} catch (e) {
			error = (e as Error).message;
			return false;
		} finally {
			busy = false;
		}
	}
	function start() {
		writing = selection();
		body = '';
	}
	async function send() {
		if (!body.trim() || writing === false) return;
		if (await run(() => onStart(writing || null, body))) writing = false;
	}
	async function reply(id: number) {
		if (!replyBody.trim()) return;
		if (await run(() => onReply(id, replyBody))) {
			replying = null;
			replyBody = '';
		}
	}
	async function makeLink() {
		await run(async () => {
			const s = await onShare(days);
			if (s?.token) made = `${location.origin}/shared/${s.token}`;
		});
	}
	async function copy() {
		if (!made) return;
		await navigator.clipboard.writeText(made).catch(() => {});
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}
</script>

{#snippet card(t: Thread)}
	<article id="thread-{t.id}" class="thread" class:focused={t.id === focused} class:done={!!t.resolved_at}>
		{#if t.quote}
			<button class="quote" title="Show it in the document" onclick={() => onFocus(t)}>{t.quote}</button>
		{:else}
			<div class="muted small">On the whole document</div>
		{/if}
		{#each [t, ...t.replies] as c (c.id)}
			<div class="comment">
				<div class="who small"><b>{c.author}</b>{#if c.guest}<span class="badge">guest</span>{/if}{#if c.via === 'mcp'}<span class="badge">via Claude</span>{/if}
					<span class="muted">{ago(c.created_at)}</span></div>
				<div class="body">{c.body}</div>
			</div>
		{/each}
		{#if t.resolved_at}<div class="muted small">Resolved by {t.resolved_by}, {ago(t.resolved_at)}</div>{/if}
		{#if replying === t.id}
			<!-- svelte-ignore a11y_autofocus -->
			<textarea bind:value={replyBody} rows="3" placeholder="Reply" autofocus
				onkeydown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && reply(t.id)}></textarea>
			<div class="actions"><button class="primary" disabled={busy} onclick={() => reply(t.id)}>Reply</button>
				<button onclick={() => (replying = null)}>Cancel</button></div>
		{:else}
			<div class="actions">
				<button onclick={() => ((replying = t.id), (replyBody = ''))}>Reply</button>
				<button disabled={busy} onclick={() => run(() => onResolve(t.id, !t.resolved_at))}>{t.resolved_at ? 'Reopen' : 'Resolve'}</button>
			</div>
		{/if}
	</article>
{/snippet}

<div class="comments small">
	{#if writing === false}
		<button class="primary new" onclick={start} title="Select text in the document first to comment on it">Comment…</button>
	{:else}
		<div class="thread">
			{#if writing}<div class="quote static">{writing.quote}</div>{:else}<div class="muted">On the whole document (select text first to comment on it)</div>{/if}
			<!-- svelte-ignore a11y_autofocus -->
			<textarea bind:value={body} rows="4" placeholder="Comment" autofocus
				onkeydown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && send()}></textarea>
			<div class="actions"><button class="primary" disabled={busy || !body.trim()} onclick={send}>Comment</button>
				<button onclick={() => (writing = false)}>Cancel</button></div>
		</div>
	{/if}
	{#if error}<p class="bad">{error}</p>{/if}

	{#each open as t (t.id)}{@render card(t)}{:else}<p class="muted">No open comments.</p>{/each}
	{#if resolved.length}
		<button class="link" onclick={() => (showResolved = !showResolved)}>{showResolved ? 'Hide' : 'Show'} {resolved.length} resolved</button>
		{#if showResolved}{#each resolved as t (t.id)}{@render card(t)}{/each}{/if}
	{/if}

	{#if canShare}
		<section class="share">
			<h4>Share for comments</h4>
			<p class="muted">Anyone with the link can read this document as it is on main and comment under a name they give. No account needed.</p>
			{#if made}
				<div class="made"><input readonly value={made} onfocus={(e) => (e.currentTarget as HTMLInputElement).select()} />
					<button onclick={copy}>{copied ? 'Copied' : 'Copy'}</button></div>
				<p class="muted">Shown once. Revoke it below to stop it working.</p>
			{/if}
			<div class="actions">
				<select bind:value={days} title="How long the link works">
					<option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option>
				</select>
				<button disabled={busy} onclick={makeLink}>Make a link</button>
			</div>
			{#each live as s (s.id)}
				<div class="link-row"><span>By {s.created_by}, {ago(s.created_at)} · until {s.expires_at.slice(0, 10)} · {s.comments} comment{s.comments === 1 ? '' : 's'}</span>
					<button class="danger" disabled={busy} onclick={() => run(() => onRevoke(s.id))}>Revoke</button></div>
			{/each}
		</section>
	{/if}
</div>

<style>
	.comments { display: flex; flex-direction: column; gap: 0.6rem; min-width: 0; }
	.new { align-self: flex-start; }
	.thread { border: 1px solid var(--line); border-radius: var(--radius); padding: 0.5rem; display: flex; flex-direction: column; gap: 0.4rem; background: var(--bg); }
	.thread.focused { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
	.thread.done { opacity: 0.75; }
	.quote { text-align: left; border: 0; border-left: 3px solid rgba(220, 160, 0, 0.8); background: rgba(250, 200, 50, 0.15); padding: 0.2rem 0.45rem; border-radius: 0; font-style: italic; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; }
	.who { display: flex; gap: 0.35rem; align-items: baseline; }
	.badge { font-size: 0.68rem; border: 1px solid var(--line); border-radius: 999px; padding: 0 0.35rem; color: var(--muted); }
	.body { white-space: pre-wrap; overflow-wrap: anywhere; }
	textarea { width: 100%; font: inherit; }
	.actions { display: flex; gap: 0.4rem; align-items: center; }
	button.link { border: 0; background: none; color: var(--accent); padding: 0; text-align: left; }
	.share { border-top: 1px solid var(--line); padding-top: 0.6rem; display: flex; flex-direction: column; gap: 0.4rem; }
	.share h4 { margin: 0; }
	.share p { margin: 0; }
	.made { display: flex; gap: 0.3rem; }
	.made input { flex: 1; min-width: 0; font-family: var(--mono, monospace); font-size: 0.75rem; }
	.link-row { display: flex; gap: 0.4rem; justify-content: space-between; align-items: center; }
</style>
