<script lang="ts">
	import { app, folderPath } from '#lib/app.svelte.ts';
	import { prefs } from '#lib/preferences.svelte.ts';
	import { splitEmoji } from '#lib/joplin/folders.ts';
	import NotebookIcon from './NotebookIcon.svelte';
	import NotebookPath from './NotebookPath.svelte';
	import { relativeTime, snippet } from '#lib/format.ts';
	import type { JoplinItem } from '#lib/joplin/types.ts';
	import type { Snippet } from 'svelte';
	import { sortFields, type NoteSort } from '#lib/joplin/queries.ts';
	import { tagHue } from '#lib/joplin/tags.ts';
	import { drag, endDrag, noteDragType, tagDragType } from '#lib/dnd.svelte.ts';
	import Icon from './Icon.svelte';
	import { tick } from 'svelte';

	let { notes, heading, subtitle = '', selectedId, sort, onsort, loading, searching, emptyTitle, emptyText, showNotebook = true, draggable = false, ontag, filterTags = [], excludedTags = [], onuntag, onclear, query = '', partial, onclearsearch, onedit, onbrowse, onback, onforward, href, onopen, actions, onmove, ondelete, notebook = false, trash = false, all = false, folderId = '', subfolders = [], onfolder, onup }: {
		/** Picked "Move to notebook…" / "Delete note" in a note's "…" menu. Leave onmove unset to hide that item. */
		onmove?: (id: string) => void; ondelete?: (id: string) => void;
		notes: JoplinItem[]; heading: string; subtitle?: string; selectedId: string; sort: NoteSort; onsort: (s: NoteSort) => void; loading: boolean; searching: boolean;
		emptyTitle: string; emptyText: string;
		/** Show each note's notebook; pointless when the list is already one notebook's. */
		showNotebook?: boolean;
		/** Notes can be dragged onto a notebook in the sidebar to move them there. */
		draggable?: boolean;
		/** A tag from the sidebar was dropped on a note. Leave unset to refuse tag drops. */
		ontag?: (noteId: string, tagId: string) => void;
		/** The tags the list is filtered by, shown under the heading; each has a button that drops it from the filter. */
		filterTags?: JoplinItem[]; onuntag?: (tagId: string) => void;
		/** Those of filterTags that hide notes instead of picking them. */
		excludedTags?: string[];
		/** Drops every tag from the filter at once. */
		onclear?: () => void;
		/** The search text, shown under the heading with a button that clears it. */
		query?: string; onclearsearch?: () => void;
		/** Ids of the notes that only partly match the search (fuzzy search): marked, and set apart under a divider. */
		partial?: Set<string>;
		/** Enter on a focused note: open it and start editing. */
		onedit?: (id: string) => void;
		/** Called with the note that Up/Down/Home/End just moved to, so it can be shown without a click. */
		onbrowse?: (id: string) => void;
		/** Left arrow on a note: hand focus back to the notebook section. */
		onback?: () => void;
		/** Right arrow on a note: hand focus on to the note view. */
		onforward?: () => void;
		href: (id: string) => string; onopen: (id: string) => void; actions?: Snippet;
		/** The list is one notebook's: its heading is tinted to set it apart from the notes. */
		notebook?: boolean;
		/** The list is the Trash: its heading is tinted like a notebook's. */
		trash?: boolean;
		/** The list is not one notebook's (All notes, or a search through them): tinted too, with that row's icon. */
		all?: boolean;
		/** That notebook, so the heading can wear the same icon and colour as its row in the sidebar. */
		folderId?: string;
		/** Notebooks inside the open one, listed above its notes. */
		subfolders?: JoplinItem[]; onfolder?: (id: string) => void;
		/** Leaves the open notebook for the one it is in (or All notes). */
		onup?: () => void;
	} = $props();

	let sortOpen = $state(false);
	// Closes the sort menu on an outside click or Escape.
	function dismiss(node: HTMLElement) {
		const click = (e: MouseEvent) => { if (!node.contains(e.target as Node)) sortOpen = false; };
		const key = (e: KeyboardEvent) => { if (e.key === 'Escape') sortOpen = false; };
		window.addEventListener('click', click);
		window.addEventListener('keydown', key);
		return { destroy() { window.removeEventListener('click', click); window.removeEventListener('keydown', key); } };
	}

	const when =(n: JoplinItem) => relativeTime(n.user_updated_time || n.updated_time || 0);

	// Up/Down (and Home/End) move focus between the notes and open each one as it's reached.
	function browse(e: KeyboardEvent) {
		// Enter on a focused note starts editing it.
		if (e.key === 'Enter' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.target as HTMLElement).matches('a.note')) {
			e.preventDefault();
			const id = (e.target as HTMLElement).dataset.id;
			if (id) onedit?.(id);
			return;
		}
		// Delete on a focused note moves it to the Trash (in the Trash, asks to delete it for good).
		if (e.key === 'Delete' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.target as HTMLElement).matches('a.note')) {
			e.preventDefault();
			const id = (e.target as HTMLElement).dataset.id;
			if (id) ondelete?.(id);
			return;
		}
		if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
		const from = e.target as HTMLElement;
		if (!from.matches('a.note')) return;
		if (e.key === 'ArrowRight') {
			e.preventDefault();
			return onforward?.(); // on into the note
		}
		if (e.key === 'ArrowLeft') {
			e.preventDefault();
			return onback?.(); // back to the notebooks
		}
		const rows = [...from.parentElement!.querySelectorAll<HTMLElement>('a.note')];
		const i = rows.indexOf(from);
		const to = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1);
		e.preventDefault(); // don't also scroll the list
		const row = rows[Math.min(Math.max(to, 0), rows.length - 1)]; // stops at the first and last note
		row.focus();
		row.scrollIntoView({ block: 'nearest' });
		if (row !== from && row.dataset.id) onbrowse?.(row.dataset.id); // open it on the right as well
	}

	// The "…" menu on each note: one at a time, fixed-positioned next to its button so the list's scrolling can't clip it.
	const editBlocked = $derived(app.editBlockedReason);
	const deleteBlocked = $derived(app.deleteBlockedReason);
	function pickAction(action: 'move' | 'delete') {
		const id = menu?.id;
		closeMenu();
		if (!id) return;
		if (action === 'move') onmove?.(id);
		else ondelete?.(id);
	}
	let menu = $state<{ id: string; right: number; top?: number; bottom?: number } | null>(null);
	let menuEl = $state<HTMLElement>();
	async function openMenu(e: MouseEvent, id: string) {
		e.preventDefault(); // the button sits inside the note's link
		e.stopPropagation();
		if (menu?.id === id) return closeMenu();
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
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

	let dragging = $state('');
	function dragStart(e: DragEvent, n: JoplinItem) {
		if (!e.dataTransfer) return;
		e.dataTransfer.setData(noteDragType, n.id);
		e.dataTransfer.setData('text/plain', n.title || 'Untitled'); // dropped elsewhere it's just the title, not the link
		e.dataTransfer.effectAllowed = 'move';
		dragging = n.id;
		drag.note = true;
	}
	// A moved note leaves this list, so its own dragend may never fire: the window sees the drop and the end too.
	function dragEnd() {
		dragging = '';
		endDrag();
	}

	// A tag dragged from the sidebar onto a note
	const isTag = (e: DragEvent) => !!ontag && !!e.dataTransfer?.types.includes(tagDragType);
	function tagOver(e: DragEvent, id: string) {
		if (!isTag(e)) return;
		e.preventDefault(); // allows the drop
		e.dataTransfer!.dropEffect = 'copy';
		drag.overNote = id;
	}
	function tagLeave(id: string) {
		if (drag.overNote === id) drag.overNote = '';
	}
	function tagDrop(e: DragEvent, id: string) {
		if (!isTag(e)) return;
		e.preventDefault();
		const tagId = e.dataTransfer!.getData(tagDragType);
		drag.overNote = '';
		if (tagId) ontag?.(id, tagId);
	}
</script>

<svelte:window ondragend={dragEnd} ondrop={dragEnd} onpointerdown={outside} onresize={() => closeMenu()} />

<section class="list" aria-label="Notes">
	<header class:notebook={notebook || trash || all} class:tinted={notebook && prefs.colorNotebooks && !splitEmoji(heading).emoji} style:--h={app.notebookHues[folderId]}>
		{#if notebook && onup}<button type="button" class="up" aria-label="Back" title="Back" onclick={onup}><Icon name="levelUp" size={18} /></button>{/if}
		<div class="h">
			<h1>{#if notebook}<NotebookIcon title={heading} />{:else if trash}<Icon name="trash" size={16} />{:else if all}<Icon name="files" size={16} />{/if}{notebook ? splitEmoji(heading).name : heading}</h1>
			<p>{notes.length} {notes.length === 1 ? 'note' : 'notes'}{subtitle ? ` · ${subtitle}` : ''}</p>
		</div>
		<div class="order" use:dismiss>
			<button class="trigger" aria-label="Sort by" aria-haspopup="listbox" aria-expanded={sortOpen} onclick={() => (sortOpen = !sortOpen)}>
				<span>{sortFields.find((f) => f.value === sort.field)?.label}</span>
				<Icon name={sort.reverse ? 'chevronUp' : 'chevronDown'} size={12} />
			</button>
			{#if sortOpen}
				<ul class="menu" role="listbox" aria-label="Sort by">
					<!-- One row per field. Clicking it picks that field; clicking the field already in use flips its direction. -->
					{#each sortFields as f (f.value)}
						{@const on = sort.field === f.value}
						{@const reversed = on && sort.reverse}
						<li role="option" aria-selected={on}>
							<button class:on title={on ? 'Click again to reverse the order' : undefined} onclick={() => { onsort({ field: f.value, reverse: on ? !sort.reverse : false }); }}>
								<span>{f.label}</span>
								<Icon name={reversed ? 'chevronUp' : 'chevronDown'} size={12} />
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
		{#if actions}<div class="acts">{@render actions()}</div>{/if}
	</header>

	{#if query.trim()}
		<div class="filters" role="group" aria-label="Search filter">
			<span class="qtext" title={query}>Search: “{query.trim()}”</span>
			<button class="fclear" title="Show notes regardless of the search" onclick={() => onclearsearch?.()}><Icon name="x" size={13} />Clear search</button>
		</div>
	{/if}

	{#if filterTags.length}
		<div class="filters" role="group" aria-label="Filtered by tags">
			{#each filterTags as t (t.id)}
				<span class="fchip" class:not={excludedTags.includes(t.id)} style:--h={app.tagHues[t.id] ?? tagHue(t.title ?? '')}>
					{#if excludedTags.includes(t.id)}<span>not</span> <s>{t.title}</s>{:else}{t.title}{/if}
					<button aria-label="Remove tag filter {t.title}" title="Remove from filter" onclick={() => onuntag?.(t.id)}><Icon name="x" size={12} /></button>
				</span>
			{/each}
			<button class="fclear" title="Show notes regardless of tag" onclick={() => onclear?.()}><Icon name="x" size={13} />Clear tags{filterTags.length > 1 ? ` (${filterTags.length})` : ''}</button>
		</div>
	{/if}

	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="items" class:tagging={drag.tag} onkeydown={browse}>
		{#if partial && notes.length && partial.size === notes.length}
			<p class="none" role="status">No exact matches</p>
		{/if}
		{#each subfolders as f (f.id)}
			<button type="button" class="subnb" class:tinted={prefs.colorNotebooks} style:--h={app.notebookHues[f.id]} onclick={() => onfolder?.(f.id)}>
				<span class="nbicon"><NotebookIcon title={f.title} size={15} /></span><span class="sname">{splitEmoji(f.title ?? '').name || 'Untitled'}</span><small>{app.counts[f.id] ?? 0}</small><Icon name="chevronRight" size={14} />
			</button>
		{/each}
		{#each notes as n, i (n.id)}
			{@const path = folderPath(n.parent_id)}
			{@const isPartial = !!partial?.has(n.id)}
			{#if isPartial && !(i > 0 && partial?.has(notes[i - 1].id))}
				<div class="sep" role="presentation"><span>Partial matches</span></div>
			{/if}
			<a class="note" class:partial={isPartial} class:sel={n.id === selectedId} class:dragging={dragging === n.id} class:tag-drop={drag.overNote === n.id} data-id={n.id} href={href(n.id)} aria-current={n.id === selectedId ? 'true' : undefined}
				draggable={draggable ? 'true' : 'false'} ondragstart={(e) => (draggable ? dragStart(e, n) : e.preventDefault())} ondragend={dragEnd}
				ondragover={(e) => tagOver(e, n.id)} ondragleave={() => tagLeave(n.id)} ondrop={(e) => tagDrop(e, n.id)}
				onclick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); onopen(n.id); }}>
				<span class="top">
					{#if n.is_todo}<span class="todo" class:done={!!n.todo_completed}><Icon name={n.todo_completed ? 'todoDone' : 'todo'} size={15} /></span>{/if}
					<strong class:done={!!n.is_todo && !!n.todo_completed}>{n.title || (n.encryption_applied ? 'Encrypted note' : 'Untitled')}</strong>
					{#if isPartial}<span class="pill" title="Only partly matches your search: a typo, or letters that are not side by side">Partial</span>{/if}
					<time>{when(n)}</time>
					<button class="more" data-more={n.id} aria-label="Actions for {n.title || 'Untitled'}" aria-haspopup="menu" aria-expanded={menu?.id === n.id} onclick={(e) => openMenu(e, n.id)}><Icon name="more" size={16} /></button>
				</span>
				{#if snippet(n.body ?? '')}<span class="snip">{snippet(n.body ?? '')}</span>{/if}
				<span class="foot">
					{#if showNotebook && path.length}<span class="nb"><NotebookPath id={n.parent_id} size={12} onpick={onfolder} /></span>{/if}
					{#if app.tagsByNote[n.id]?.length}
						<span class="tags">{#each app.tagsByNote[n.id] as t (t.id)}<span class="chip" style:--h={app.tagHues[t.id] ?? tagHue(t.title ?? '')}>{t.title}</span>{/each}</span>
					{/if}
					{#if app.e2ee && !n.encryption_applied}<span class="enc" role="img" aria-label="Not encrypted" title="Not encrypted"><Icon name="lockOpen" size={13} /></span>{/if}
				</span>
			</a>
		{:else}
			{#if loading}
				{#each { length: 6 } as _, i (i)}
					<div class="skel" aria-hidden="true"><i style:width="{55 + ((i * 17) % 35)}%"></i><i style:width="90%"></i><i style:width="40%"></i></div>
				{/each}
			{:else}
				<div class="empty">
					<span class="art"><Icon name={searching ? 'search' : 'notes'} size={26} /></span>
					<strong>{emptyTitle}</strong>
					<p>{emptyText}</p>
				</div>
			{/if}
		{/each}
	</div>
	{#if menu}
		<div
			class="nmenu" role="menu" tabindex="-1" aria-label="Note actions" bind:this={menuEl} onkeydown={menuKey}
			style:right="{menu.right}px" style:top={menu.top === undefined ? undefined : `${menu.top}px`} style:bottom={menu.bottom === undefined ? undefined : `${menu.bottom}px`}
		>
			{#if onmove}
				<button role="menuitem" disabled={!!editBlocked} title={editBlocked ?? undefined} onclick={() => pickAction('move')}><Icon name="folder" size={15} />Move to notebook…</button>
			{/if}
			<button role="menuitem" class="danger" disabled={!!deleteBlocked} title={deleteBlocked ?? 'Delete note (Delete key on the note)'} onclick={() => pickAction('delete')}><Icon name="trash" size={15} />Delete note</button>
		</div>
	{/if}
</section>

<style>
	.list { display: flex; flex-direction: column; min-height: 0; background: var(--bg); border-right: 1px solid var(--border); transition: box-shadow 0.12s; }
	.list:focus-within { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 40%, transparent); }
	header { display: flex; align-items: center; gap: 0.5rem; padding: 0.95rem 1rem 0.7rem; border-bottom: 1px solid var(--border); }
	.nbicon { display: grid; flex: none; }
	.subnb .nbicon :global(svg) { color: var(--muted); }
	.subnb.tinted .nbicon :global(svg) { color: light-dark(oklch(56% 0.17 var(--h)), oklch(78% 0.14 var(--h))); }
	header.notebook { background: var(--accent-soft); }
	header.notebook h1 { display: flex; align-items: center; gap: 0.45rem; color: var(--text); }
	header.notebook h1 :global(svg) { flex: none; color: var(--accent); }
	header.notebook.tinted { background: light-dark(oklch(95% 0.035 var(--h)), oklch(31% 0.06 var(--h))); }
	header.notebook.tinted h1 :global(svg) { color: light-dark(oklch(56% 0.17 var(--h)), oklch(78% 0.14 var(--h))); }
	.subnb { flex: none; display: flex; align-items: center; gap: 0.55rem; min-height: 2.5rem; padding: 0.4rem 0.75rem; border: 1px solid var(--border); border-radius: var(--radius); background: none; color: inherit; font: inherit; font-weight: 600; text-align: left; }
	.subnb:hover { background: var(--hover); }
	.subnb .sname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.subnb small { flex: none; font-size: 0.74rem; font-weight: 400; color: var(--muted); font-variant-numeric: tabular-nums; }
	.subnb :global(svg) { flex: none; color: var(--muted); }
	.up { flex: none; display: grid; place-items: center; width: 2.1rem; height: 2.1rem; padding: 0; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-raised); color: var(--accent-text); }
	.up:hover { background: var(--hover); }
	.h { min-width: 0; }
	h1 { margin: 0; font-size: 1.1rem; font-weight: 650; letter-spacing: -0.015em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	header p { margin: 0; font-size: 0.78rem; color: var(--muted); }
	.order { position: relative; margin-left: auto; flex: none; font-size: 0.82rem; }
	.trigger, .menu button { display: flex; align-items: center; justify-content: space-between; gap: 0.4rem; border: 0; background: none; color: var(--text-soft); font: inherit; transition: background 0.12s, color 0.12s; }
	.trigger { width: 100%; }
	.trigger { padding: 0.3rem 0.55rem 0.3rem 0.7rem; border-radius: 99px; color: var(--muted); }
	.trigger:hover, .trigger[aria-expanded='true'] { background: var(--hover); color: var(--text); }
	.menu { position: absolute; z-index: 10; top: calc(100% + 6px); right: 0; min-width: 9.5rem; margin: 0; padding: 0.3rem; list-style: none; background: var(--surface-raised); border: 1px solid var(--border); border-radius: calc(var(--radius) + 2px); box-shadow: 0 10px 30px rgb(0 0 0 / 0.18), 0 2px 6px rgb(0 0 0 / 0.08); }
	.menu button { width: 100%; padding: 0.45rem 0.65rem; border-radius: var(--radius-sm); }
	.menu button:hover { background: var(--hover); color: var(--text); }
	.menu button.on { background: var(--accent-soft); color: var(--accent-text); font-weight: 600; }
	.acts { display: flex; gap: 0.15rem; }

	.filters { display: flex; flex-wrap: wrap; gap: 0.35rem; padding: 0.55rem 1rem; border-bottom: 1px solid var(--border); }
	.fchip { display: inline-flex; align-items: center; gap: 0.15rem; padding: 0.15rem 0.2rem 0.15rem 0.6rem; border-radius: 6px; background: light-dark(oklch(52% 0.17 var(--h)), oklch(78% 0.13 var(--h))); font-size: 0.8rem; font-weight: 600; color: light-dark(#fff, oklch(25% 0.07 var(--h))); }
	.qtext { flex: 0 1 auto; align-self: center; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; font-size: 0.8rem; font-weight: 600; color: var(--text-soft); }
	.fchip.not { gap: 0.3rem; background: none; color: var(--danger); box-shadow: inset 0 0 0 1px var(--danger); }
	.fchip button { display: grid; place-items: center; width: 1.3rem; height: 1.3rem; padding: 0; border: 0; border-radius: 4px; background: none; color: inherit; opacity: 0.8; }
	/* Same design as the sidebar's "Clear tags" button, as tall as the tag chips and filling the rest of their row
	   (it drops to its own full-width row when the chips leave no room for it). */
	.fclear { display: flex; flex: 1 1 8rem; align-items: center; justify-content: center; gap: 0.35rem; min-height: 1.6rem; padding: 0 0.6rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: none; font-size: 0.8rem; font-weight: 600; color: var(--accent-text); transition: background 0.12s, border-color 0.12s; }
	.fclear:hover { background: var(--accent-soft); border-color: var(--accent); }
	.fchip button:hover { opacity: 1; background: color-mix(in srgb, currentColor 22%, transparent); }

	.items { flex: 1; min-height: 0; overflow: auto; padding: 0.4rem; display: flex; flex-direction: column; gap: 2px; }
	.note { position: relative; display: grid; gap: 0.2rem; padding: 0.65rem 0.75rem; border-radius: var(--radius); color: inherit; text-decoration: none; transition: background 0.12s; }
	.note:nth-child(even) { background: color-mix(in srgb, var(--text) 4.5%, transparent); }
	.note:hover { background: var(--hover); }
	.sep { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: 0.1rem 0.6rem; margin: 0.5rem 0.2rem 0.15rem; padding-top: 0.55rem; border-top: 1px solid var(--accent); font-size: 0.75rem; text-align: center; color: var(--accent-text); }
	.none { margin: 0.4rem 0.2rem 0; padding: 0.6rem 0; text-align: center; font-size: 0.85rem; font-weight: 600; color: var(--text-soft); }
	.sep span { font-weight: 650; text-transform: uppercase; letter-spacing: 0.04em; }
	.pill { flex: none; align-self: center; padding: 0 0.4rem; border: 1px solid var(--border); border-radius: 99px; font-size: 0.68rem; font-weight: 600; line-height: 1.5; color: var(--muted); }
	.note.partial strong { font-weight: 500; }
	.note.sel { background: var(--accent-soft); }
	.note.dragging { opacity: 0.5; }
	/* While a tag is dragged only the row itself is a drop target: no enter/leave flicker over its text. */
	.tagging .note > :global(*) { pointer-events: none; }
	/* ...and every note in the list shows it can take the tag. */
	.tagging .note { background: color-mix(in srgb, var(--accent) 7%, transparent); outline: 2px dashed color-mix(in srgb, var(--accent) 55%, transparent); outline-offset: -2px; }
	.tagging .note.tag-drop { background: color-mix(in srgb, var(--accent) 22%, transparent); outline: 2px solid var(--accent); }
	.top { display: flex; align-items: baseline; gap: 0.5rem; min-width: 0; }
	.top strong { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.top strong.done { text-decoration: line-through; color: var(--muted); }
	.todo { align-self: center; display: inline-grid; color: var(--muted); }
	.todo.done { color: var(--success); }
	/* Notebook and tags share the last line; it only wraps when the tags don't fit. */
	.foot { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25rem 0.5rem; min-width: 0; }
	time { flex: none; font-size: 0.74rem; color: var(--muted); }
	/* The "…" sits right under the date, shown while the row is hovered, focused or its menu is open. */
	.more { position: absolute; top: 1.85rem; right: 0.55rem; display: none; place-items: center; width: 1.6rem; height: 1.6rem; padding: 0; border: 0; border-radius: var(--radius-sm); background: none; color: var(--muted); }
	.note:hover .more, .note:focus-within .more, .more[aria-expanded='true'] { display: grid; }
	.more:hover, .more[aria-expanded='true'] { background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); }
	@media (hover: none) { .more { display: grid; } }
	.nmenu { position: fixed; z-index: 30; min-width: 12.5rem; padding: 0.3rem; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface-raised); box-shadow: 0 8px 24px rgb(16 24 40 / 0.18); color: var(--text); }
	.nmenu button { display: flex; align-items: center; gap: 0.6rem; width: 100%; padding: 0.45rem 0.6rem; border: 0; border-radius: var(--radius-sm); background: none; font: inherit; text-align: left; color: inherit; }
	.nmenu button :global(svg) { color: var(--muted); }
	.nmenu button:hover:not(:disabled), .nmenu button:focus-visible { background: var(--hover); outline: none; }
	.nmenu button:disabled { opacity: 0.45; cursor: not-allowed; }
	.nmenu .danger, .nmenu .danger :global(svg) { color: var(--danger); }
	.snip { font-size: 0.84rem; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
	.sel .snip { color: var(--text-soft); }
	.nb { display: inline-flex; align-items: center; gap: 0.3rem; font-size: 0.74rem; color: var(--muted); min-width: 0; max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }

	/* Tags sit at the right end of the line. */
	/* Without a snippet the "…" lands on the last line: move the tags out from under it. */
	.note:hover .top + .foot, .note:focus-within .top + .foot { padding-right: 1.8rem; }
	@media (hover: none) { .top + .foot { padding-right: 1.8rem; } }
	.tags { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0.25rem; margin-left: auto; min-width: 0; }
	.enc { flex: none; margin-left: auto; display: inline-grid; color: var(--muted); }
	.tags + .enc { margin-left: 0; }
	.chip { padding: 0.05rem 0.45rem; border-radius: 5px; background: light-dark(oklch(95% 0.035 var(--h)), oklch(31% 0.06 var(--h))); font-size: 0.72rem; font-weight: 600; color: light-dark(oklch(43% 0.13 var(--h)), oklch(88% 0.08 var(--h))); }

	.skel { display: grid; gap: 0.5rem; padding: 0.8rem 0.75rem; }
	.skel i { display: block; height: 0.7rem; border-radius: 6px; background: linear-gradient(90deg, var(--hover), var(--active), var(--hover)); background-size: 200% 100%; animation: shimmer 1.4s linear infinite; }
	@keyframes shimmer { to { background-position: -200% 0; } }

	.empty { display: grid; justify-items: center; gap: 0.3rem; margin: 3rem 1rem; text-align: center; color: var(--muted); }
	.empty strong { color: var(--text); }
	.empty p { margin: 0; font-size: 0.85rem; max-width: 18rem; }
	.art { display: grid; place-items: center; width: 3.4rem; height: 3.4rem; margin-bottom: 0.4rem; border-radius: 50%; background: var(--surface); }

</style>
