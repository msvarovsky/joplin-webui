<script lang="ts">
	import { toast } from '#lib/toast.svelte.ts';
	import Icon from './Icon.svelte';

	let busy = $state(false);

	async function act() {
		const action = toast.current?.action;
		if (!action) return;
		busy = true;
		try {
			await action.run();
		} finally {
			busy = false;
			toast.dismiss();
		}
	}
</script>

{#if toast.current}
	<div class="toast" role="status" aria-live="polite">
		<span class="text">{toast.current.text}</span>
		{#if toast.current.action}<button class="act" onclick={act} disabled={busy}>{toast.current.action.label}</button>{/if}
		<button class="x" aria-label="Dismiss" onclick={() => toast.dismiss()}><Icon name="x" size={15} /></button>
	</div>
{/if}

<style>
	.toast { position: fixed; z-index: 60; left: 50%; bottom: 1.4rem; transform: translateX(-50%); display: flex; align-items: center; gap: 0.9rem; max-width: min(34rem, calc(100vw - 2rem)); padding: 0.65rem 0.7rem 0.65rem 1.1rem; border-radius: 12px; background: var(--text); color: var(--bg); box-shadow: 0 10px 30px rgb(0 0 0 / 0.3); animation: up 0.2s var(--ease); }
	@keyframes up { from { opacity: 0; transform: translate(-50%, 8px); } }
	.text { min-width: 0; overflow-wrap: anywhere; }
	.act { padding: 0.25rem 0.7rem; border: 0; border-radius: 7px; background: color-mix(in srgb, var(--bg) 18%, transparent); color: inherit; font-weight: 650; }
	.act:hover:not(:disabled) { background: color-mix(in srgb, var(--bg) 30%, transparent); }
	.act:disabled { opacity: 0.6; cursor: default; }
	.x { display: grid; place-items: center; width: 1.7rem; height: 1.7rem; padding: 0; border: 0; border-radius: 50%; background: none; color: inherit; opacity: 0.7; }
	.x:hover { opacity: 1; background: color-mix(in srgb, var(--bg) 18%, transparent); }
</style>
