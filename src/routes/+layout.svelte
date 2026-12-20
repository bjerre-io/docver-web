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
			<a href="/">Home</a>
			<a href="/sets">Sets</a>
			{#if data.user.canWrite}<a href="/sets/new">New set</a>{/if}
		</nav>
		<span class="spacer"></span>
		<span class="muted small" title={data.user.groups.join(', ')}>{data.user.name}</span>
		<form method="POST" action="/auth/logout"><button>Sign out</button></form>
	</header>
{/if}

{@render children()}
