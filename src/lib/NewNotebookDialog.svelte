<script lang="ts">
	import { app, folderPath } from '#lib/app.svelte.ts';
	import { createFolder } from '#lib/joplin/edit.ts';
	import { folderChoices } from '#lib/joplin/folders.ts';
	import type { JoplinItem } from '#lib/joplin/types.ts';
	import Dialog from './Dialog.svelte';

	let { open, parentId = '', onclose, oncreated }: { open: boolean; parentId?: string; onclose: () => void; oncreated: (folder: JoplinItem) => void } = $props();

	const formId = $props.id();
	let name = $state('');
	let parent = $state('');
	let busy = $state(false);
	let error = $state('');

	const choices = $derived(folderChoices(Object.values(app.folderById), folderPath));

	// Every time the dialog opens it starts empty, inside the notebook it was opened from (if any).
	$effect(() => {
		if (open) {
			name = '';
			parent = parentId;
			error = '';
		}
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		busy = true;
		error = '';
		try {
			const folder = await createFolder(app.db!, { title: name, parentId: parent });
			await app.reload();
			oncreated(folder);
		} catch (err) {
			error = (err as Error).message.trim();
		} finally {
			busy = false;
		}
	}
</script>

<Dialog {open} title="New notebook" onclose={() => !busy && onclose()}>
	<form id={formId} onsubmit={submit}>
		<div class="field">
			<label for="{formId}-name">Name</label>
			<input id="{formId}-name" class="control" bind:value={name} autocomplete="off" spellcheck="false" />
			<small class="hint">If the name starts with an <a href="https://unicode.org/emoji/charts/full-emoji-list.html" target="_blank" rel="noopener noreferrer">emoji</a>, it is used instead of the notebook icon.</small>
		</div>
		<div class="field">
			<label for="{formId}-parent">Inside</label>
			<select id="{formId}-parent" class="control" bind:value={parent}>
				<option value="">(Top level)</option>
				{#each choices as c (c.id)}<option value={c.id}>{c.path}</option>{/each}
			</select>
		</div>
		{#if error}<p class="err" role="alert">{error}</p>{/if}
	</form>
	{#snippet actions()}
		<button class="btn" onclick={onclose} disabled={busy}>Cancel</button>
		<button class="btn primary" type="submit" form={formId} disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create notebook'}</button>
	{/snippet}
</Dialog>

<style>
	form { display: grid; gap: 0.9rem; margin-top: 0.5rem; }
	.hint { display: block; margin-top: 0.35rem; font-size: 0.8rem; color: var(--muted); }
	.hint a { color: var(--accent); text-decoration: underline; }
	.err { margin: 0; font-size: 0.85rem; color: var(--danger); }
</style>
