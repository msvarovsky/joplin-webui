<script lang="ts">
	import { app } from '#lib/app.svelte.ts';
	import { splitEmoji } from '#lib/joplin/folders.ts';
	import { prefs } from '#lib/preferences.svelte.ts';
	import NotebookIcon from './NotebookIcon.svelte';

	/** Where a notebook is: every level from the top one down, each as its own icon and name. */
	let { id, size = 14, onpick }: {
		id: string | undefined; size?: number;
		/** Makes each level a link to that notebook. The path may sit inside another link, whose click this takes over. */
		onpick?: (id: string) => void;
	} = $props();

	function pick(e: MouseEvent, folderId: string) {
		if (!onpick) return;
		e.preventDefault();
		e.stopPropagation();
		onpick(folderId);
	}

	const levels = $derived.by(() => {
		const out = [];
		for (let f = id ? app.folderById[id] : undefined; f && out.length < 50; f = f.parent_id ? app.folderById[f.parent_id] : undefined) out.unshift(f);
		return out;
	});
</script>

<span class="path">
	{#each levels as f, i (f.id)}
		{#if i}<span class="sep">/</span>{/if}
		<!-- Not in the tab order: it sits inside a note's link, and the sidebar is the keyboard's way to a notebook. -->
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions, a11y_no_noninteractive_tabindex -->
		<span class="level" class:go={onpick} role={onpick ? 'link' : undefined} tabindex={onpick ? -1 : undefined} title={onpick ? `Go to ${splitEmoji(f.title ?? '').name}` : undefined} onclick={(e) => pick(e, f.id)}><span class="nbicon" class:tinted={prefs.colorNotebooks} style:--h={app.notebookHues[f.id]}><NotebookIcon title={f.title} {size} /></span>{splitEmoji(f.title ?? '').name}</span>
	{/each}
</span>

<style>
	.path { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.nbicon { display: inline-block; margin-right: 0.25em; vertical-align: -0.2em; line-height: 0; }
	/* Emoji glyphs are wider than the drawn icons: let them take their own width. */
	.nbicon :global(.emoji) { width: auto !important; }
	.nbicon.tinted :global(svg) { color: light-dark(oklch(56% 0.17 var(--h)), oklch(78% 0.14 var(--h))); }
	.sep { margin: 0 0.3em; }
	.go { cursor: pointer; }
	.go:hover { color: var(--accent-text); text-decoration: underline; }
</style>
