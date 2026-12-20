<script lang="ts">
	import { enhance } from '$app/forms';
	let { data, form } = $props();
	let title = $state(form?.title ?? '');
	let slug = $state(form?.slug ?? '');
	const suggested = $derived(
		title
			.toLowerCase()
			.normalize('NFKD')
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-|-$/g, '')
			.slice(0, 63)
	);
</script>

<main class="page">
	<h1>New doc set</h1>
	<p class="muted">A set is one Forgejo repository of documents, made from the kind's template. Design and dev log numbers can be added later; one number may refer to several sets.</p>
	{#if form?.error}<p class="error-box">{form.error}</p>{/if}
	<form class="stack" method="POST" use:enhance>
		<label>Kind
			<select name="kind" value={form?.kind ?? 'project'}>
				<option value="project">project: design, test plan, verification</option>
				<option value="fix">fix: problem, root cause, fix, verification</option>
			</select>
		</label>
		<label>Title <input name="title" required bind:value={title} /></label>
		<label>Slug (the repository's name)
			<input name="slug" bind:value={slug} placeholder={suggested} pattern="[a-z0-9][a-z0-9-]*" maxlength="63" />
		</label>
		<label>Design numbers <input name="design" value={form?.design?.join(', ') ?? data.design} placeholder="142, 150" /></label>
		<label>Dev log numbers <input name="devlog" value={form?.devlog?.join(', ') ?? data.devlog} placeholder="881" /></label>
		<div><button class="primary">Create set</button></div>
	</form>
</main>
