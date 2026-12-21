<script lang="ts">
	// Committed versions: of this document, or of the whole set. Opening one shows it in
	// place of the editor (compare, restore, back).
	import { ago, short } from '../format.js';
	import type { Client, Commit } from './client.js';
	interface Props {
		client: Client;
		set: string;
		path: string;
		viewing: string | null;
		refresh: number;
		onOpen: (c: Commit, latest: boolean) => void;
	}
	let { client, set, path, viewing, refresh, onOpen }: Props = $props();
	let scope: 'doc' | 'set' = $state('doc');
	let commits: Commit[] | null = $state(null);
	let error = $state('');
	$effect(() => {
		const sc = scope;
		refresh;
		commits = null;
		client.history(sc === 'doc' ? path : '').then(
			(c) => (commits = c),
			(e) => (error = (e as Error).message)
		);
	});
</script>

<div class="history small">
	<div class="seg">
		<button class:on={scope === 'doc'} onclick={() => (scope = 'doc')}>This document</button>
		<button class:on={scope === 'set'} onclick={() => (scope = 'set')}>Whole set</button>
	</div>
	{#if error}<p class="bad">{error}</p>{/if}
	{#if commits === null}
		<p class="muted">Loading…</p>
	{:else}
		{#each commits as c, i (c.commit)}
			<div class="c" class:cur={viewing === c.commit}>
				{#if scope === 'doc'}
					<button class="open" onclick={() => onOpen(c, i === 0)}>
						<span class="msg">{c.message.split('\n')[0]}</span>
						<span class="muted">{c.login || c.author}, {ago(c.at)}{i === 0 ? ' · current' : ''}</span>
					</button>
				{:else}
					<a class="open" href="/s/{set}/compare?base={commits[i + 1]?.commit ?? c.commit + '~1'}&head={c.commit}" title="What this commit changed">
						<span class="msg">{c.message.split('\n')[0]}</span>
						<span class="muted">{c.login || c.author}, {ago(c.at)} · {short(c.commit)}</span>
					</a>
				{/if}
			</div>
		{:else}
			<p class="muted">Not committed yet.</p>
		{/each}
	{/if}
</div>

<style>
	.seg { display: flex; margin-bottom: 0.5rem; }
	.seg button { flex: 1; border-radius: 0; margin-left: -1px; padding: 0.15rem 0.3rem; }
	.seg button:first-child { border-radius: var(--radius) 0 0 var(--radius); }
	.seg button:last-child { border-radius: 0 var(--radius) var(--radius) 0; }
	.seg button.on { background: var(--accent); color: #fff; border-color: var(--accent); }
	.open { display: grid; width: 100%; text-align: left; border: 0; background: none; padding: 0.3rem 0.4rem; border-radius: var(--radius); color: var(--fg); }
	.open:hover, .c.cur .open { background: var(--line); }
	.msg { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
