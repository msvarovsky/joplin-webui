<script lang="ts">
	import Icon from './Icon.svelte';

	// Shown by a <svelte:boundary> when something inside it fails to render, so one bad piece of
	// data takes down only its own pane instead of the whole page.
	let { what, error, reset }: { what: string; error: unknown; reset: () => void } = $props();

	// SvelteKit passes either the Error itself or an `App.Error`-shaped object ({ message }) (see hooks.client.ts).
	const message = $derived(
		String(typeof error === 'object' && error !== null && 'message' in error ? error.message : error).split('\n')[0],
	);
</script>

<div class="pane-error" role="alert">
	<span class="art"><Icon name="alert" size={26} /></span>
	<strong>Couldn't show {what}</strong>
	<p class="msg">{message}</p>
	<div class="actions">
		<button class="btn" onclick={reset}>Try again</button>
		<a class="btn" href="/settings?tab=server">Clear local copy…</a>
	</div>
	<p class="hint">If this keeps happening, clearing the local copy (Settings → Server) downloads everything again from the server.</p>
</div>

<style>
	.pane-error { display: grid; justify-items: center; align-content: center; gap: 0.4rem; min-height: 14rem; margin: 2rem 1rem; text-align: center; }
	.art { display: grid; place-items: center; width: 3.6rem; height: 3.6rem; margin-bottom: 0.4rem; border-radius: 50%; background: var(--danger-soft); color: var(--danger); }
	.msg { margin: 0; max-width: 28rem; font: 0.82rem var(--font-mono); color: var(--muted); overflow-wrap: anywhere; }
	.actions { display: flex; gap: 0.5rem; margin-top: 0.6rem; }
	.hint { margin: 0.6rem 0 0; max-width: 26rem; font-size: 0.8rem; color: var(--muted); }
</style>
