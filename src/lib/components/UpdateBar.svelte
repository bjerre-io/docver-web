<script lang="ts">
	// The installed app's service worker and its "new version ready" bar
	// (changes/installable-app.md 2). A deploy is noticed two ways: SvelteKit's version
	// check (`updated`), and a new service worker waiting. Either way the page keeps
	// running its code until I choose Reload, so nothing is swapped under an open editor.
	import { onMount } from 'svelte';
	import { updated } from '$app/state';

	let waiting: ServiceWorker | null = $state(null);
	let dismissed = $state(false);
	const show = $derived(!dismissed && (waiting !== null || updated.current));

	onMount(() => {
		if (import.meta.env.DEV || !('serviceWorker' in navigator)) return;
		let reloading = false;
		navigator.serviceWorker.addEventListener('controllerchange', () => {
			if (reloading) location.reload();
		});
		reloadNow = () => {
			reloading = true;
			if (waiting) waiting.postMessage('activate');
			else location.reload();
		};
		navigator.serviceWorker
			.register('/service-worker.js')
			.then((reg) => {
				// A worker already waiting means a deploy happened while no page was open on it.
				if (reg.waiting && navigator.serviceWorker.controller) waiting = reg.waiting;
				reg.addEventListener('updatefound', () => {
					const w = reg.installing;
					w?.addEventListener('statechange', () => {
						// "installed" with a controller: an update, not the first install.
						if (w.state === 'installed' && navigator.serviceWorker.controller) waiting = w;
					});
				});
			})
			.catch(() => {
				/* no service worker: the app still works as a plain page */
			});
	});

	let reloadNow = () => location.reload();
</script>

{#if show}
	<div class="update" role="status">
		<span>A new version of docver is ready</span>
		<button onclick={() => reloadNow()}>Reload</button>
		<button class="x" aria-label="Not now" title="Not now" onclick={() => (dismissed = true)}>×</button>
	</div>
{/if}

<style>
	.update {
		position: fixed; left: 50%; bottom: 1rem; transform: translateX(-50%); z-index: 1000;
		display: flex; align-items: center; gap: 0.6rem;
		padding: 0.45rem 0.6rem 0.45rem 0.9rem; border-radius: 0.5rem;
		background: var(--fg, #1b1f24); color: var(--bg, #fff); box-shadow: 0 4px 18px rgb(0 0 0 / 0.25);
		font-size: 0.9rem; max-width: calc(100vw - 2rem);
	}
	.update button { padding: 0.2rem 0.7rem; }
	.update .x { background: none; border: 0; color: inherit; font-size: 1.1rem; padding: 0 0.3rem; cursor: pointer; }
	@media (max-width: 760px) { .update { bottom: calc(0.6rem + env(safe-area-inset-bottom)); } }
</style>
