<script lang="ts">
	import { app } from '#lib/app.svelte.ts';
	import { trashFolder, type TrashReceipt } from '#lib/joplin/edit.ts';
	import { folderContents } from '#lib/joplin/queries.ts';
	import type { JoplinItem } from '#lib/joplin/types.ts';
	import Dialog from './Dialog.svelte';

	let { folder, onclose, ondeleted }: { folder: JoplinItem | null; onclose: () => void; ondeleted: (folder: JoplinItem, receipt: TrashReceipt) => void } = $props();

	let counts = $state({ notes: 0, folders: 0 });
	let busy = $state(false);
	let error = $state('');

	$effect(() => {
		if (!folder) return;
		error = '';
		const id = folder.id;
		let stale = false;
		void folderContents(app.db!, id).then((c) => {
			if (!stale) counts = { notes: c.noteIds.length, folders: c.folderIds.length };
		});
		return () => (stale = true);
	});

	async function remove() {
		if (busy || !folder) return;
		busy = true;
		error = '';
		// `folder` goes away once the notebook is in the Trash and the lists reload, so take it first.
		const target = folder;
		try {
			const receipt = await trashFolder(app.db!, target.id);
			await app.reload();
			ondeleted(target, receipt);
		} catch (e) {
			error = (e as Error).message.trim();
			await app.reload(); // some items may have moved before the failure
		} finally {
			busy = false;
		}
	}

	const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
	const contents = $derived(
		[counts.notes && plural(counts.notes, 'note', 'notes'), counts.folders && plural(counts.folders, 'sub-notebook', 'sub-notebooks')].filter(Boolean).join(' and '),
	);
</script>

<Dialog open={!!folder} title="Delete this notebook?" onclose={() => !busy && onclose()}>
	<p>
		The notebook “{folder?.title}”{contents ? `, with ${contents},` : ''} will be moved to the Trash.
		You can undo it right after, or restore it from the Trash in the Joplin apps.
	</p>
	{#if error}<p class="err" role="alert">{error}</p>{/if}
	{#snippet actions()}
		<button class="btn" onclick={onclose} disabled={busy}>Cancel</button>
		<button class="btn danger" onclick={remove} disabled={busy}>{busy ? 'Moving…' : 'Move to Trash'}</button>
	{/snippet}
</Dialog>

<style>
	.err { margin: 0.5rem 0 0; font-size: 0.85rem; color: var(--danger); }
</style>
