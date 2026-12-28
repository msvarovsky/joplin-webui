<script lang="ts">
	import { app } from '#lib/app.svelte.ts';
	import { deleteNotePermanently } from '#lib/joplin/edit.ts';
	import type { JoplinItem } from '#lib/joplin/types.ts';
	import Dialog from './Dialog.svelte';

	/** Asks before deleting a note in the Trash for good: unlike moving it to the Trash, this can't be undone. */
	let { note, onclose, ondeleted }: { note: JoplinItem | null; onclose: () => void; ondeleted: (note: JoplinItem) => void } = $props();

	let busy = $state(false);
	let error = $state('');

	$effect(() => {
		if (note) error = '';
	});

	async function remove() {
		if (busy || !note) return;
		busy = true;
		error = '';
		const target = note; // goes away once the lists reload
		try {
			await deleteNotePermanently(app.db!, target.id);
			await app.reload();
			ondeleted(target);
		} catch (e) {
			error = (e as Error).message.trim();
		} finally {
			busy = false;
		}
	}
</script>

<Dialog open={!!note} title="Delete this note permanently?" onclose={() => !busy && onclose()}>
	<p>
		“{note?.title || 'Untitled'}” will be deleted for good, here and in your Joplin apps once they sync.
		This can't be undone.
	</p>
	{#if error}<p class="err" role="alert">{error}</p>{/if}
	{#snippet actions()}
		<button class="btn" onclick={onclose} disabled={busy}>Cancel</button>
		<button class="btn danger" onclick={remove} disabled={busy}>{busy ? 'Deleting…' : 'Delete permanently'}</button>
	{/snippet}
</Dialog>

<style>
	.err { margin: 0.5rem 0 0; font-size: 0.85rem; color: var(--danger); }
</style>
