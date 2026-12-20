<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import Diff from '#lib/components/Diff.svelte';
	import { ago, short, stateLabel, editURL, viewURL } from '#lib/format.js';
	let { data, form } = $props();
	const c = $derived(data.change);
	const set = $derived(data.set.slug);
	const open = $derived(!['accepted', 'abandoned'].includes(c.state));
	const me = $derived(data.user?.username);
	let confirmAccept = $state(false);
	let busy = $state(false);
	const submitting = () => {
		busy = true;
		return async ({ update }: { update: () => Promise<void> }) => {
			await update();
			busy = false;
			confirmAccept = false;
		};
	};
</script>

<svelte:head><title>#{c.number} {c.title} · {data.set.title}</title></svelte:head>

<main class="page">
	<p class="small"><a href="/s/{set}">{data.set.title}</a></p>
	<div class="row">
		<h1 style="margin:0">#{c.number} {c.title}</h1>
		<span class="badge {c.state}">{stateLabel[c.state] ?? c.state}</span>
		<span class="spacer"></span>
		{#if open && data.user?.canWrite}<a class="button" href={editURL(set, c.branch)}>Edit</a>{/if}
		<a class="button" href={c.url} target="_blank" rel="noopener">Forgejo</a>
	</div>
	<p class="muted small"><span class="mono">{c.branch}</span> · head <span class="mono">{short(c.head_sha)}</span> · opened by {c.opened_by} {ago(c.opened_at)}</p>

	{#if page.url.searchParams.get('accepted')}
		<p class="notice ok">Accepted. Tagged <span class="mono">accepted/{c.number}</span>; the documents are on <a href={viewURL(set, '', 'main')}>main</a>.</p>
	{/if}
	{#if form?.error}<p class="error-box">{form.error}</p>{/if}
	{#if form?.done}<p class="notice ok">{form.done}</p>{/if}

	<div class="grid2">
		<section>
			<h2>Rounds</h2>
			<ul class="small">
				{#each c.round_list ?? [] as r (r.tag)}
					<li><span class="mono">{r.tag}</span> by {r.submitted_by} {ago(r.at)}
						· <a href="?since={encodeURIComponent(r.tag)}">changes since</a></li>
				{:else}<li class="muted">No rounds submitted yet.</li>{/each}
			</ul>
			{#if open && data.user?.canWrite}
				<form method="POST" action="?/round" use:enhance={submitting} class="row">
					<input name="note" placeholder="Note for reviewers (optional)" style="flex:1" />
					<button disabled={busy}>Submit round</button>
				</form>
				<p class="muted small">Your unsaved drafts on this branch are committed first.</p>
			{/if}

			<h2>Reviews</h2>
			<ul class="small">
				{#each c.reviews ?? [] as r}
					<li><b>{r.reviewer}</b> <span class={r.verdict === 'approve' ? 'ok' : r.verdict === 'request_changes' ? 'bad' : ''}>{r.verdict.replace('_', ' ')}</span>
						{#if !r.current && r.verdict !== 'comment'}<span class="badge">stale: on {short(r.head_sha)}</span>{/if}
						<span class="muted">{ago(r.at)}{r.via === 'mcp' ? ' · via MCP' : ''}</span>
						{#if r.body}<div>{r.body}</div>{/if}</li>
				{:else}<li class="muted">No reviews yet.</li>{/each}
			</ul>
			{#if open}
				<form method="POST" action="?/review" use:enhance={submitting} class="stack">
					<input type="hidden" name="head_sha" value={c.head_sha} />
					<textarea name="body" placeholder="Review comment"></textarea>
					<div class="row">
						<button name="verdict" value="comment" disabled={busy}>Comment</button>
						{#if data.user?.canAccept}
							<button name="verdict" value="request_changes" class="danger" disabled={busy}>Request changes</button>
							<button name="verdict" value="approve" disabled={busy}>Approve {short(c.head_sha)}{c.opened_by === me ? ' (your own change)' : ''}</button>
						{/if}
					</div>
				</form>
			{/if}
		</section>

		<section>
			{#if open}
				<h2>Acceptance</h2>
				{#if c.policy}<p class="muted small">Needs {c.policy.approvals} approval{c.policy.approvals === 1 ? '' : 's'}{c.policy.allow_self ? ' (the author may self-accept)' : ''} and {c.policy.rounds} round{c.policy.rounds === 1 ? '' : 's'}.</p>{/if}
				<ul class="gates">
					{#each c.gates ?? [] as g (g.gate)}
						<li><span class={g.ok ? 'ok' : 'bad'}>{g.ok ? '✓' : '✗'}</span> <b>{g.gate}</b> <span class="muted small">{g.detail}</span></li>
					{/each}
				</ul>
				{#if c.unsaved_drafts?.length}
					<p class="notice warn small">Unsaved drafts on this branch:
						{#each c.unsaved_drafts as d}<br />{d.username}: {d.paths.join(', ')} ({ago(d.updated_at)}){/each}
						<br />They are not part of what gets accepted.</p>
				{/if}
				{#if data.user?.canAccept}
					{#if !confirmAccept}
						<button class="primary" disabled={!c.acceptable} onclick={() => (confirmAccept = true)}>Accept…</button>
					{:else}
						<form method="POST" action="?/accept" use:enhance={submitting} class="card stack">
							<p>Squash-merge <span class="mono">{c.branch}</span> at <b class="mono">{short(c.head_sha)}</b> into main and tag <span class="mono">accepted/{c.number}</span>?</p>
							<p class="small">Approvals: {(c.reviews ?? []).filter((r: any) => r.current && r.verdict === 'approve').map((r: any) => r.reviewer).join(', ') || 'none'}</p>
							<input type="hidden" name="head_sha" value={c.head_sha} />
							<input name="message" placeholder="Commit message (default: the title)" />
							<div class="row"><button class="primary" disabled={busy}>{busy ? 'Accepting…' : 'Accept'}</button><button type="button" onclick={() => (confirmAccept = false)}>Cancel</button></div>
						</form>
					{/if}
				{/if}

				{#if data.user?.canWrite}
					<details style="margin-top:1.5rem"><summary class="small">Line comment</summary>
						<form method="POST" action="?/comment" use:enhance={submitting} class="stack">
							<div class="row"><input name="path" placeholder="design.md" required /><input name="line" type="number" min="1" placeholder="line" required style="width:6rem" /></div>
							<textarea name="body" required></textarea>
							<button disabled={busy}>Post comment</button>
						</form>
						<p class="muted small">Threads are on <a href={c.url} target="_blank" rel="noopener">Forgejo</a>.</p>
					</details>
					{#if c.opened_by === me || data.user?.canAccept}
						<details style="margin-top:0.8rem"><summary class="small bad">Abandon</summary>
							<form method="POST" action="?/abandon" use:enhance={submitting} class="stack">
								<input name="reason" placeholder="Why" required />
								<button class="danger" disabled={busy}>Abandon change</button>
							</form>
						</details>
					{/if}
				{/if}
			{/if}
		</section>
	</div>

	<h2>{data.since ? `Changes since ${data.since}` : open ? 'What this change does to main' : 'What was accepted'}</h2>
	{#if data.since}<p class="small"><a href="?">Show all changes</a></p>{/if}
	{#if data.cmp}<Diff files={data.cmp.files} truncated={data.cmp.truncated} />{:else}<p class="muted">No diff available.</p>{/if}
</main>
