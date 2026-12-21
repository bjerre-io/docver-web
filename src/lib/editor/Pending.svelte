<script lang="ts">
	// What isn't committed yet: my drafts on this branch (pick, review, commit or
	// discard each) and who else has uncommitted edits.
	import { ago, editURL } from '../format.js';
	interface Props {
		set: string;
		branch: string;
		current: string;
		mine: string[];
		others: { username: string; paths: string[]; updated_at: string }[];
		titles: Record<string, string>;
		showing: boolean;
		onShowChanges: () => void;
		onCommit: (paths: string[], message: string) => Promise<void>;
		onDiscard: (path: string) => void;
	}
	let { set, branch, current, mine, others, titles, showing, onShowChanges, onCommit, onDiscard }: Props = $props();
	let picked: Record<string, boolean> = $state({});
	const chosen = $derived(mine.filter((p) => picked[p] !== false));
	let message = $state('');
	let busy = $state(false);
	async function commit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		try {
			await onCommit(chosen, message.trim());
			message = '';
		} finally {
			busy = false;
		}
	}
	const label = (p: string) => titles[p] ?? p;
</script>

<div class="pending small">
	{#if mine.length === 0}
		<p class="muted">Everything is committed. Edits save as you type and show here until they are committed.</p>
	{:else}
		<form onsubmit={commit}>
			{#each mine as p (p)}
				<div class="file" class:cur={p === current}>
					<input type="checkbox" checked={picked[p] !== false} onchange={(e) => (picked[p] = e.currentTarget.checked)} aria-label="Include {p}" />
					{#if p === current}<b title={p}>{label(p)}</b>{:else}<a href={editURL(set, branch, p)} title={p}>{label(p)}</a>{/if}
					<span class="spacer"></span>
					{#if p === current}<button type="button" class:on={showing} onclick={onShowChanges} title="Mark my edits in the editor">Changes</button>{/if}
					<button type="button" class="link" onclick={() => onDiscard(p)} title="Throw away my uncommitted edits to this file">Discard</button>
				</div>
			{/each}
			<textarea bind:value={message} rows="2" placeholder="What changed (optional)"></textarea>
			<button class="primary" disabled={busy || chosen.length === 0}>Commit {chosen.length} file{chosen.length === 1 ? '' : 's'}{branch !== 'main' ? ' to ' + branch : ''}</button>
			<p class="muted">Not committed by hand? They commit themselves after 10 quiet minutes.</p>
		</form>
	{/if}
	{#if others.length}
		<h3>Others</h3>
		{#each others as o (o.username)}
			<div class="muted">{o.username}: {o.paths.map(label).join(', ')} <span title={o.updated_at}>({ago(o.updated_at)})</span></div>
		{/each}
	{/if}
</div>

<style>
	.file { display: flex; align-items: center; gap: 0.4rem; padding: 0.2rem 0; }
	.file b, .file a { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.file button { padding: 0.05rem 0.45rem; }
	.file button.on { background: var(--accent); color: #fff; border-color: var(--accent); }
	button.link { border: 0; background: none; color: var(--muted); }
	button.link:hover { color: var(--bad); }
	textarea { width: 100%; margin: 0.5rem 0 0.4rem; box-sizing: border-box; font: inherit; }
	h3 { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); margin: 1rem 0 0.3rem; }
</style>
