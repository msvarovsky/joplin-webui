<script lang="ts" module>
	export type FolderAction = 'note' | 'folder' | 'rename' | 'move' | 'delete';
</script>

<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import { tick } from 'svelte';
	import { app } from '#lib/app.svelte.ts';
	import { prefs } from '#lib/preferences.svelte.ts';
	import type { FolderNode } from '#lib/joplin/tree.ts';
	import { canTakeFolder, drag, endDrag, folderDragType, noteDragType } from '#lib/dnd.svelte.ts';
	import { splitEmoji } from '#lib/joplin/folders.ts';
	import Icon from './Icon.svelte';
	import NotebookIcon from './NotebookIcon.svelte';
	import FolderTree from './FolderTree.svelte';

	let { nodes, selected, onselect, onbrowse, onintonotes, onabove, onaction, onmovenote, onmovefolder, depth = 0 }: {
		nodes: FolderNode[]; selected: string; onselect: (id: string) => void;
		/** Called with the notebook that Up/Down/Home/End just moved to, so it opens without a click. */
		onbrowse: (id: string) => void;
		/** Up on the first notebook: carry on to whatever is above the tree. */
		onabove?: () => void;
		/** Called when Right arrow is pressed on a notebook: focus should go to its first note. */
		onintonotes: (id: string) => void;
		/** Called when an item of a notebook's "…" menu is picked. */
		onaction: (id: string, action: FolderAction) => void;
		/** Called when a note from the list is dropped on a notebook. */
		onmovenote: (noteId: string, folderId: string) => void;
		/** Called when a notebook is dropped on another one. */
		onmovefolder: (folderId: string, parentId: string) => void; depth?: number;
	} = $props();

	// Drag and drop: drag.overFolder is the notebook a note or notebook is currently above (shared by every level of the tree).
	const isNote = (e: DragEvent) => !!e.dataTransfer?.types.includes(noteDragType);
	const isFolder = (e: DragEvent) => !!e.dataTransfer?.types.includes(folderDragType);

	function dragStart(e: DragEvent, id: string, title: string) {
		if (!e.dataTransfer) return;
		e.dataTransfer.setData(folderDragType, id);
		e.dataTransfer.setData('text/plain', title || 'Untitled');
		e.dataTransfer.effectAllowed = 'move';
		drag.folder = id;
	}
	function dragOver(e: DragEvent, id: string) {
		if (editBlocked || !(isNote(e) || (isFolder(e) && canTakeFolder(id, drag.folder)))) return;
		e.preventDefault(); // allows the drop
		e.dataTransfer!.dropEffect = 'move';
		drag.overFolder = id;
	}
	function dragLeave(id: string) {
		// While something is dragged the row's children ignore the pointer (see .dragging), so this only fires on leaving the row itself.
		if (drag.overFolder === id) drag.overFolder = '';
	}
	function drop(e: DragEvent, id: string) {
		drag.overFolder = '';
		const noteId = isNote(e) ? e.dataTransfer!.getData(noteDragType) : '';
		const folderId = isFolder(e) ? e.dataTransfer!.getData(folderDragType) : '';
		if (editBlocked || !(noteId || (folderId && canTakeFolder(id, folderId)))) return;
		e.preventDefault();
		if (noteId) return onmovenote(noteId, id);
		endDrag(); // the moved row is redrawn elsewhere, so its own dragend may never fire
		onmovefolder(folderId, id);
	}

	const collapsed = new SvelteSet<string>();
	const toggle = (id: string) => (collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id));

	// The "…" menu: one at a time, fixed-positioned next to its button so the sidebar's scrolling can't clip it.
	let menu = $state<{ id: string; right: number; top?: number; bottom?: number } | null>(null);
	let menuEl = $state<HTMLElement>();
	const editBlocked = $derived(app.editBlockedReason);
	const deleteBlocked = $derived(app.deleteBlockedReason);

	async function openMenu(id: string, btn: HTMLElement) {
		if (menu?.id === id) return closeMenu();
		const r = btn.getBoundingClientRect();
		const right = window.innerWidth - r.right;
		menu = r.bottom + 175 > window.innerHeight ? { id, right, bottom: window.innerHeight - r.top + 4 } : { id, right, top: r.bottom + 4 };
		await tick();
		menuEl?.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
	}
	function closeMenu(refocus = false) {
		const id = menu?.id;
		menu = null;
		if (refocus && id) document.querySelector<HTMLElement>(`[data-more="${id}"]`)?.focus();
	}
	// Up/Down (and Home/End) move focus between the notebooks that are showing (a collapsed notebook's children aren't
	// in the page, so they're skipped) and open each one as it's reached. Attached to the top level only, so nested lists don't repeat it.
	function browse(e: KeyboardEvent) {
		const target = e.target as HTMLElement;
		// Right arrow or Enter goes from a notebook into its notes (the list shows the notebook first, if it isn't open yet).
		if ((e.key === 'ArrowRight' || e.key === 'Enter') && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && target.matches('.name') && target.dataset.folder) {
			e.preventDefault();
			return onintonotes(target.dataset.folder);
		}
		if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
		const from = e.target as HTMLElement;
		if (from.closest('.menu')) return; // the "…" menu has its own arrow keys
		const current = from.closest('.row')?.querySelector<HTMLElement>('.name');
		if (!current) return;
		const rows = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.row .name')];
		const i = rows.indexOf(current);
		if (e.key === 'ArrowUp' && i === 0 && onabove) {
			e.preventDefault();
			return onabove();
		}
		const to = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1);
		e.preventDefault(); // don't also scroll the sidebar
		const row = rows[Math.min(Math.max(to, 0), rows.length - 1)]; // stops at the first and last notebook
		row.focus();
		row.scrollIntoView({ block: 'nearest' });
		if (row !== current && row.dataset.folder) onbrowse(row.dataset.folder);
	}

	function pick(id: string, action: FolderAction) {
		closeMenu();
		onaction(id, action);
	}
	function menuKey(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			closeMenu(true);
		} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const items = Array.from(menuEl?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? []);
			const i = items.indexOf(document.activeElement as HTMLElement);
			items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
		} else if (e.key === 'Tab') closeMenu();
	}
	function outside(e: PointerEvent) {
		const t = e.target as HTMLElement;
		if (menu && !menuEl?.contains(t) && !t.closest('[data-more]')) closeMenu();
	}
</script>

<svelte:window onpointerdown={outside} onresize={() => closeMenu()} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<ul class:root={depth === 0} class:nested={depth > 0} class:dragging={drag.note || !!drag.folder} onkeydown={depth === 0 ? browse : undefined}>
	{#each nodes as n (n.folder.id)}
		{@const open = !collapsed.has(n.folder.id)}
		<li>
			<div
				class="row" class:sel={selected === n.folder.id} class:menu-open={menu?.id === n.folder.id} class:drop={drag.overFolder === n.folder.id} role="presentation"
				ondragover={(e) => dragOver(e, n.folder.id)} ondragleave={() => dragLeave(n.folder.id)} ondrop={(e) => drop(e, n.folder.id)}
			>
				{#if n.children.length}
					<button class="chev" class:open aria-label="{open ? 'Collapse' : 'Expand'} {n.folder.title}" aria-expanded={open} onclick={() => toggle(n.folder.id)}>
						<Icon name="chevron" size={14} />
					</button>
				{:else}
					<span class="chev spacer"></span>
				{/if}
				<button class="name" class:tinted={prefs.colorNotebooks} style:--h={prefs.colorNotebooks ? app.notebookHues[n.folder.id] : undefined} data-folder={n.folder.id} title={n.folder.title} aria-current={selected === n.folder.id ? 'true' : undefined} onclick={() => onselect(n.folder.id)}
					draggable={editBlocked ? 'false' : 'true'} ondragstart={(e) => dragStart(e, n.folder.id, n.folder.title ?? '')} ondragend={endDrag}>
					<NotebookIcon title={n.folder.title} />
					<span class="title">{splitEmoji(n.folder.title ?? '').name}</span>
					{#if app.counts[n.folder.id]}<span class="count">{app.counts[n.folder.id]}</span>{/if}
				</button>
				<button
					class="more" data-more={n.folder.id} aria-label="Actions for {n.folder.title}" aria-haspopup="menu" aria-expanded={menu?.id === n.folder.id}
					onclick={(e) => openMenu(n.folder.id, e.currentTarget)}
				><Icon name="more" size={16} /></button>
				{#if menu?.id === n.folder.id}
					<div
						class="menu" role="menu" tabindex="-1" aria-label="Notebook actions" bind:this={menuEl} onkeydown={menuKey}
						style:right="{menu.right}px" style:top={menu.top === undefined ? undefined : `${menu.top}px`} style:bottom={menu.bottom === undefined ? undefined : `${menu.bottom}px`}
					>
						<button role="menuitem" disabled={!!editBlocked} title={editBlocked ?? undefined} onclick={() => pick(n.folder.id, 'note')}><Icon name="notePlus" size={15} />New note</button>
						<button role="menuitem" disabled={!!editBlocked} title={editBlocked ?? undefined} onclick={() => pick(n.folder.id, 'folder')}><Icon name="folderPlus" size={15} />New sub-notebook</button>
						<button role="menuitem" disabled={!!editBlocked} title={editBlocked ?? undefined} onclick={() => pick(n.folder.id, 'rename')}><Icon name="pencil" size={15} />Rename notebook</button>
						<button role="menuitem" disabled={!!editBlocked} title={editBlocked ?? undefined} onclick={() => pick(n.folder.id, 'move')}><Icon name="folder" size={15} />Move notebook…</button>
						<hr />
						<button role="menuitem" class="danger" disabled={!!deleteBlocked} title={deleteBlocked ?? undefined} onclick={() => pick(n.folder.id, 'delete')}><Icon name="trash" size={15} />Delete notebook</button>
					</div>
				{/if}
			</div>
			{#if n.children.length && open}
				<FolderTree nodes={n.children} {selected} {onselect} {onbrowse} {onintonotes} {onaction} {onmovenote} {onmovefolder} depth={depth + 1} />
			{/if}
		</li>
	{/each}
</ul>

<style>
	ul { list-style: none; margin: 0; padding: 0; }
	/* Tree connectors: each <li> draws the vertical line in the gutter to its left (stopping at its own row
	   when it's the last sibling) plus a short elbow into its row. The top level's line hangs from the
	   "Notebooks" heading's icon. */
	ul { --gutter: 0.45rem; --line: color-mix(in srgb, var(--muted) 55%, transparent); padding-left: var(--gutter); }
	ul.root { --gutter: 0.3rem; margin-left: calc(0.55rem + 7px); } /* 0.55rem + half the 14px icon: under the Notebooks icon */
	ul.nested { margin-left: 0.55rem; }
	li { position: relative; }
	li::before { content: ''; position: absolute; left: calc(-1 * var(--gutter)); top: 0; bottom: 0; border-left: 1px solid var(--line); }
	li:last-child::before { bottom: auto; height: var(--mid, 0.95rem); }
	ul.root > li:first-child::before { top: -0.4rem; }
	ul.root > li:first-child:last-child::before { height: calc(var(--mid, 0.95rem) + 0.4rem); }
	li::after { content: ''; position: absolute; left: calc(-1 * var(--gutter)); top: var(--mid, 0.95rem); width: var(--gutter); border-top: 1px solid var(--line); }
	.row { display: flex; align-items: center; border-radius: var(--radius-sm); transition: background 0.12s; }
	.row:hover { background: var(--hover); }
	.row.sel { background: var(--accent-soft); color: var(--accent-text); }
	/* While a note or notebook is dragged, only the row itself is a drop target: no enter/leave flicker as the pointer crosses its buttons. */
	ul.dragging .row > :global(*) { pointer-events: none; }
	.row.drop { background: color-mix(in srgb, var(--accent) 22%, transparent); color: var(--accent-text); outline: 2px solid var(--accent); outline-offset: -2px; }
	.row.drop .name :global(svg) { color: var(--accent); }
	.chev { flex: none; width: 1.4rem; height: 1.9rem; display: grid; place-items: center; border: 0; background: none; color: var(--muted); padding: 0; border-radius: var(--radius-sm); }
	.chev :global(svg) { transition: transform 0.15s var(--ease); }
	.chev.open :global(svg) { transform: rotate(90deg); }
	.chev.spacer { cursor: default; }
	.name { flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.5rem; padding: 0.38rem 0.5rem 0.38rem 0.1rem; border: 0; background: none; text-align: left; border-radius: var(--radius-sm); }
	.sel .name { font-weight: 600; }
	.name :global(svg) { flex: none; color: var(--muted); }
	.sel .name :global(svg) { color: var(--accent); }
	/* oklch: equal steps of hue look equally different, unlike hsl, where the greens all look alike. */
	.name.tinted :global(svg) { color: light-dark(oklch(56% 0.17 var(--h)), oklch(78% 0.14 var(--h))); }
	.title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

	.more { display: none; flex: none; place-items: center; width: 1.7rem; height: 1.7rem; margin-right: 0.15rem; padding: 0; border: 0; border-radius: var(--radius-sm); background: none; color: var(--muted); }
	.row:hover .more, .row:focus-within .more, .row.menu-open .more { display: grid; }
	.row:hover .count, .row:focus-within .count, .row.menu-open .count { display: none; }
	.more:hover, .row.menu-open .more { background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); }
	/* No hover on touch screens: the "…" button is always there, so keep the count beside it instead of swapping. */
	@media (hover: none) { .more { display: grid; } .row:hover .count, .row:focus-within .count, .row.menu-open .count { display: inline; } }
	/* The count never shrinks: a long title gives up its own space (and gets the ellipsis) instead. */
	.count { flex: none; margin-left: 0.25rem; font-size: 0.74rem; color: var(--muted); font-variant-numeric: tabular-nums; }

	/* Slightly taller rows on a phone, so a finger hits the right notebook. The connectors' elbow moves down with them. */
	@media (max-width: 700px) {
		li { --mid: 1.15rem; }
		.name { padding-block: 0.55rem; }
		.chev { height: 2.3rem; }
	}

	.menu { position: fixed; z-index: 30; min-width: 12.5rem; padding: 0.3rem; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface-raised); box-shadow: 0 8px 24px rgb(16 24 40 / 0.18); color: var(--text); }
	.menu button { display: flex; align-items: center; gap: 0.6rem; width: 100%; padding: 0.45rem 0.6rem; border: 0; border-radius: var(--radius-sm); background: none; text-align: left; }
	.menu button :global(svg) { color: var(--muted); }
	.menu button:hover:not(:disabled), .menu button:focus-visible { background: var(--hover); outline: none; }
	.menu button:disabled { opacity: 0.45; cursor: not-allowed; }
	.menu .danger, .menu .danger :global(svg) { color: var(--danger); }
	.menu hr { margin: 0.25rem 0; border: 0; border-top: 1px solid var(--border); }
</style>
