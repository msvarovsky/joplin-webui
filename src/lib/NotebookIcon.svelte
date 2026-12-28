<script lang="ts">
	import { splitEmoji } from '#lib/joplin/folders.ts';
	import Icon from './Icon.svelte';

	/** A notebook's icon: the emoji its name starts with, or else the usual notebook. */
	let { title = '', size = 16 }: { title?: string; size?: number } = $props();

	const emoji = $derived(splitEmoji(title).emoji);
</script>

{#if emoji}<span class="emoji" aria-hidden="true" style:width="{size}px" style:font-size="{size - 1}px">{emoji}</span>{:else}<Icon name="notebook" {size} />{/if}

<style>
	.emoji { display: inline-flex; flex: none; justify-content: center; line-height: 1; white-space: nowrap; }
</style>
