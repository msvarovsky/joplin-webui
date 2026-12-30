<script lang="ts">
	import { tick } from 'svelte';
	import { app } from '#lib/app.svelte.ts';
	import { createTag } from '#lib/joplin/edit.ts';
	import { tagHue } from '#lib/joplin/tags.ts';
	import type { JoplinItem } from '#lib/joplin/types.ts';
	import { drag, endDrag, folderDragType, tagDragType } from '#lib/dnd.svelte.ts';
	import FolderTree, { type FolderAction } from './FolderTree.svelte';
	import Icon from './Icon.svelte';
	import UnlockForm from './UnlockForm.svelte';
	import Logo from './Logo.svelte';
	import ManageTagsDialog from './ManageTagsDialog.svelte';
	import NewNotebookDialog from './NewNotebookDialog.svelte';

	let {
		folder, activeTags, q, trash = false, onnav, onclose, ondeletefolder, onrenamefolder, onmovefolder, onmovenote, onmovefolderto, onintonotes, ontagdeleted,
	}: {
		folder: string; activeTags: string[]; q: string; trash?: boolean;
		/** A note from the list was dropped on a notebook. */
		onmovenote: (noteId: string, folderId: string) => void;
		/** A notebook was dropped on another one, or on the heading ('' = top level). */
		onmovefolderto: (folderId: string, parentId: string) => void;
		/** Right arrow was pressed on a notebook: focus should go to its first note. */
		onintonotes: (folderId: string) => void;
		/** A tag was deleted in the "Manage tags" dialog. */
		ontagdeleted: (tagId: string) => void;
		/** `replace`: swap the current history entry instead of adding one (used while arrowing through notebooks). */
		onnav: (params: Record<string, string>, keep?: string[], replace?: boolean) => void;
		onclose: () => void;
		ondeletefolder: (id: string) => void;
		onrenamefolder: (id: string) => void;
		onmovefolder: (id: string) => void;
	} = $props();

	let manageTagsOpen = $state(false);
	let notebookOpen = $state(false);
	let notebookParent = $state(''); // the notebook the "New notebook" dialog opens inside ('' = top level)

	// Items of a notebook's "…" menu
	function folderAction(id: string, action: FolderAction) {
		if (action === 'note') onnav({ new: '1', folder: id });
		else if (action === 'folder') {
			notebookParent = id;
			notebookOpen = true;
		} else if (action === 'rename') onrenamefolder(id);
		else if (action === 'move') onmovefolder(id);
		else ondeletefolder(id);
	}

	// Up from the first notebook goes to "All notes", and Down from "All notes" goes to the first notebook; each opens as it's reached.
	function toAll() {
		document.querySelector<HTMLElement>('.side [data-all]')?.focus();
		onnav({}, ['tag'], true);
	}
	function allKey(e: KeyboardEvent) {
		if (e.key !== 'ArrowDown' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		const first = document.querySelector<HTMLElement>('.side .row .name');
		if (!first?.dataset.folder) return;
		e.preventDefault();
		first.focus();
		onnav({ folder: first.dataset.folder }, ['tag'], true);
	}

	// Each tag can pick notes (a click on its name) or hide them (−); pressing the active one
	// again turns it off. activeTags holds the id for the first state and "-id" for the second.
	const tagState = (id: string) => (activeTags.includes(id) ? 'in' : activeTags.includes(`-${id}`) ? 'out' : 'off');
	function setTag(id: string, state: 'in' | 'out') {
		const rest = activeTags.filter((t) => t !== id && t !== `-${id}`);
		const next = tagState(id) === state ? rest : [...rest, state === 'in' ? id : `-${id}`];
		onnav({ tag: next.join(',') }, ['folder', 'q']); // tags narrow the selected notebook and the search rather than replacing them
	}

	// A notebook can only go to the top level if it isn't there already.
	const toTop = $derived(!!drag.folder && !!app.folderById[drag.folder]?.parent_id);
	function topOver(e: DragEvent) {
		if (!toTop || !e.dataTransfer?.types.includes(folderDragType)) return;
		e.preventDefault(); // allows the drop
		e.dataTransfer.dropEffect = 'move';
		drag.overTop = true;
	}
	function topLeave(e: DragEvent) {
		// Crossing the heading's own children also fires this.
		if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) drag.overTop = false;
	}
	function topDrop(e: DragEvent) {
		const id = toTop ? e.dataTransfer?.getData(folderDragType) : '';
		if (!id) return;
		e.preventDefault();
		endDrag();
		onmovefolderto(id, '');
	}

	// Dragging a tag onto a note in the list attaches it (see NoteList).
	function dragTag(e: DragEvent, tag: JoplinItem) {
		if (blocked || !e.dataTransfer) return e.preventDefault();
		e.dataTransfer.setData(tagDragType, tag.id);
		e.dataTransfer.setData('text/plain', tag.title ?? '');
		e.dataTransfer.effectAllowed = 'copy';
		drag.tag = true;
	}

	// Creating a tag without any notes
	let creating = $state(false);
	let newTag = $state('');
	let tagBusy = $state(false);
	let tagError = $state('');
	let newTagEl = $state<HTMLInputElement>();
	const blocked = $derived(app.editBlockedReason);

	async function startNewTag() {
		creating = true;
		tagError = '';
		newTag = '';
		await tick();
		newTagEl?.focus();
	}
	function stopNewTag() {
		creating = false;
		tagError = '';
		newTag = '';
	}
	async function submitNewTag(e: SubmitEvent) {
		e.preventDefault();
		if (tagBusy) return;
		tagBusy = true;
		tagError = '';
		try {
			const tag = await createTag(app.db!, newTag);
			await app.reload();
			stopNewTag();
			onnav({ tag: tag.id }); // show it: an empty tag is a legitimate thing to have
		} catch (err) {
			tagError = (err as Error).message;
		} finally {
			tagBusy = false;
		}
	}

</script>

<aside class="side" aria-label="Navigation">
	<div class="drawer-head">
		<button class="icon-btn" aria-label="Close menu" title="Close menu (Esc)" onclick={onclose}><Icon name="x" /></button>
		<!-- The header's logo and name, which the open drawer covers. The name makes way when the row is too narrow. -->
		<a class="brand" href="/" aria-label="Joplin WebUI" onclick={onclose}>
			<Logo size={28} />
			<span class="app-name">Joplin WebUI</span>
			<span class="version">{import.meta.env.VITE_APP_VERSION ? `v${import.meta.env.VITE_APP_VERSION}` : 'dev'}</span>
		</a>
	</div>

	<nav class="scroll">
		<button class="item" data-all class:sel={!folder && !q && !trash} onkeydown={allKey} aria-current={!folder && !q && !trash ? 'true' : undefined} onclick={() => onnav({}, ['tag'])}>
			<Icon name="files" size={16} />
			<span class="t">All notes</span>
			<span class="count">{app.totalNotes}</span>
		</button>

		<!-- While a note or notebook is dragged this whole section lights up: it's where it can be dropped. -->
		<div class="zone" class:armed={drag.note || !!drag.folder}>
		<!-- A sub-notebook dropped on the heading moves to the top level. -->
		<div class="h2row" class:drop={drag.overTop} role="presentation" ondragover={topOver} ondragleave={topLeave} ondrop={topDrop}>
			<h2><Icon name="library" size={14} />Notebooks{#if toTop}<span class="to-top">drop for top level</span>{/if}</h2>
			<button class="icon-btn" aria-label="New notebook" title={blocked ?? 'New notebook'} disabled={!!blocked} onclick={() => { notebookParent = ''; notebookOpen = true; }}><Icon name="plus" size={15} /></button>
		</div>
		{#if app.tree.length}
			<FolderTree nodes={app.tree} selected={folder} onselect={(id) => onnav({ folder: id }, ['tag'])} onbrowse={(id) => onnav({ folder: id }, ['tag'], true)} onabove={toAll} onintonotes={onintonotes} onaction={folderAction} {onmovenote} onmovefolder={onmovefolderto} />
		{:else}
			<p class="hint">{app.syncing ? 'Loading…' : 'Nothing here yet.'}</p>
		{/if}
		</div>
		<button class="item trash" class:sel={trash} aria-current={trash ? 'true' : undefined} onclick={() => onnav({ trash: '1' })}>
			<Icon name="trash" size={16} />
			<span class="t">Trash</span>
			<span class="count">{app.trashedNotes}</span>
		</button>

		<div class="h2row">
			<h2><Icon name="tag" size={14} />Tags</h2>
			<span class="acts">
				<button class="icon-btn" aria-label="Manage tags" aria-haspopup="dialog" title="Manage tags" onclick={() => (manageTagsOpen = true)}><Icon name="tagSettings" size={17} /></button>
				<button class="icon-btn" aria-label="New tag" title={blocked ?? 'New tag'} disabled={!!blocked} onclick={startNewTag}><Icon name="plus" size={15} /></button>
			</span>
		</div>
		{#if creating}
			<form class="newtag" aria-busy={tagBusy} onsubmit={submitNewTag}>
				<input
					bind:this={newTagEl}
					bind:value={newTag}
					aria-label="New tag name"
					placeholder="New tag name"
					autocomplete="off"
					spellcheck="false"
					disabled={tagBusy}
					onblur={() => !tagBusy && !newTag.trim() && stopNewTag()}
					onkeydown={(e) => e.key === 'Escape' && (e.stopPropagation(), stopNewTag())}
				/>
				<button class="icon-btn" type="submit" aria-label={tagBusy ? 'Creating tag…' : 'Create tag'} disabled={tagBusy || !newTag.trim()}>{#if tagBusy}<span class="spinner" aria-hidden="true"></span>{:else}<Icon name="check" size={15} />{/if}</button>
			</form>
			{#if tagError}<p class="tagerr" role="alert">{tagError}</p>{/if}
		{/if}
		{#if app.tags.length}
			<div class="tags">
				{#each app.tags as t (t.id)}
					<span class="tagrow" class:sel={tagState(t.id) === 'in'} class:not={tagState(t.id) === 'out'} role="group" aria-label={t.title} style:--h={app.tagHues[t.id] ?? tagHue(t.title ?? '')}>
						<button class="pick out" aria-label="Exclude" title="Hide notes with this tag" aria-pressed={tagState(t.id) === 'out'} onclick={() => setTag(t.id, 'out')}>−</button>
						<button
							class="chip" title="Show notes with this tag" aria-pressed={tagState(t.id) === 'in'} onclick={() => setTag(t.id, 'in')}
							draggable={blocked ? 'false' : 'true'} ondragstart={(e) => dragTag(e, t)} ondragend={endDrag}
						>
							{t.title}
						</button>
					</span>
				{/each}
			</div>
		{/if}
			{#if activeTags.length}
				<button class="clear-tags" title="Show notes regardless of tag" onclick={() => onnav({}, ['folder', 'q'])}><Icon name="x" size={13} />Clear tags{activeTags.length > 1 ? ` (${activeTags.length})` : ''}</button>
			{/if}
			{#if !app.tags.length && !creating}
			<p class="hint">No tags yet.</p>
		{/if}
	</nav>

	<ManageTagsDialog open={manageTagsOpen} onclose={() => (manageTagsOpen = false)} ondeleted={ontagdeleted} />
	<NewNotebookDialog open={notebookOpen} parentId={notebookParent} onclose={() => (notebookOpen = false)} oncreated={(f) => { notebookOpen = false; onnav({ folder: f.id }); }} />

	<footer>
		{#if !app.unlocked && (app.e2ee || app.encryptedSkipped)}
			<UnlockForm />
		{/if}
		{#if app.syncError || app.failed.length || app.encryptedSkipped}
			<div class="alert" role="status">
				<Icon name="alert" size={16} />
				<div>
					{#if app.syncError}<div>Sync failed: {app.syncError}</div>{/if}
					{#if app.failed.length}<div>{app.failed.length} item(s) failed to load</div>{/if}
					{#if app.encryptedSkipped}<div>{app.encryptedSkipped} encrypted item(s) can't be read{app.unlocked ? ' with this password' : ''}.</div>{/if}
				</div>
			</div>
		{/if}
		<div class="account">
			<a class="foot-btn" href="/settings" aria-label="Settings" title="Settings"><Icon name="settings" size={16} /><span>Settings</span></a>
			<button class="foot-btn" aria-label="Sign out" title="Sign out ({app.session?.email})" onclick={() => app.logout()}><Icon name="logout" size={16} /><span>Sign out</span></button>
		</div>
	</footer>
</aside>

<style>
	.side { display: flex; flex-direction: column; min-height: 0; background: var(--surface); border-right: 1px solid var(--border); transition: box-shadow 0.12s; }
	/* The section that has the keyboard focus gets an accent border (the search box does the same in the header) */
	.side:focus-within { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 40%, transparent); }
	/* Only shown when the sidebar is a slide-over drawer: the header's menu button opens it, this closes it. */
	.drawer-head { display: none; grid-template-columns: 2.1rem 1fr 2.1rem; align-items: center; padding: 0.95rem 1.25rem 0.2rem; }
	.drawer-head { container-type: inline-size; }
	.brand { display: flex; align-items: center; gap: 0.45rem; justify-self: center; min-width: 0; color: inherit; text-decoration: none; }
	.brand :global(svg) { flex: none; }
	.app-name { font-weight: 650; white-space: nowrap; letter-spacing: -0.01em; }
	.version { align-self: flex-end; padding-bottom: 0.2rem; font-size: 0.7rem; color: var(--muted); margin-left: -0.15rem; }
	@container (max-width: 15rem) { .app-name, .version { display: none; } }
	/* The close button lands exactly where the header's menu button is: same size, same place. */
	.drawer-head .icon-btn { width: 2.1rem; height: 2.1rem; }

	.scroll { flex: 1; min-height: 0; overflow: auto; padding: 0.6rem 0.6rem 0.8rem; }
	h2 { display: flex; align-items: center; gap: 0.35rem; margin: 1.2rem 0.55rem 0.35rem; font-size: 0.82rem; font-weight: 650; color: var(--muted); }
	.zone { padding-bottom: 0.3rem; border-radius: var(--radius); outline: 2px dashed transparent; outline-offset: 2px; }
	.h2row.drop { border-radius: var(--radius-sm); background: color-mix(in srgb, var(--accent) 22%, transparent); outline: 2px solid var(--accent); outline-offset: -2px; }
	.to-top { margin-left: 0.4rem; font-weight: 400; text-transform: none; letter-spacing: normal; color: var(--accent-text); white-space: nowrap; }
	.zone.armed { background: color-mix(in srgb, var(--accent) 7%, transparent); outline-color: color-mix(in srgb, var(--accent) 60%, transparent); }
	.h2row { display: flex; align-items: center; justify-content: space-between; margin: 1.2rem 0.2rem 0.35rem 0; }
	.h2row h2 { margin: 0 0 0 0.55rem; }
	.newtag .spinner { width: 0.9rem; height: 0.9rem; border: 2px solid color-mix(in srgb, var(--accent) 30%, transparent); border-top-color: var(--accent); border-radius: 50%; animation: spin 0.7s linear infinite; }
	.newtag .icon-btn:disabled:has(.spinner) { opacity: 1; }
	.acts { display: flex; align-items: center; gap: 0.2rem; }
	/* Full width of the sidebar list, under the last tag */
	.clear-tags { display: flex; align-items: center; justify-content: center; gap: 0.35rem; width: 100%; margin-top: 0.7rem; padding: 0.45rem 0.6rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: none; font-size: 0.82rem; font-weight: 600; color: var(--accent-text); transition: background 0.12s, border-color 0.12s; }
	.clear-tags:hover { background: var(--accent-soft); border-color: var(--accent); }
	.newtag { display: flex; align-items: center; gap: 0.3rem; margin: 0 0.4rem 0.5rem; }
	.newtag input { flex: 1; min-width: 0; padding: 0.4rem 0.6rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-raised); font-size: 0.86rem; }
	.tagerr { margin: -0.2rem 0.5rem 0.5rem; font-size: 0.78rem; color: var(--danger); }
	.hint { margin: 0.3rem 0.6rem; color: var(--muted); font-size: 0.85rem; }

	.item { display: flex; align-items: center; gap: 0.55rem; width: 100%; padding: 0.42rem 0.55rem; border: 0; background: none; border-radius: var(--radius-sm); text-align: left; transition: background 0.12s; }
	.item :global(svg) { color: var(--muted); }
	.item:hover { background: var(--hover); }
	.item.sel { background: var(--accent-soft); color: var(--accent-text); font-weight: 600; }
	.item.sel :global(svg) { color: var(--accent); }
	.item.trash { margin-top: 0.3rem; }
	.t { flex: 1; }
	.count { font-size: 0.74rem; color: var(--muted); font-variant-numeric: tabular-nums; }

	.tags { display: flex; flex-wrap: wrap; gap: 0.35rem; padding: 0 0.4rem; }
	/* One label per tag, with − before the name. */
	.tagrow { display: inline-flex; align-items: stretch; max-width: 100%; overflow: hidden; border: 1px solid transparent; border-radius: 6px; background: light-dark(oklch(95% 0.035 var(--h)), oklch(31% 0.06 var(--h))); color: light-dark(oklch(43% 0.13 var(--h)), oklch(88% 0.08 var(--h))); transition: border-color 0.12s; }
	.tagrow:hover { border-color: light-dark(oklch(72% 0.11 var(--h)), oklch(55% 0.1 var(--h))); }
	.tagrow.sel { background: light-dark(oklch(52% 0.17 var(--h)), oklch(78% 0.13 var(--h))); border-color: transparent; color: light-dark(#fff, oklch(25% 0.07 var(--h))); box-shadow: 0 1px 4px light-dark(oklch(35% 0.12 var(--h) / 0.45), oklch(65% 0.14 var(--h) / 0.4)); }
	.tagrow.not { background: none; border-color: var(--danger); color: var(--danger); }
	.chip { display: inline-flex; align-items: center; min-width: 0; padding: 0.22rem 0.55rem; border: 0; background: none; font-size: 0.8rem; font-weight: 600; color: inherit; }
	.tagrow.not .chip { text-decoration: line-through; }
	.pick { flex: none; width: 1.4rem; padding: 0; border: 0; border-right: 1px solid color-mix(in srgb, currentColor 25%, transparent); background: none; color: inherit; font-weight: 700; line-height: 1; }
	.pick:hover { background: color-mix(in srgb, currentColor 15%, transparent); }
	.pick.out[aria-pressed='true'] { background: var(--danger); color: #fff; }
	@media (hover: none) { .pick { width: 2rem; min-height: 2rem; } }

	footer { border-top: 1px solid var(--border); padding: 0.6rem 0.75rem 0.75rem; display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.55rem; }
	.account { display: flex; gap: 0.4rem; }
	.foot-btn { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 0.45rem; height: 2.1rem; padding: 0 0.5rem; border: 0; background: none; border-radius: var(--radius-sm); color: var(--muted); font-size: 0.85rem; text-decoration: none; transition: background 0.12s, color 0.12s; }
	.foot-btn:hover { background: var(--hover); color: var(--text); }
	.alert { display: flex; gap: 0.5rem; padding: 0.55rem 0.65rem; border-radius: var(--radius-sm); background: var(--danger-soft); color: var(--danger); font-size: 0.8rem; line-height: 1.4; }
	.alert :global(svg) { margin-top: 0.1rem; }
	@keyframes spin { to { transform: rotate(360deg); } }

	.icon-btn { display: grid; place-items: center; width: 1.9rem; height: 1.9rem; padding: 0; border: 0; background: none; border-radius: var(--radius-sm); color: var(--muted); transition: background 0.12s, color 0.12s; }
	.icon-btn:hover:not(:disabled) { background: var(--hover); color: var(--text); }
	.icon-btn:disabled { opacity: 0.5; cursor: default; }

	@media (max-width: 1000px) { .drawer-head { display: grid; } }
	@media (max-width: 700px) { .drawer-head { padding: 0.8rem 0.75rem 0.2rem; } }
</style>
