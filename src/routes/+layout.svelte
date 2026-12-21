<script lang="ts">
	import favicon from '#lib/assets/favicon.svg';
	import '../app.css';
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
			{#if data.user.canWrite}<a href="/sets/new">New set</a>{/if}
		</nav>
		<form class="search" method="GET" action="/search">
			<input name="q" placeholder="Search all documents" aria-label="Search all documents" />
		</form>
		<span class="spacer"></span>
		<span class="muted small" title={data.user.groups.join(', ')}>{data.user.name}</span>
		<form method="POST" action="/auth/logout"><button>Sign out</button></form>
	</header>
{/if}

{@render children()}

<style>
	.search input { width: 18rem; padding: 0.25rem 0.5rem; }
</style>
