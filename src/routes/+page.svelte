<script lang="ts">
	import UnlockDialog from '#lib/UnlockDialog.svelte';
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { app, folderPath } from '#lib/app.svelte.ts';
	import { theme } from '#lib/theme.svelte.ts';
	import { prefs } from '#lib/preferences.svelte.ts';
	import { isFullMatch, tagsText } from '#lib/joplin/fuzzy.ts';
	import AppHeader from '#lib/AppHeader.svelte';
	import Sidebar from '#lib/Sidebar.svelte';
	import NoteList from '#lib/NoteList.svelte';
	import NoteView from '#lib/NoteView.svelte';
	import DeleteNotebookDialog from '#lib/DeleteNotebookDialog.svelte';
	import DeleteForeverDialog from '#lib/DeleteForeverDialog.svelte';
	import MoveNoteDialog from '#lib/MoveNoteDialog.svelte';
	import NoteEditor from '#lib/NoteEditor.svelte';
	import { addTagToNote, moveFolder, moveNote, removeTagFromNote, restoreFromTrash, trashNote, restoreNote, type TrashReceipt } from '#lib/joplin/edit.ts';
	import { toast } from '#lib/toast.svelte.ts';
	import Icon from '#lib/Icon.svelte';
	import PaneError from '#lib/PaneError.svelte';
	import { defaultSort, listNotes, loadSort, saveSort, type NoteSort } from '#lib/joplin/queries.ts';
	import RenameNotebookDialog from '#lib/RenameNotebookDialog.svelte';
	import MoveNotebookDialog from '#lib/MoveNotebookDialog.svelte';
	import ConfirmNotebookMoveDialog from '#lib/ConfirmNotebookMoveDialog.svelte';
	import { compareNotebookNames, defaultFolder, folderChoices, lastUsedFolder } from '#lib/joplin/folders.ts';
	import { newItemId } from '#lib/joplin/serializer.ts';
	import type { JoplinItem } from '#lib/joplin/types.ts';

	// The whole view state lives in the URL: ?folder=…&tag=…&q=…&note=…
	const folder = $derived(page.url.searchParams.get('folder') ?? '');
	// ?tag= is a comma-separated list of tag ids: a note must carry one of them. An id prefixed with "-"
	// excludes: a note carrying it is not shown.
	const tagFilter = $derived((page.url.searchParams.get('tag') ?? '').split(',').filter(Boolean));
	const tagIds = $derived(tagFilter.filter((t) => !t.startsWith('-')));
	const notTagIds = $derived(tagFilter.filter((t) => t.startsWith('-')).map((t) => t.slice(1)));
	const withoutTag = (id: string) => tagFilter.filter((t) => t !== id && t !== `-${id}`).join(',');
	const q = $derived(page.url.searchParams.get('q') ?? '');
	const noteId = $derived(page.url.searchParams.get('note') ?? '');
	// ?trash=1 lists the notes in the Trash instead of the live ones.
	const trash = $derived(page.url.searchParams.has('trash'));
	// ?new=1 is an unsaved draft of a new note. Its id is made when the draft opens, so saving twice can't create two notes.
	const isCreating = $derived(page.url.searchParams.has('new'));
	let draftId = $state('');
	$effect(() => {
		if (isCreating && !draftId) draftId = newItemId();
		else if (!isCreating && draftId) draftId = '';
	});

	let ready = $state(false);
	let listed = $state(false);
	let listedFolder = $state<string | null>(null); // the notebook the notes in the list belong to
	// Right arrow on a notebook in the sidebar: once that notebook's notes are showing, focus the one that was open in it.
	let focusFirstIn = $state('');
	// Enter in the search box: once the results for that search are showing, focus the first one.
	let focusFirstResult = $state<string | null>(null);
	let listedQuery = $state('');
	$effect(() => {
		if (focusFirstResult === null || !listed || q !== focusFirstResult || listedQuery !== focusFirstResult) return;
		focusFirstResult = null;
		void tick().then(() => document.querySelector<HTMLElement>('.list a.note')?.focus());
	});
	$effect(() => {
		if (!focusFirstIn || !listed || folder !== focusFirstIn || listedFolder !== focusFirstIn) return;
		focusFirstIn = '';
		const notebook = folder; // this effect only gets here when the open notebook is the one asked for
		focusFirstIn = '';
		void tick().then(() => {
			// The note that's open, else the one last open in this notebook, else the first. Landing on one opens it too.
			const rows = [...document.querySelectorAll<HTMLElement>('a.note')];
			const want = rows.find((a) => a.dataset.id === noteId) ?? rows.find((a) => a.dataset.id === lastNote.get(notebook)) ?? rows[0];
			if (!want) return;
			want.focus();
			if (want.dataset.id !== noteId) nav({ note: want.dataset.id! }, keepView, true);
		});
	});
	// Enter on a note in the list opens it and starts editing as soon as it is showing.
	let editWhenOpen = $state('');
	$effect(() => {
		if (inTrash) editWhenOpen = '';
		if (!editWhenOpen || selected?.id !== editWhenOpen || !noteView) return;
		editWhenOpen = '';
		void tick().then(() => noteView?.edit('body'));
	});
	function editNote(id: string) {
		editWhenOpen = id;
		if (noteId !== id) nav({ note: id }, keepView, true);
	}
	// The last note that was open in each notebook, for coming back to it with the keyboard.
	const lastNote = new Map<string, string>();
	$effect(() => {
		if (selected?.parent_id) lastNote.set(selected.parent_id, selected.id);
	});
	let notes = $state<JoplinItem[]>([]);
	/** With fuzzy search on: the listed notes that only partly match the search (a typo, accents, scattered letters). */
	const partialIds = $derived(prefs.fuzzySearch && listedQuery.trim() ? new Set(notes.filter((n) => !isFullMatch({ title: n.title, body: n.body, tags: tagsText(app.tagsByNote[n.id] ?? []) }, listedQuery, $state.snapshot(prefs.fuzzyOptions))).map((n) => n.id)) : undefined);
	let selected = $state<JoplinItem | null>(null);
	let inTrash = $state(false); // ?note= points at a note that is in the Trash
	let trashedNote = $state<JoplinItem | null>(null);
	let restoring = $state(false);
	async function restore(n: JoplinItem) {
		if (restoring) return;
		restoring = true;
		try {
			await restoreNote(app.db!, n.id);
			await app.reload();
			toast.show(`${quote(n.title)} restored`);
			nav({ note: n.id, folder: n.parent_id ?? '' });
		} catch (e) {
			toast.show((e as Error).message.trim());
		} finally {
			restoring = false;
		}
	}
	let search = $state('');
	let drawerOpen = $state(false);
	let deleting = $state<JoplinItem | null>(null); // the notebook the delete dialog is asking about
	let moving = $state<JoplinItem | null>(null); // the note the move-to-notebook dialog is asking about
	let purging = $state<JoplinItem | null>(null); // the note in the Trash the delete-forever dialog is asking about
	let movingFolder = $state<JoplinItem | null>(null); // the notebook the move-notebook dialog is open for
	let droppingFolder = $state<{ folderId: string; parentId: string } | null>(null); // dragged, waiting for a yes
	let renaming = $state<JoplinItem | null>(null); // the notebook the rename dialog is open for
	// How the list is ordered. Remembered per browser, not per notebook.
	let sort = $state<NoteSort>({ ...defaultSort });
	function setSort(s: NoteSort) {
		sort = s;
		saveSort(s);
	}

	function url(params: Record<string, string>, keep: string[] = []) {
		const u = new URLSearchParams();
		for (const k of keep) {
			const v = page.url.searchParams.get(k);
			if (v) u.set(k, v);
		}
		for (const [k, v] of Object.entries(params)) if (v) u.set(k, v);
		return `/?${u}`;
	}

	function nav(params: Record<string, string>, keep: string[] = [], replace = false) {
		drawerOpen = false;
		void goto(url(params, keep), { reset: false, replace });
	}

	const keepView = ['folder', 'tag', 'q', 'trash'];
	const openNote = (id: string) => nav({ note: id }, keepView);
	const openNew = () => nav({ new: '1' }, ['folder']);

	// A new note can be started before any notebook has arrived (the first sync); only saving it needs one.
	const newBlocked = $derived(app.editBlockedReason);
	// The notebook a new note starts in: the one being viewed, else the one used last, else the first.
	const newFolder = $derived(defaultFolder(folderChoices(Object.values(app.folderById), folderPath), folder, lastUsedFolder()));

	// Live search: debounce typing, replace the history entry so Back isn't flooded.
	let timer: ReturnType<typeof setTimeout>;
	let lastSent = '';
	function onsearch(text: string, immediate: boolean, submit = false, clearTags = false) {
		if (submit) focusFirstResult = text.trim();
		clearTimeout(timer);
		const go = () => {
			lastSent = text.trim();
			// Emptying the search while a note is open keeps that note open, and selects the notebook it is in.
			if (!lastSent && selected && noteId === selected.id) {
				nav({ note: selected.id, folder: selected.parent_id ?? '' }, clearTags ? [] : ['tag'], true);
				return;
			}
			nav({ q: lastSent }, clearTags ? ['folder'] : ['tag'], true); // a search narrows the chosen tags, it doesn't drop them
		};
		if (immediate) go();
		else timer = setTimeout(go, 220);
	}
	// Reflect external changes of ?q= (e.g. clicking a notebook) in the input, but never overwrite what's being typed.
	$effect(() => {
		if (q !== lastSent) search = q;
	});

	onMount(async () => {
		theme.init();
		sort = loadSort();
		if (!(await app.restore())) {
			// Keep where the user was going (e.g. a pasted ?note= link) so sign-in can return there.
			const here = `${location.pathname}${location.search}`;
			return void goto(here === '/' ? '/login' : `/login?next=${encodeURIComponent(here)}`);
		}
		ready = true;
		void app.sync();
	});

	$effect(() => {
		app.version;
		const f = folder, t = tagIds, not = notTagIds, text = q, order = sort, trashed = trash, fuzzy = prefs.fuzzySearch && $state.snapshot(prefs.fuzzyOptions);
		if (!ready || !app.db) return;
		if (t.length || not.length || text) app.tagVersion; // tags only change this list when it is filtered or searched
		let stale = false;
		// Only the notebook's own notes, not those of its sub-notebooks.
		listNotes(app.db, { folderIds: f ? [f] : undefined, tagIds: t, notTagIds: not, text, fuzzy, sort: order, trashed }).then((r) => {
			if (stale) return;
			notes = r;
			listed = true;
			listedFolder = f;
			listedQuery = text;
		});
		return () => (stale = true);
	});

	$effect(() => {
		app.version;
		const id = noteId;
		if (!ready || !app.db || !id) {
			selected = null;
			inTrash = false;
			trashedNote = null;
			return;
		}
		let stale = false;
		app.db.items.get(id).then((n) => {
			if (stale) return;
			inTrash = !!n?.deleted_time;
			trashedNote = n?.deleted_time ? n : null;
			selected = n && !n.deleted_time ? n : null;
		});
		return () => (stale = true);
	});

	const heading = $derived(
		trash ? 'Trash' : q ? `Results for “${q}”` : folder ? (app.folderById[folder]?.title ?? 'Notebook') : 'All notes',
	);
	/** The open notebook's own sub-notebooks, for the list (when switched on). A search or tag filter shows only notes. */
	const subfolders = $derived(
		prefs.listSubnotebooks && folder && !trash && !q && !tagFilter.length
			? Object.values(app.folderById).filter((f) => f.parent_id === folder).sort((a, b) => compareNotebookNames(a.title ?? '', b.title ?? ''))
			: [],
	);
	const empty = $derived(
		trash
			? { title: 'The Trash is empty', text: 'Notes you delete go here until you restore them.' }
		: q
			?{ title: 'No matching notes', text: tagFilter.length ? 'Try different words, or clear the search or a tag.' : 'Try different words or clear the search.' }
			: tagFilter.length > 1 || notTagIds.length
				? { title: 'No notes match these tags', text: 'Change or clear the tag filter to widen the list.' }
			: tagIds.length
				? { title: 'No notes use this tag yet', text: 'A tag can exist without any notes. Open a note and use “Add tag” to put this one on it.' }
				: { title: 'No notes here', text: 'Notes you add in Joplin will show up after a sync.' },
	);

	// Deleting moves things to the Trash. The toast's Undo puts back exactly what that call moved.
	function trashed(what: string, receipt: TrashReceipt, undoTo: Record<string, string>, keep: string[] = []) {
		toast.show(receipt.ids.length ? `${what} moved to the Trash` : `${what} was already in the Trash`, receipt.ids.length ? {
			label: 'Undo',
			run: async () => {
				await restoreFromTrash(app.db!, receipt);
				await app.reload();
				nav(undoTo, keep);
			},
		} : undefined);
	}
	const quote = (t: string | undefined) => `“${(t || 'Untitled').slice(0, 60)}”`;

	// A tag dragged from the sidebar onto a note. The toast's Undo takes it off again.
	async function tagNote(noteId: string, tagId: string) {
		const note = await app.db!.items.get(noteId);
		const tag = app.tags.find((t) => t.id === tagId);
		if (!note || !tag) return toast.show('That note or tag no longer exists.');
		if (app.tagsByNote[noteId]?.some((t) => t.id === tagId)) return toast.show(`${quote(note.title)} already has the tag “${tag.title}”`);
		try {
			await app.showTagChange(await addTagToNote(app.db!, noteId, { id: tagId }));
			toast.show(`Tagged ${quote(note.title)} with “${tag.title}”`, {
				label: 'Undo',
				run: async () => {
					await app.showTagChange(await removeTagFromNote(app.db!, noteId, tagId));
				},
			});
		} catch (e) {
			toast.show((e as Error).message.trim());
		}
	}

	// A note dragged from the list onto a notebook. The toast's Undo moves it back.
	async function moveTo(noteId: string, folderId: string) {
		const note = await app.db!.items.get(noteId);
		const target = app.folderById[folderId];
		try {
			const from = await moveNote(app.db!, noteId, folderId);
			await app.reload();
			if (from === null) return toast.show(`${quote(note?.title)} is already in ${quote(target?.title)}`);
			toast.show(`${quote(note?.title)} moved to ${quote(target?.title)}`, from && app.folderById[from] ? {
				label: 'Undo',
				run: async () => {
					await moveNote(app.db!, noteId, from);
					await app.reload();
				},
			} : undefined);
		} catch (e) {
			toast.show((e as Error).message.trim());
		}
	}

	// A notebook moved into another one ('' = top level). The toast's Undo moves it back.
	async function moveFolderTo(folderId: string, parentId: string) {
		const f = app.folderById[folderId];
		const target = parentId ? app.folderById[parentId] : undefined;
		try {
			const from = await moveFolder(app.db!, folderId, parentId);
			await app.reload();
			if (from === null) return toast.show(`${quote(f?.title)} is already there`);
			toast.show(`${quote(f?.title)} moved ${target ? `into ${quote(target.title)}` : 'to the top level'}`, {
				label: 'Undo',
				run: async () => {
					await moveFolder(app.db!, folderId, from && app.folderById[from] ? from : '');
					await app.reload();
				},
			});
		} catch (e) {
			toast.show((e as Error).message.trim());
		}
	}

	const loadingNote = $derived(!!noteId && (app.syncing || (!app.lastSync && !app.syncError)));
	let noteView = $state<ReturnType<typeof NoteView>>();
	const noteRows = () => [...document.querySelectorAll<HTMLElement>('.list a.note')];
	const focusNoteRow = () => (noteRows().find((a) => a.dataset.id === noteId) ?? noteRows()[0])?.focus();
	const focusView = () => (document.querySelector<HTMLElement>('.view .body') ?? document.querySelector<HTMLElement>('.view'))?.focus();

	async function trashById(id: string) {
		if (!id) return;
		if (app.deleteBlockedReason) return void toast.show(app.deleteBlockedReason);
		const note = await app.db!.items.get(id);
		if (!note || note.type_ !== 1) return;
		if (note.deleted_time) return void (purging = note); // already in the Trash: a dialog asks before deleting for good
		const at = notes.findIndex((n) => n.id === id);
		try {
			const receipt = await trashNote(app.db!, id);
			await app.reload();
			if (noteId === id) nav({}, keepView, true);
			trashed(quote(note.title), receipt, { note: id }, keepView);
			await tick();
			const rows = noteRows();
			rows[Math.min(at, rows.length - 1)]?.focus(); // stay in the list, on the next note
		} catch (e) {
			toast.show((e as Error).message.trim());
		}
	}

	function onKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') drawerOpen = false;
		const el = e.target as HTMLElement;
		// Left arrow on the open note goes back to the list (plain arrow keys, no setting needed).
		if (e.key === 'ArrowLeft' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.defaultPrevented && el.closest('.view') && !el.closest('.editor, input, textarea, [contenteditable]')) {
			e.preventDefault();
			return focusNoteRow();
		}
	}

	// The tags the list is filtered by, shown under its heading, each removable.
	const filterTags = $derived(
		trash ? [] : [...tagIds, ...notTagIds].map((id) => app.tags.find((t) => t.id === id)).filter((t): t is JoplinItem => !!t),
	);
</script>

<svelte:head><title>{selected ? `${selected.title || 'Untitled'} · ` : ''}Joplin WebUI</title></svelte:head>
<svelte:window onkeydown={onKeydown} />

{#if ready}
	<div class="app" class:has-note={!!noteId || isCreating} class:drawer={drawerOpen}>
		<button class="scrim" tabindex="-1" aria-label="Close menu" onclick={() => (drawerOpen = false)}></button>

		<AppHeader bind:search {onsearch} hasTagFilter={tagFilter.length > 0} onmenu={() => (drawerOpen = true)} onnew={openNew} {newBlocked} />

		<Sidebar {folder} activeTags={tagFilter} {q} {trash} onnav={(p, keep, replace) => nav(p, keep, replace)} onclose={() => (drawerOpen = false)} ondeletefolder={(id) => (deleting = app.folderById[id] ?? null)} onrenamefolder={(id) => (renaming = app.folderById[id] ?? null)} onmovefolder={(id) => (movingFolder = app.folderById[id] ?? null)} onmovenote={moveTo} onmovefolderto={(folderId, parentId) => (droppingFolder = { folderId, parentId })} onintonotes={(id) => { focusFirstIn = id; if (folder !== id) nav({ folder: id }, ['tag']); }} ontagdeleted={(id) => (tagIds.includes(id) || notTagIds.includes(id)) && nav({ tag: withoutTag(id) }, ['folder', 'q'])} />

		<svelte:boundary onerror={(e) => console.error('Note list failed to render:', e)}>
			<NoteList
				{notes} {heading} {filterTags} excludedTags={notTagIds} onuntag={(id) => nav({ tag: withoutTag(id) }, ['folder', 'q'])} selectedId={noteId} {sort} onsort={setSort}
				loading={!listed || (app.syncing && notes.length === 0)} searching={!!q} emptyTitle={empty.title} emptyText={empty.text} showNotebook={!folder} draggable={!trash && !app.editBlockedReason} ontag={trash || app.editBlockedReason ? undefined : tagNote}
				href={(id) => url({ note: id }, keepView)} onopen={openNote}
				onmove={trash ? undefined : async (id) => (moving = (await app.db!.items.get(id)) ?? null)} ondelete={trashById}
				onclear={() => nav({}, ['folder', 'q'])} query={q} partial={partialIds} onclearsearch={() => { search = ''; onsearch('', true); }}
				notebook={!trash && !!app.folderById[folder]} {trash} all={!trash && !app.folderById[folder]} folderId={folder} {subfolders} onfolder={(id) => nav({ folder: id }, ['tag'])}
				onup={() => { const parent = app.folderById[folder]?.parent_id; nav(parent && app.folderById[parent] ? { folder: parent } : {}, ['tag']); }}
				onbrowse={(id) => nav({ note: id }, keepView, true)} onedit={editNote} onforward={focusView}
				onback={() => (document.querySelector<HTMLElement>('.side .row.sel .name') ?? document.querySelector<HTMLElement>('.side .row .name'))?.focus()}
			/>
			{#snippet failed(error, reset)}<section class="list-fallback"><PaneError what="the note list" {error} {reset} /></section>{/snippet}
		</svelte:boundary>

		<DeleteNotebookDialog
			folder={deleting} onclose={() => (deleting = null)}
			ondeleted={(f, receipt) => { deleting = null; if (folder === f.id) nav({}); trashed(`Notebook ${quote(f.title)}`, receipt, { folder: f.id }); }}
		/>
		<MoveNoteDialog note={moving} onclose={() => (moving = null)} onmove={moveTo} />
		<DeleteForeverDialog
			note={purging} onclose={() => (purging = null)}
			ondeleted={(n) => { purging = null; if (noteId === n.id) nav({}, keepView, true); toast.show(`${quote(n.title)} deleted permanently`); }}
		/>

		<MoveNotebookDialog folder={movingFolder} onclose={() => (movingFolder = null)} onmove={moveFolderTo} />
		<ConfirmNotebookMoveDialog move={droppingFolder} onclose={() => (droppingFolder = null)} onmove={moveFolderTo} />
		<RenameNotebookDialog folder={renaming} onclose={() => (renaming = null)} onrenamed={() => (renaming = null)} />

		<main class="view" tabindex="-1">
			{#if isCreating}
				{#if newBlocked}
					<div class="placeholder">
						<span class="art"><Icon name="lock" size={30} /></span>
						<strong>Can't create a note right now</strong>
						<p>{newBlocked}</p>
					</div>
				{:else if draftId}
					{#key draftId}
						<svelte:boundary onerror={(e) => console.error('New note failed to render:', e)}>
							<NoteEditor
								note={{ id: draftId, type_: 1 }} isNew folderId={newFolder}
								onexit={() => nav({}, keepView)}
								onsaved={(created) => nav({ folder: created.parent_id ?? '', note: created.id })}
							/>
							{#snippet failed(error, reset)}<PaneError what="the new note" {error} {reset} />{/snippet}
						</svelte:boundary>
					{/key}
				{/if}
			{:else if selected}
				{#key selected.id}
					<svelte:boundary onerror={(e) => console.error('Note failed to render:', e)}>
						<NoteView bind:this={noteView} onexitedit={() => setTimeout(() => void tick().then(focusNoteRow))}
							note={selected} onopen={openNote} onmove={trash ? undefined : () => (moving = selected)} onback={() => nav({}, keepView)} tagHref={(id) => url({ tag: id })}
							ondeleted={(n, receipt) => { nav({}, keepView); trashed(quote(n.title), receipt, { note: n.id }, keepView); }}
						/>
						{#snippet failed(error, reset)}<PaneError what="this note" {error} {reset} />{/snippet}
					</svelte:boundary>
				{/key}
			{:else if trashedNote}
				<div class="trashed">
					<div class="banner">
						<Icon name="trash" size={16} />
						<span>This note is in the Trash.</span>
						<button class="restore" disabled={restoring || !!app.deleteBlockedReason} title={app.deleteBlockedReason ?? 'Restore this note'} onclick={() => restore(trashedNote!)}>{restoring ? 'Restoring…' : 'Restore'}</button>
						<button class="purge" disabled={restoring || !!app.deleteBlockedReason} title={app.deleteBlockedReason ?? 'Delete this note permanently (Delete on the note in the list)'} onclick={() => (purging = trashedNote)}>Delete permanently</button>
					</div>
					<h1>{trashedNote.title || 'Untitled'}</h1>
					<pre>{trashedNote.body}</pre>
				</div>
			{:else}
				<div class="placeholder">
					<span class="art"><Icon name="notes" size={30} /></span>
					<strong>{noteId ? (inTrash ? 'This note is in the Trash' : loadingNote ? 'Loading note…' : 'Note not found') : 'Select a note'}</strong>
					<p>{noteId ? (inTrash ? 'Restore it from the Trash in the Joplin apps.' : loadingNote ? 'Downloading your notes from the server.' : 'It may have been deleted or not synced yet.') : 'Pick something from the list to read it here.'}</p>
				</div>
			{/if}
		</main>
	</div>
{/if}

<UnlockDialog />

<style>
	.app { display: grid; grid-template-columns: 17.5rem 21.5rem minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); height: 100dvh; overflow: hidden; }
	.app > :global(.top) { grid-column: 1 / -1; z-index: 10; }
	.view { min-width: 0; overflow: auto; background: var(--bg); transition: box-shadow 0.12s; }
	.view:focus-within { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 40%, transparent); }
	.list-fallback { min-width: 0; overflow: auto; background: var(--bg); border-right: 1px solid var(--border); }
	.scrim { display: none; }

	.placeholder { display: grid; place-content: center; justify-items: center; height: 100%; padding: 2rem; text-align: center; color: var(--muted); gap: 0.3rem; }
	.placeholder strong { color: var(--text); font-size: 1.05rem; }
	.placeholder p { margin: 0; }
	.trashed { max-width: 48rem; margin: 0 auto; padding: 1.25rem 1.5rem 3rem; }
	.trashed h1 { margin: 1rem 0 0.5rem; font-size: 1.4rem; letter-spacing: -0.015em; }
	.trashed pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; color: var(--text-soft); }
	.banner { display: flex; align-items: center; gap: 0.6rem; padding: 0.55rem 0.75rem; border-radius: var(--radius); background: var(--danger-soft); color: var(--danger); font-size: 0.88rem; }
	.restore { margin-left: auto; padding: 0.3rem 0.8rem; border: 0; border-radius: var(--radius-sm); background: var(--accent); color: var(--on-accent); font-weight: 600; }
	.restore:disabled, .purge:disabled { opacity: 0.5; cursor: not-allowed; }
	.purge { padding: 0.3rem 0.8rem; border: 1px solid currentColor; border-radius: var(--radius-sm); background: transparent; color: var(--danger); font-weight: 600; }
	.purge:hover:not(:disabled) { background: var(--danger); border-color: transparent; color: var(--on-accent); }
	.art { display: grid; place-items: center; width: 4.5rem; height: 4.5rem; margin-bottom: 0.6rem; border-radius: 22px; background: var(--surface); border: 1px solid var(--border); }

	/* Tablet: the sidebar becomes a slide-over drawer. */
	@media (max-width: 1000px) {
		.app { grid-template-columns: 21.5rem minmax(0, 1fr); }
		.app :global(.side) { position: fixed; inset: 0 auto 0 0; z-index: 30; width: min(18rem, 86vw); transform: translateX(-102%); transition: transform 0.22s var(--ease); }
		.drawer :global(.side) { transform: none; box-shadow: var(--shadow); }
		.scrim { display: block; position: fixed; inset: 0; z-index: 20; border: 0; padding: 0; background: rgb(0 0 0 / 0.45); opacity: 0; pointer-events: none; transition: opacity 0.2s; }
		.drawer .scrim { opacity: 1; pointer-events: auto; }
	}

	/* Phone: one pane at a time. */
	@media (max-width: 700px) {
		.app { grid-template-columns: minmax(0, 1fr); }
		.view { display: none; }
		.has-note .view { display: block; }
		.has-note :global(.list) { display: none; }
	}
</style>
