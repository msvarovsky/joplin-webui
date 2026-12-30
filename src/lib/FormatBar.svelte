<script lang="ts" module>
	export type FormatAction =
		| 'bold' | 'italic' | 'strike' | 'code'
		| 'h1' | 'h2' | 'h3'
		| 'bullet' | 'number' | 'todo' | 'quote'
		| 'codeBlock' | 'link' | 'image' | 'audio' | 'table';
</script>

<script lang="ts">
	import type { FormatState } from '#lib/editor/format.ts';
	import { altShift, mod } from '#lib/platform.ts';
	import Icon, { type IconName } from './Icon.svelte';

	let { active, uploading = false, recording = false, onaction }: { active: FormatState; uploading?: boolean; recording?: boolean; onaction: (a: FormatAction) => void } = $props();

	type Item = { action: FormatAction; label: string; icon?: IconName; text?: string; on?: boolean; key?: string; typed?: string; alt?: string; note?: string }; // key: with Ctrl/⌘; alt: with Alt+Shift; typed: then a space
	const groups: Item[][] = $derived([
		[
			{ action: 'bold', label: 'Bold', icon: 'bold', on: active.bold, key: 'B', typed: '*text*' },
			{ action: 'italic', label: 'Italic', icon: 'italic', on: active.italic, key: 'I', typed: '_text_' },
			{ action: 'strike', label: 'Strikethrough', icon: 'strike', on: active.strike, typed: '-text-' },
			{ action: 'code', label: 'Inline code', icon: 'code', on: active.code, typed: '{{text}}' },
		],
		[
			{ action: 'h1', label: 'Heading 1', text: 'H1', on: active.heading === 1, typed: 'h1.' },
			{ action: 'h2', label: 'Heading 2', text: 'H2', on: active.heading === 2, typed: 'h2.' },
			{ action: 'h3', label: 'Heading 3', text: 'H3', on: active.heading === 3, typed: 'h3.' },
		],
		[
			{ action: 'bullet', label: 'Bulleted list', icon: 'listBullet', on: active.list === 'bullet', typed: '*' },
			{ action: 'number', label: 'Numbered list', icon: 'listNumber', on: active.list === 'number', typed: '#' },
			{ action: 'todo', label: 'Checklist', icon: 'todoDone', on: active.list === 'todo', typed: '[]' },
			{ action: 'quote', label: 'Quote', icon: 'quote', on: active.quote, typed: 'bq.' },
			{ action: 'codeBlock', label: 'Code block', icon: 'codeBlock', on: active.codeBlock, typed: '{code}', note: `${mod}Enter leaves it` },
		],
		[
			{ action: 'link', label: 'Link', icon: 'link', key: 'K', typed: '[text|url]' },
			{ action: 'image', label: uploading ? 'Uploading image…' : 'Insert image', icon: 'image', alt: 'I', typed: '!url!' },
			{ action: 'audio', label: 'Record audio', icon: 'mic', on: recording, alt: 'R' },
			{ action: 'table', label: 'Table', icon: 'table', typed: '||name||name||' },
		],
	]);

	function hint({ label, key, alt, typed, note }: Item) {
		const ways = [key && mod + key, alt && altShift + alt, typed && `${typed} + space`].filter(Boolean);
		return ways.length ? `${label} (${ways.join(' or ')}${note ? `; ${note}` : ''})` : label;
	}

	// Which sides have buttons scrolled out of sight: each gets a shadow, as the scrollbar is hidden.
	let bar = $state<HTMLElement>();
	let moreLeft = $state(false);
	let moreRight = $state(false);
	function measure() {
		if (!bar) return;
		moreLeft = bar.scrollLeft > 1;
		moreRight = bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 1;
	}
	$effect(() => {
		if (!bar) return;
		const watch = new ResizeObserver(measure); // also reports once as it starts
		watch.observe(bar);
		return () => watch.disconnect();
	});
</script>

<div class="wrap" class:more-left={moreLeft} class:more-right={moreRight}>
	<div class="bar" role="toolbar" aria-label="Formatting" bind:this={bar} onscroll={measure}>
		{#each groups as group, g (g)}
			{#if g > 0}<span class="sep" aria-hidden="true"></span>{/if}
			{#each group as it (it.action)}
				<!-- pointerdown is cancelled so the text keeps its selection and focus while a button is clicked -->
				<button
					type="button" class="fb" class:on={it.on}
					aria-label={it.label} aria-pressed={it.on === undefined ? undefined : it.on}
					title={hint(it)}
					disabled={it.action === 'image' && uploading}
					onpointerdown={(e) => e.preventDefault()}
					onclick={() => onaction(it.action)}
				>
					{#if it.action === 'image' && uploading}<span class="spinner" aria-hidden="true"></span>
					{:else if it.icon}<Icon name={it.icon} size={16} />
					{:else}<span class="txt">{it.text}</span>{/if}
				</button>
			{/each}
		{/each}
	</div>
</div>

<style>
	.wrap { position: relative; }
	.wrap::before, .wrap::after { content: ''; position: absolute; top: 1px; bottom: 1px; width: 1.6rem; pointer-events: none; opacity: 0; transition: opacity 0.15s; }
	.wrap::before { left: 1px; border-radius: var(--radius) 0 0 var(--radius); background: linear-gradient(to right, color-mix(in srgb, var(--text) 18%, transparent), transparent); }
	.wrap::after { right: 1px; border-radius: 0 var(--radius) var(--radius) 0; background: linear-gradient(to left, color-mix(in srgb, var(--text) 18%, transparent), transparent); }
	.wrap.more-left::before, .wrap.more-right::after { opacity: 1; }
	.bar { display: flex; align-items: center; gap: 2px; padding: 3px; overflow-x: auto; scrollbar-width: none; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); }
	.bar::-webkit-scrollbar { display: none; }
	.sep { flex: none; width: 1px; height: 1.2rem; margin: 0 0.3rem; background: var(--border); }
	.fb { flex: none; display: grid; place-items: center; min-width: 2rem; height: 2rem; padding: 0 0.35rem; border: 0; border-radius: var(--radius-sm); background: none; color: var(--text-soft); transition: background 0.12s, color 0.12s; }
	.fb:hover:not(:disabled) { background: var(--hover); color: var(--text); }
	.fb.on { background: var(--accent-soft); color: var(--accent-text); }
	.fb:disabled { opacity: 0.6; cursor: progress; }
	.txt { font-size: 0.78rem; font-weight: 700; letter-spacing: -0.01em; }
	.spinner { width: 0.9rem; height: 0.9rem; border: 2px solid color-mix(in srgb, var(--accent) 30%, transparent); border-top-color: var(--accent); border-radius: 50%; animation: spin 0.7s linear infinite; }
	@keyframes spin { to { transform: rotate(360deg); } }
</style>
