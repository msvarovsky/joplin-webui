<script lang="ts">
	import { onDestroy } from 'svelte';
	import { app, folderPath } from '#lib/app.svelte.ts';
	import { renderMarkdown } from '#lib/render/markdown.ts';
	import { resolveMedia, resourceUrl } from '#lib/resources.ts';
	import { trashNote, type TrashReceipt } from '#lib/joplin/edit.ts';
	import type { JoplinItem } from '#lib/joplin/types.ts';
	import Icon from './Icon.svelte';
	import NoteEditor from './NoteEditor.svelte';
	import NotebookPath from './NotebookPath.svelte';
	import TagPicker from './TagPicker.svelte';

	let { note, onopen, onback, tagHref, ondeleted, onexitedit, onmove }: { note: JoplinItem; onopen: (id: string) => void; onback: () => void; tagHref: (id: string) => string; ondeleted: (note: JoplinItem, receipt: TrashReceipt) => void; onexitedit?: () => void; onmove?: () => void } = $props();

	let container = $state<HTMLElement>();
	let editing = $state(false);
	let editFocus = $state<'title' | 'body'>('body');
	const html = $derived(renderMarkdown(note.body ?? ''));
	const path = $derived(folderPath(note.parent_id));
	const urls: string[] = [];
	const track = (url: string) => urls.push(url);
	const blocked = $derived(app.editBlockedReason);
	const deleteBlocked = $derived(app.deleteBlockedReason);
	let deleting = $state(false);
	let deleteError = $state('');

	/** Moves the note to the Trash (like the Joplin apps); the page offers Undo. */
	async function remove() {
		if (deleting) return;
		deleting = true;
		deleteError = '';
		const target = note; // a live prop: it goes away once the note is in the Trash and the lists reload
		try {
			const receipt = await trashNote(app.db!, target.id);
			await app.reload();
			ondeleted(target, receipt);
		} catch (e) {
			deleteError = (e as Error).message.trim();
		} finally {
			deleting = false;
		}
	}

	// After each render, resolve embedded images and audio to blob URLs.
	$effect(() => {
		html;
		if (!container) return;
		const el = container;
		let cancelled = false;
		queueMicrotask(() => resolveMedia(el, app.db!, track, () => cancelled));
		return () => (cancelled = true);
	});

	/** Clicking the title or the body opens the editor, unless editing is blocked or the click ended a text selection. */
	function startEdit(field: 'title' | 'body') {
		if (blocked || getSelection()?.isCollapsed === false) return;
		editFocus = field;
		editing = true;
	}

	/** Opens the editor on the title or the body (used by the keyboard shortcuts). */
	export function edit(field: 'title' | 'body') {
		startEdit(field);
	}

	async function onclick(e: MouseEvent) {
		const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-joplin-id]');
		if (!a) {
			// Other links (external URLs) just follow; anything else in the body starts editing.
			if (!(e.target as HTMLElement).closest('a, audio')) startEdit('body');
			return;
		}
		e.preventDefault();
		const target = await app.db!.items.get(a.dataset.joplinId!);
		if (target?.type_ === 1) return onopen(target.id);
		if (target?.type_ === 4) {
			const r = await resourceUrl(app.db!, target.id, track);
			if (r) {
				const dl = document.createElement('a');
				dl.href = r.url;
				dl.download = `${target.title ?? target.id}`;
				dl.click();
			}
		}
	}

	onDestroy(() => urls.forEach(URL.revokeObjectURL));

	const updated = $derived(new Date(note.user_updated_time || note.updated_time || 0));
</script>

{#if editing}
	<NoteEditor {note} focus={editFocus} onexit={() => { editing = false; onexitedit?.(); }} />
{:else}
<article>
	<div class="page">
		<div class="top">
			<!-- Phone only: the list is a screen of its own there. -->
			<button class="back" aria-label="Back to Notes" title="Back to Notes (←)" onclick={onback}><Icon name="levelUp" size={18} /></button>
			{#if path.length}
				<nav class="crumbs" aria-label="Notebook">
					{#if onmove && !blocked}
						<button type="button" title="Move to another notebook" onclick={onmove}><NotebookPath id={note.parent_id} /><Icon name="chevronDown" size={12} /></button>
					{:else}
						<NotebookPath id={note.parent_id} />
					{/if}
				</nav>
			{/if}
			{#if app.e2ee && !note.encryption_applied}<span class="enc" role="img" aria-label="Not encrypted" title="Not encrypted"><Icon name="lockOpen" size={16} /></span>{/if}
			<button class="edit" aria-label="Edit note" title={blocked ?? 'Edit note (Enter on the note in the list)'} disabled={!!blocked} onclick={() => startEdit('body')}><Icon name="pencil" size={15} />Edit</button>
			<button class="del" aria-label="Delete note" title={deleteBlocked ?? 'Move to Trash (Delete on the note in the list)'} disabled={!!deleteBlocked || deleting} onclick={remove}><Icon name="trash" size={16} /></button>
		</div>
		{#if deleteError}<p class="note-msg error" role="alert"><Icon name="alert" size={16} />{deleteError}</p>{/if}
		{#if blocked}<p class="blocked"><Icon name="lock" size={13} />{blocked}</p>{/if}

		<!-- Besides the Edit button, clicking the title or body (or Enter on either) opens the editor right there. -->
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
		<h1 class:done={!!note.is_todo && !!note.todo_completed} class:editable={!blocked} tabindex={blocked ? undefined : 0} title={blocked ?? undefined} onclick={() => startEdit('title')} onkeydown={(e) => e.key === 'Enter' && e.target === e.currentTarget && startEdit('title')}>
			{#if note.is_todo}<span class="todo" class:done={!!note.todo_completed}><Icon name={note.todo_completed ? 'todoDone' : 'todo'} size={24} /></span>{/if}
			{note.title || (note.encryption_applied ? 'Encrypted note' : 'Untitled')}
		</h1>
		<p class="meta">
			<time datetime={updated.toISOString()}>Updated {updated.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</time>
			<TagPicker noteId={note.id} {tagHref} />
		</p>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_static_element_interactions -->
		<div class="body" class:editable={!blocked} class:empty={!(note.body ?? '').trim()} tabindex={blocked ? undefined : 0} bind:this={container} {onclick} onkeydown={(e) => e.key === 'Enter' && e.target === e.currentTarget && startEdit('body')}>{@html html}</div>
	</div>
</article>
{/if}

<style>
	article { min-height: 100%; display: flex; flex-direction: column; }
	.back { display: none; flex: none; place-items: center; width: 2.1rem; height: 2.1rem; padding: 0; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-raised); color: var(--accent-text); }
	.back:hover { background: var(--hover); }

	.page { flex: 1; display: flex; flex-direction: column; padding: 0.9rem 2rem 4rem; animation: in 0.25s var(--ease); }
	@keyframes in { from { opacity: 0; transform: translateY(4px); } }
	.top { display: flex; align-items: center; gap: 0.6rem; margin-bottom: 0.6rem; min-height: 2rem; }
	.crumbs { display: flex; align-items: center; gap: 0.4rem; font-size: 0.8rem; color: var(--muted); min-width: 0; }
	.crumbs button { display: inline-flex; align-items: center; gap: 0.4rem; min-width: 0; min-height: 2.1rem; padding: 0 0.6rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-raised); color: inherit; font: inherit; text-align: left; transition: color 0.12s, background 0.12s; }
	.crumbs button:hover { background: var(--hover); color: var(--text); }
	.edit { display: inline-flex; flex: none; margin-left: auto; align-items: center; gap: 0.4rem; height: 2.1rem; padding: 0 0.7rem; border: 1px solid transparent; border-radius: var(--radius-sm); background: var(--accent); color: var(--on-accent); font: inherit; font-size: 0.8rem; font-weight: 600; transition: filter 0.12s; }
	.edit:hover:not(:disabled) { filter: brightness(1.08); }
	.edit:disabled { opacity: 0.5; cursor: not-allowed; }
	.del { display: grid; flex: none; place-items: center; width: 2.1rem; height: 2.1rem; padding: 0; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-raised); color: var(--muted); transition: color 0.12s, background 0.12s; }
	.del:hover:not(:disabled) { background: var(--danger-soft); color: var(--danger); }
	.del:disabled { opacity: 0.5; cursor: not-allowed; }
	.enc { display: grid; flex: none; margin-left: auto; place-items: center; width: 2.1rem; height: 2.1rem; color: var(--muted); }
	.enc + .edit { margin-left: 0; }
	.blocked { display: flex; align-items: center; gap: 0.4rem; margin: -0.2rem 0 0.8rem; font-size: 0.78rem; color: var(--muted); }
	h1 { display: flex; align-items: center; gap: 0.6rem; margin: 0; font-size: 2rem; line-height: 1.2; font-weight: 700; letter-spacing: -0.025em; overflow-wrap: anywhere; }
	h1.done { color: var(--muted); text-decoration: line-through; }
	h1.editable, .body.editable { cursor: text; }
	.body.editable :global(a) { cursor: pointer; }
	.todo { display: inline-grid; color: var(--muted); }
	.todo.done { color: var(--success); }
	.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.6rem; margin: 0.7rem 0 1.6rem; padding-bottom: 1.2rem; border-bottom: 1px solid var(--border); font-size: 0.8rem; color: var(--muted); }

	.body { font-size: 1.02rem; line-height: 1.75; color: var(--text-soft); overflow-wrap: anywhere; }
	/* An empty note still has a body to click, so editing can start */
	.body.empty { flex: 1; display: grid; place-items: center; min-height: 40vh; }
	.body.empty.editable::before { content: 'Click to start writing…'; font-style: italic; color: light-dark(#b8b8b8, #5c5c5c); }
	.body :global(> :first-child) { margin-top: 0; }
	.body :global(h1), .body :global(h2), .body :global(h3), .body :global(h4) { color: var(--text); line-height: 1.3; letter-spacing: -0.015em; margin: 1.8em 0 0.5em; }
	.body :global(h1) { font-size: 1.6em; } .body :global(h2) { font-size: 1.35em; } .body :global(h3) { font-size: 1.15em; }
	.body :global(p), .body :global(ul), .body :global(ol), .body :global(pre), .body :global(blockquote), .body :global(table) { margin: 0 0 1em; }
	.body :global(a) { color: var(--accent-text); text-decoration-color: color-mix(in srgb, var(--accent) 40%, transparent); text-underline-offset: 3px; }
	.body :global(a:hover) { text-decoration-color: currentColor; }
	.body :global(audio) { display: block; width: 100%; max-width: 26rem; margin: 0.4rem 0; }
	.body :global(img) { max-width: 100%; height: auto; border-radius: var(--radius); }
	.body :global(code) { font: 0.88em var(--font-mono); padding: 0.15em 0.4em; border-radius: 6px; background: var(--surface); border: 1px solid var(--border); }
	.body :global(pre) { overflow: auto; padding: 1rem 1.1rem; border-radius: var(--radius); background: var(--surface); border: 1px solid var(--border); line-height: 1.55; }
	.body :global(pre code) { padding: 0; border: 0; background: none; font-size: 0.86em; }
	.body :global(blockquote) { padding: 0.1rem 0 0.1rem 1rem; border-left: 3px solid var(--accent); color: var(--muted); }
	.body :global(hr) { border: 0; border-top: 1px solid var(--border); margin: 2em 0; }
	.body :global(table) { border-collapse: collapse; display: block; overflow: auto; }
	.body :global(th), .body :global(td) { padding: 0.45rem 0.8rem; border: 1px solid var(--border); text-align: left; overflow-wrap: normal; }
	.body :global(th) { background: var(--surface); color: var(--text); }
	.body :global(li) { margin: 0.2em 0; }
	.body :global(li.task-item) { list-style: none; margin-left: -1.3rem; }
	.body :global(input.task) { appearance: none; width: 1.05em; height: 1.05em; margin: 0 0.5em 0 0; vertical-align: -0.15em; border: 1.5px solid var(--muted); border-radius: 5px; display: inline-grid; place-content: center; }
	.body :global(input.task:checked) { background: var(--accent); border-color: var(--accent); }
	.body :global(input.task:checked)::after { content: ''; width: 0.3em; height: 0.55em; border: solid var(--on-accent); border-width: 0 2px 2px 0; transform: translateY(-1px) rotate(45deg); }

	@media (max-width: 700px) {
		.back { display: grid; }
		.page { padding: 1.2rem 1.1rem 3rem; }
		/* The way back stays on screen however far down a long note is read. */
		.top { position: sticky; top: 0; z-index: 2; margin: -1.2rem -1.1rem 0.1rem; padding: 0.6rem 1.1rem 0.5rem; background: color-mix(in srgb, var(--bg) 88%, transparent); backdrop-filter: blur(8px); border-bottom: 1px solid var(--border); }
		h1 { font-size: 1.6rem; }
	}
</style>
