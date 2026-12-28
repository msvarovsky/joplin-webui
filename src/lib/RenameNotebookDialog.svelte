<script lang="ts">
	import { app } from '#lib/app.svelte.ts';
	import { renameFolder } from '#lib/joplin/edit.ts';
	import type { JoplinItem } from '#lib/joplin/types.ts';
	import Dialog from './Dialog.svelte';

	let { folder, onclose, onrenamed }: { folder: JoplinItem | null; onclose: () => void; onrenamed: (folder: JoplinItem) => void } = $props();

	const formId = $props.id();
	let name = $state('');
	let busy = $state(false);
	let error = $state('');

	// Every time the dialog opens it starts with the notebook's current name.
	$effect(() => {
		if (folder) {
			name = folder.title ?? '';
			error = '';
		}
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy || !folder) return;
		busy = true;
		error = '';
		try {
			const saved = await renameFolder(app.db!, folder.id, name);
			await app.reload();
			onrenamed(saved);
		} catch (err) {
			error = (err as Error).message.trim();
		} finally {
			busy = false;
		}
	}
</script>

<Dialog open={!!folder} title="Rename notebook" onclose={() => !busy && onclose()}>
	<form id={formId} onsubmit={submit}>
		<div class="field">
			<label for="{formId}-name">Name</label>
			<input id="{formId}-name" class="control" bind:value={name} autocomplete="off" spellcheck="false" />
			<small class="hint">If the name starts with an <a href="https://unicode.org/emoji/charts/full-emoji-list.html" target="_blank" rel="noopener noreferrer">emoji</a>, it is used instead of the notebook icon.</small>
		</div>
		{#if error}<p class="err" role="alert">{error}</p>{/if}
	</form>
	{#snippet actions()}
		<button class="btn" onclick={onclose} disabled={busy}>Cancel</button>
		<button class="btn primary" type="submit" form={formId} disabled={busy || !name.trim()}>{busy ? 'Renaming…' : 'Rename'}</button>
	{/snippet}
</Dialog>

<style>
	form { display: grid; gap: 0.9rem; margin-top: 0.5rem; }
	.hint { display: block; margin-top: 0.35rem; font-size: 0.8rem; color: var(--muted); }
	.hint a { color: var(--accent); text-decoration: underline; }
	.err { margin: 0; font-size: 0.85rem; color: var(--danger); }
</style>
