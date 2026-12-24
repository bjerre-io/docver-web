<script lang="ts">
	import { enhance } from '$app/forms';
	import { ago } from '#lib/format.js';
	let { data, form } = $props();
	let copied = $state(false);
	const copy = async (t: string) => {
		await navigator.clipboard?.writeText(t).catch(() => {});
		copied = true;
	};
</script>

<svelte:head><title>Personal tokens · docver</title></svelte:head>

<main class="page">
	<h1>Personal tokens</h1>
	<p class="muted">
		A token lets the docver plugin upload your agent sessions when they end, so each bead shows the sessions that worked it and
		what they cost. It can only upload and read your own sessions. Save it on the laptop with
		<code>docver-sessions login</code> (the plugin's README says where it is).
	</p>
	{#if form?.error}<p class="error-box">{form.error}</p>{/if}
	{#if form?.created}
		<section class="created" aria-label="New token">
			<p><strong>{form.created.name}</strong>: copy it now; it won't be shown again.</p>
			<div class="row">
				<code class="tok" data-testid="new-token">{form.created.token}</code>
				<button type="button" onclick={() => copy(form.created.token)}>{copied ? 'Copied' : 'Copy'}</button>
			</div>
		</section>
	{/if}
	<form class="row new" method="POST" action="?/create" use:enhance={() => { copied = false; return async ({ update }) => update({ reset: true }); }}>
		<label>Name <input name="name" required maxlength="80" placeholder="e.g. laptop" value={form?.name ?? ''} /></label>
		<button>Make a token</button>
	</form>

	{#if data.tokens.length}
		<table class="list" aria-label="Your tokens">
			<thead><tr><th>Name</th><th>Made</th><th>Last used</th><th></th></tr></thead>
			<tbody>
				{#each data.tokens as t (t.id)}
					<tr class={{ revoked: !!t.revoked_at }}>
						<td>{t.name}</td>
						<td title={t.created_at}>{ago(t.created_at)}</td>
						<td>{t.last_used_at ? ago(t.last_used_at) : 'never'}</td>
						<td>
							{#if t.revoked_at}<span class="muted">revoked {ago(t.revoked_at)}</span>
							{:else}
								<form method="POST" action="?/revoke" use:enhance>
									<input type="hidden" name="id" value={t.id} />
									<button class="danger" aria-label="Revoke {t.name}">Revoke</button>
								</form>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{:else}
		<p class="muted">No tokens yet.</p>
	{/if}
</main>

<style>
	.row { display: flex; gap: 0.5rem; align-items: end; flex-wrap: wrap; }
	.new { margin: 1rem 0; }
	.created { border: 1px solid var(--line); border-radius: var(--radius); padding: 0.6rem 0.8rem; background: var(--bg2); }
	.tok { overflow-wrap: anywhere; user-select: all; }
	table.list { border-collapse: collapse; width: 100%; max-width: 44rem; }
	table.list td, table.list th { text-align: left; padding: 0.3rem 0.5rem; border-bottom: 1px solid var(--line); }
	tr.revoked td { color: var(--muted); }
</style>
