<script lang="ts">
	import { app, folderPath } from '#lib/app.svelte.ts';
	import { folderChoices } from '#lib/joplin/folders.ts';
	import type { JoplinItem } from '#lib/joplin/types.ts';
	import Dialog from './Dialog.svelte';

	/** Asks which notebook to move a note to. The move itself (and its Undo) is the caller's. */
	let { note, onclose, onmove }: { note: JoplinItem | null; onclose: () => void; onmove: (noteId: string, folderId: string) => void } = $props();

	const selectId = $props.id();
	let target = $state('');
	const choices = $derived(folderChoices(Object.values(app.folderById), folderPath));

	// Opens with nothing picked, so a note can't be moved somewhere nobody chose.
	$effect(() => {
		if (note) target = '';
	});

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (!note || !target) return;
		const id = note.id;
		onclose();
		onmove(id, target);
	}
</script>

<Dialog open={!!note} title="Move to notebook" {onclose}>
	<form id={selectId} onsubmit={submit}>
		<div class="field">
			<label for="{selectId}-to">Move “{note?.title || 'Untitled'}” to</label>
			<!-- size > 1 makes the select a listbox: every notebook is visible at once. -->
			<select id="{selectId}-to" class="control" size={Math.min(Math.max(choices.length, 2), 8)} bind:value={target}>
				{#each choices as c (c.id)}<option value={c.id} disabled={c.id === note?.parent_id}>{c.path}{c.id === note?.parent_id ? ' (current)' : ''}</option>{/each}
			</select>
		</div>
	</form>
	{#snippet actions()}
		<button class="btn" onclick={onclose}>Cancel</button>
		<button class="btn primary" type="submit" form={selectId} disabled={!target}>Move</button>
	{/snippet}
</Dialog>

<style>
	form { margin-top: 0.5rem; }
	select { width: 100%; padding: 0.25rem; }
	option { padding: 0.35rem 0.5rem; border-radius: var(--radius-sm); }
	/* On a phone the notebooks are touch targets: taller rows, and a taller list to match. */
	@media (max-width: 700px) {
		select { min-height: 55dvh; }
		option { padding: 0.85rem 0.75rem; font-size: 1rem; }
	}
</style>
