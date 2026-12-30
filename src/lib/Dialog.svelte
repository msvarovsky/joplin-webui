<script lang="ts">
	import type { Snippet } from 'svelte';

	let { open, title, onclose, children, actions, wide = false }: { open: boolean; title: string; onclose: () => void; children: Snippet; actions: Snippet; wide?: boolean } = $props();

	const uid = $props.id();
	let el = $state<HTMLDialogElement>();

	// A native <dialog> gives us focus trapping, Esc handling and an inert page behind it.
	$effect(() => {
		if (!el) return;
		if (open && !el.open) el.showModal();
		else if (!open && el.open) el.close();
	});

	// Clicking away (on the dimmed page behind) cancels, like Esc. A click on the backdrop lands on the <dialog>
	// itself, so check the pointer was outside its box; and require the press to have started out there too, so
	// dragging a text selection out of an input and letting go over the backdrop doesn't close it.
	let pressedOutside = false;
	const outside = (e: MouseEvent) => {
		const r = el!.getBoundingClientRect();
		return e.target === el && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
	};
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
	bind:this={el} class:wide aria-labelledby="{uid}-title" oncancel={(e) => { e.preventDefault(); onclose(); }}
	onpointerdown={(e) => (pressedOutside = outside(e))} onclick={(e) => { if (pressedOutside && outside(e)) onclose(); pressedOutside = false; }}
>
	<h2 id="{uid}-title">{title}</h2>
	<div class="content">{@render children()}</div>
	<div class="actions">{@render actions()}</div>
</dialog>

<style>
	dialog { width: min(27rem, calc(100vw - 2rem)); padding: 1.4rem 1.5rem 1.2rem; border: 1px solid var(--border); border-radius: 16px; background: var(--surface-raised); color: var(--text); box-shadow: 0 24px 60px rgb(0 0 0 / 0.28); }
	dialog.wide { width: min(36rem, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem); overflow: auto; }
	dialog[open] { animation: pop 0.18s var(--ease); }
	dialog::backdrop { background: rgb(8 12 20 / 0.5); backdrop-filter: blur(2px); }
	@keyframes pop { from { opacity: 0; transform: translateY(6px) scale(0.98); } }
	h2 { margin: 0 0 0.4rem; font-size: 1.1rem; letter-spacing: -0.01em; text-align: center; }
	.content { color: var(--text-soft); line-height: 1.5; }
	.content :global(p) { margin: 0 0 0.6rem; }
	.actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0.5rem; margin-top: 1.2rem; }
</style>
