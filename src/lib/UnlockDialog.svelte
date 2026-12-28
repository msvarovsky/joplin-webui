<script lang="ts">
	import { app } from '#lib/app.svelte.ts';
	import Dialog from './Dialog.svelte';
	import UnlockForm from './UnlockForm.svelte';

	const open = $derived(!!app.session && app.e2ee === true && !app.unlocked && !app.unlockDismissed);
</script>

<Dialog {open} title="Unlock your notes" onclose={() => (app.unlockDismissed = true)}>
	{#if open}
		<p>Your notes are encrypted. Enter the encryption password to read and edit them.</p>
		<UnlockForm id="e2ee-dialog" />
	{/if}
	{#snippet actions()}
		<button class="btn" onclick={() => (app.unlockDismissed = true)}>Not now</button>
	{/snippet}
</Dialog>
