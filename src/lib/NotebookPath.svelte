<script lang="ts">
	import { app } from '#lib/app.svelte.ts';
	import { splitEmoji } from '#lib/joplin/folders.ts';
	import { prefs } from '#lib/preferences.svelte.ts';
	import NotebookIcon from './NotebookIcon.svelte';

	/** Where a notebook is: every level from the top one down, each as its own icon and name. */
	let { id, size = 14 }: { id: string | undefined; size?: number } = $props();

	const levels = $derived.by(() => {
		const out = [];
		for (let f = id ? app.folderById[id] : undefined; f && out.length < 50; f = f.parent_id ? app.folderById[f.parent_id] : undefined) out.unshift(f);
		return out;
	});
</script>

<span class="path">
	{#each levels as f, i (f.id)}
		{#if i}<span class="sep">/</span>{/if}
		<span class="level"><span class="nbicon" class:tinted={prefs.colorNotebooks} style:--h={app.notebookHues[f.id]}><NotebookIcon title={f.title} {size} /></span>{splitEmoji(f.title ?? '').name}</span>
	{/each}
</span>

<style>
	.path { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.nbicon { display: inline-block; margin-right: 0.25em; vertical-align: -0.2em; line-height: 0; }
	/* Emoji glyphs are wider than the drawn icons: let them take their own width. */
	.nbicon :global(.emoji) { width: auto !important; }
	.nbicon.tinted :global(svg) { color: light-dark(oklch(56% 0.17 var(--h)), oklch(78% 0.14 var(--h))); }
	.sep { margin: 0 0.3em; }
</style>
