<script lang="ts">
	import { app, folderPath } from '#lib/app.svelte.ts';
	import { folderChoices } from '#lib/joplin/folders.ts';
	import { descendantIds } from '#lib/joplin/tree.ts';
	import type { JoplinItem } from '#lib/joplin/types.ts';
	import Dialog from './Dialog.svelte';

	/** Asks which notebook to move a notebook into ('' = the top level). The move itself (and its Undo) is the caller's. */
	let { folder, onclose, onmove }: { folder: JoplinItem | null; onclose: () => void; onmove: (folderId: string, parentId: string) => void } = $props();

	const selectId = $props.id();
	let target = $state<string | null>(null);
	// A notebook can't go into itself or anything inside it.
	const blocked = $derived(new Set(folder ? descendantIds(app.tree, folder.id) : []));
	const choices = $derived(folderChoices(Object.values(app.folderById), folderPath).filter((c) => !blocked.has(c.id)));
	const current = $derived(folder?.parent_id ?? '');

	$effect(() => {
		if (folder) target = choices.find((c) => c.id !== current)?.id ?? (current ? '' : null);
	});

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (!folder || target === null) return;
		const id = folder.id;
		onclose();
		onmove(id, target);
	}
</script>

<Dialog open={!!folder} title="Move notebook" {onclose}>
	<form id={selectId} onsubmit={submit}>
		<div class="field">
			<label for="{selectId}-to">Move “{folder?.title || 'Untitled'}” into</label>
			<!-- size > 1 makes the select a listbox: every notebook is visible at once. -->
			<select id="{selectId}-to" class="control" size={Math.min(Math.max(choices.length + 1, 2), 8)} bind:value={target}>
				<option value="" disabled={current === ''}>(Top level){current === '' ? ' (current)' : ''}</option>
				{#each choices as c (c.id)}<option value={c.id} disabled={c.id === current}>{c.path}{c.id === current ? ' (current)' : ''}</option>{/each}
			</select>
		</div>
	</form>
	{#snippet actions()}
		<button class="btn" onclick={onclose}>Cancel</button>
		<button class="btn primary" type="submit" form={selectId} disabled={target === null}>Move</button>
	{/snippet}
</Dialog>

<style>
	form { margin-top: 0.5rem; }
	select { width: 100%; padding: 0.25rem; }
	option { padding: 0.35rem 0.5rem; border-radius: var(--radius-sm); }
	@media (max-width: 700px) {
		select { min-height: 55dvh; }
		option { padding: 0.85rem 0.75rem; font-size: 1rem; }
	}
</style>
