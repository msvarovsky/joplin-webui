<script lang="ts">
	import { app } from '#lib/app.svelte.ts';
	import Dialog from './Dialog.svelte';

	/** Asks before a dragged notebook moves ('' = the top level): a drop is easy to do by accident. The move itself is the caller's. */
	let { move, onclose, onmove }: { move: { folderId: string; parentId: string } | null; onclose: () => void; onmove: (folderId: string, parentId: string) => void } = $props();

	const title = (id: string) => app.folderById[id]?.title || 'Untitled';

	function confirm() {
		if (!move) return;
		const { folderId, parentId } = move;
		onclose();
		onmove(folderId, parentId);
	}
</script>

<Dialog open={!!move} title="Move this notebook?" {onclose}>
	{#if move}
		<p>Move the notebook “{title(move.folderId)}” {move.parentId ? `into “${title(move.parentId)}”` : 'to the top level'}?</p>
	{/if}
	{#snippet actions()}
		<button class="btn" onclick={onclose}>Cancel</button>
		<button class="btn primary" onclick={confirm}>Move</button>
	{/snippet}
</Dialog>
