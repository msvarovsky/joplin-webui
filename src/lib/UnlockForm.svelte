<script lang="ts">
	import { app } from '#lib/app.svelte.ts';
	import PasswordInput from './PasswordInput.svelte';

	let { id = 'e2ee-password' }: { id?: string } = $props();

	let password = $state('');
	let busy = $state(false);
	let error = $state('');

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy || !password) return;
		busy = true;
		error = '';
		try {
			await app.unlock(password);
			password = '';
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<form class="unlock" onsubmit={submit}>
	<label for={id}>Encryption password</label>
	<PasswordInput {id} bind:value={password} disabled={busy} />
	{#if error}<p role="alert">{error}</p>{/if}
	<button class="btn primary" disabled={busy || !password}>{busy ? 'Unlocking…' : 'Unlock'}</button>
</form>

<style>
	.unlock { display: grid; gap: 0.35rem; margin-bottom: 0.5rem; font-size: 0.8rem; }
	label { font-weight: 600; }
	p { margin: 0; color: var(--danger); }
</style>
