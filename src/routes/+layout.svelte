<script lang="ts">
	import favicon from '#lib/assets/favicon.svg';
	import '../app.css';
	import UpdateBar from '#lib/components/UpdateBar.svelte';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>Design docs</title>
</svelte:head>

{#if data.user}
	<header class="top">
		<a class="brand" href="/">Design docs</a>
		<nav>
			<a href="/sets">Sets</a>
			{#if data.user.canWrite}<a class="new-set" href="/sets/new">New set</a>{/if}
		</nav>
		<form class="search" method="GET" action="/search">
			<input name="q" placeholder="Search all documents" aria-label="Search all documents" />
		</form>
		<span class="spacer"></span>
		<a class="who muted small" href="/tokens" title="{data.user.groups.join(', ')} · personal tokens">{data.user.name}</a>
		<form method="POST" action="/auth/logout"><button>Sign out</button></form>
	</header>
{/if}

{@render children()}

<UpdateBar />

<style>
	.search input { width: 18rem; padding: 0.25rem 0.5rem; }
	.brand { white-space: nowrap; }
	/* Phones: one row (the editor below counts on its height), the search takes what's left. */
	@media (max-width: 760px) {
		header.top { gap: 0.6rem; padding: 0.5rem 0.7rem; }
		.search { flex: 1; min-width: 0; }
		.search input { width: 100%; }
		.spacer, .who, .new-set { display: none; }
		header.top button { padding: 0.25rem 0.55rem; white-space: nowrap; }
	}
</style>
