<script lang="ts">
	import { page } from '$app/state';
</script>

<main class="page">
	<h1>{page.status === 404 ? 'Not found' : page.status === 403 ? 'Not allowed' : 'Something went wrong'}</h1>
	<p>{page.error?.message}</p>
	<p><a href="/">Home</a></p>
</main>
