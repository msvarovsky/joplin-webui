<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { app, folderPath } from '#lib/app.svelte.ts';
	import { addAudio, addImage, ConflictError, createNote, saveNote } from '#lib/joplin/edit.ts';
	import * as fmt from '#lib/editor/format.ts';
	import * as rich from '#lib/editor/rich.ts';
	import { folderChoices, rememberFolder } from '#lib/joplin/folders.ts';
	import { htmlToMarkdown } from '#lib/editor/html.ts';
	import { renderMarkdown } from '#lib/render/markdown.ts';
	import { resolveMedia } from '#lib/resources.ts';
	import { prefs } from '#lib/preferences.svelte.ts';
	import { addThumbnails, fetchThumbnail } from '#lib/youtube.ts';
	import type { JoplinItem } from '#lib/joplin/types.ts';
	import { mod } from '#lib/platform.ts';
	import AudioRecorder from './AudioRecorder.svelte';
	import Dialog from './Dialog.svelte';
	import FormatBar, { type FormatAction } from './FormatBar.svelte';
	import Icon from './Icon.svelte';
	import NewNotebookDialog from './NewNotebookDialog.svelte';
	import TagPicker from './TagPicker.svelte';

	// isNew: a draft that doesn't exist on the server yet. `note` then only carries the new note's id;
	// saving creates it in the notebook picked in `folder`, and calls onsaved with the created note.
	// focus: which field an existing note's editor starts in (a click on the title or the body of the viewer picks it).
	let { note, onexit, isNew = false, folderId = '', onsaved, focus = 'body' }: { note: JoplinItem; onexit: () => void; isNew?: boolean; folderId?: string; onsaved?: (created: JoplinItem) => void; focus?: 'title' | 'body' } = $props();

	// The version this edit starts from. Saving compares it with what's on the server.
	const base = untrack(() => ({ title: note.title ?? '', body: note.body ?? '', updated: note.updated_time ?? 0 }));

	let title = $state(base.title);
	let body = $state(base.body);
	let tab = $state<'write' | 'preview'>('preview'); // editing starts in the (editable) preview; Write is the Markdown source
	let saving = $state(false);
	let error = $state('');
	let conflict = $state<ConflictError | null>(null);
	let discardOpen = $state(false);
	let pendingUrl: string | null = null; // where the user was heading when asked about unsaved changes
	let leaving = false; // saved or discarded: nothing left to guard

	let folder = $state(untrack(() => folderId));
	// A draft opened while notebooks are still arriving follows the default one until the user picks.
	const followsDefault = untrack(() => isNew && (app.syncing || !app.lastSync || !folderId));
	let picked = false;
	$effect(() => {
		if (followsDefault && !picked && folderId) folder = folderId;
	});
	const needsFolder = $derived(isNew && !folder);
	const choices = $derived(folderChoices(Object.values(app.folderById), folderPath));
	// A notebook can be created from here, without leaving the unsaved note; the note then goes into it.
	let notebookOpen = $state(false);
	const newNotebook = '__new__';
	function pickNotebook(e: Event & { currentTarget: HTMLSelectElement }) {
		const el = e.currentTarget;
		if (el.value === newNotebook) {
			el.value = folder; // stays on the current notebook unless one gets created
			notebookOpen = true;
		} else {
			picked = true;
			folder = el.value;
		}
	}
	let titleEl = $state<HTMLInputElement>();
	let bodyEl = $state<HTMLTextAreaElement>();
	let previewEl = $state<HTMLElement>();
	const urls: string[] = [];

	const dirty = $derived(isNew ? !!(title.trim() || body.trim()) : title !== base.title || body !== base.body);
	const changedRemotely = $derived((note.updated_time ?? 0) !== base.updated);
	// The preview is editable, so it is rendered once when opened: re-rendering on every keystroke would reset the caret.
	let previewHtml = $state(renderMarkdown(base.body));
	function setTab(t: 'write' | 'preview') {
		if (t === 'preview' && tab !== 'preview') previewHtml = renderMarkdown(body);
		tab = t;
	}

	onMount(() => (isNew || focus === 'title' ? titleEl : (bodyEl ?? previewEl))?.focus());
	onDestroy(() => urls.forEach(URL.revokeObjectURL));

	// ---- formatting toolbar: buttons and shortcuts edit the Markdown in the textarea, so nobody has to type it ----
	let sel = $state({ start: 0, end: 0 });
	let fileEl = $state<HTMLInputElement>();
	let uploading = $state(false);
	let recorderOpen = $state(false); // a recording that isn't in the note yet counts as unsaved work
	const unsaved = $derived(dirty || recorderOpen);
	let richSel = $state(0); // bumped on every caret move in the preview so `active` is recomputed
	const active = $derived.by(() => {
		if (tab === 'preview') {
			richSel;
			return previewEl ? rich.richState(previewEl) : fmt.formatState('', 0, 0);
		}
		return fmt.formatState(body, sel.start, sel.end);
	});
	// While the caret is in a code block, say how to get out of it: right under the block in the preview.
	const codeHint = `${mod}Enter to continue below`;
	let hintTop = $state<number | null>(null);
	$effect(() => {
		richSel;
		const node = previewEl && getSelection()?.anchorNode;
		const pre = node && (node instanceof Element ? node : node.parentElement)?.closest('pre');
		hintTop = pre && previewEl!.contains(pre) ? pre.offsetTop + pre.offsetHeight : null;
	});
	const inSourceCode = $derived(tab === 'write' && !!fmt.codeBlockAt(body, sel.start));
	const syncSel = () => bodyEl && (sel = { start: bodyEl.selectionStart, end: bodyEl.selectionEnd });

	// ---- editing in the preview: what's typed there is turned back into Markdown ----
	const syncFromPreview = () => previewEl && (body = htmlToMarkdown(previewEl));

	// Enter in the title moves on to the note's body (whichever of Code or Preview is showing) instead of doing nothing.
	function onTitleKey(e: KeyboardEvent) {
		if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
		e.preventDefault();
		(bodyEl ?? previewEl)?.focus();
	}
	function onPreviewKey(e: KeyboardEvent) {
		if (e.isComposing || !previewEl) return;
		if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey && rich.tabInTable(previewEl, e.shiftKey)) e.preventDefault();
		else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
			e.preventDefault();
			format('link');
		} else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && rich.exitCodeBlock(previewEl)) {
			e.preventDefault();
			syncFromPreview();
			richSel++;
		}
	}
	// Jira-style shortcuts ("h2. ", "* ", "bq. ", "{{code}} "...) format what was typed. Checked once the text is in, which also
	// covers on-screen keyboards; applied right after the input event, as editing commands can't run inside it.
	function onPreviewInput(e: Event) {
		syncFromPreview();
		if (!(e as InputEvent).inputType?.startsWith('insert')) return;
		queueMicrotask(() => {
			if (!previewEl || !rich.typedShortcut(previewEl)) return;
			syncFromPreview();
			richSel++;
		});
	}
	function onBodyInput(e: Event) {
		syncSel();
		if (!(e as InputEvent).inputType?.startsWith('insert')) return;
		queueMicrotask(() => {
			if (bodyEl) run(fmt.shortcutEdit(bodyEl.value, bodyEl.selectionStart, bodyEl.selectionEnd));
		});
	}
	function onPreviewPaste(e: ClipboardEvent) {
		// Pasted formatting from other pages would bring markup we can't save; paste the text only.
		e.preventDefault();
		const text = e.clipboardData?.getData('text/plain');
		if (text) document.execCommand('insertText', false, text);
	}
	function onPreviewChange(e: Event) {
		if ((e.target as HTMLElement).matches?.('input.task')) syncFromPreview();
	}
	$effect(() => {
		if (tab !== 'preview') return;
		const on = () => richSel++;
		document.addEventListener('selectionchange', on);
		return () => document.removeEventListener('selectionchange', on);
	});

	/** Applies one edit to the textarea as a single undoable step (Ctrl+Z works) and selects what the edit says. */
	function run(edit: fmt.Edit | null) {
		const el = bodyEl;
		if (!edit || !el) return;
		el.focus();
		if (edit.insert || edit.from !== edit.to) {
			el.setSelectionRange(edit.from, edit.to);
			// execCommand keeps the browser's undo history; setRangeText is the fallback if it is refused.
			const done = edit.insert ? document.execCommand('insertText', false, edit.insert) : document.execCommand('delete');
			if (!done) {
				el.setRangeText(edit.insert, edit.from, edit.to, 'end');
				body = el.value;
			}
		}
		el.setSelectionRange(edit.selStart, edit.selEnd);
		syncSel();
	}

	function format(action: FormatAction) {
		if (tab === 'preview') {
			if (!previewEl) return;
			if (action === 'image') fileEl?.click();
			else if (action === 'audio') recorderOpen = true;
			else rich.formatRich(previewEl, action, () => window.prompt('Link address', 'https://')?.trim() || null);
			richSel++;
			return;
		}
		if (!bodyEl) return;
		const { selectionStart: s, selectionEnd: e } = bodyEl;
		if (action === 'bold' || action === 'italic' || action === 'strike' || action === 'code') run(fmt.toggleInline(body, s, e, action));
		else if (action === 'codeBlock') run(fmt.toggleCodeBlock(body, s, e));
		else if (action === 'link') run(fmt.insertLink(body, s, e));
		else if (action === 'table') run(fmt.insertTable(body, s, e));
		else if (action === 'image') fileEl?.click();
		else if (action === 'audio') recorderOpen = true;
		else run(fmt.toggleBlock(body, s, e, action));
	}

	async function onImage(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = ''; // so picking the same file again still fires
		if (!file) return;
		uploading = true;
		error = '';
		try {
			const markdown = await addImage(app.db!, file);
			if (tab === 'preview' && previewEl) {
				const m = markdown.match(/^!\[(.*)\]\(:\/([0-9a-f]{32})\)$/);
				if (m) await insertInPreview(`<img data-resource-id="${m[2]}" alt="${m[1].replace(/"/g, '&quot;')}">`);
				return;
			}
			insertInCode(markdown);
		} catch (err) {
			error = `Couldn't add the image: ${(err as Error).message}`;
		} finally {
			uploading = false;
		}
	}

	const insertInCode = (markdown: string) => run(fmt.insertText(bodyEl?.selectionStart ?? body.length, bodyEl?.selectionEnd ?? body.length, markdown));

	async function insertInPreview(html: string) {
		previewEl!.focus({ preventScroll: true });
		document.execCommand('insertHTML', false, html);
		await resolveMedia(previewEl!, app.db!, (u) => urls.push(u), () => false);
	}

	/** Uploads the recording and links it where the caret is. Throws on failure, so the recorder keeps the recording. */
	async function insertAudio(file: File) {
		const markdown = await addAudio(app.db!, file);
		const m = markdown.match(/^\[(.*)\]\(:\/([0-9a-f]{32})\)$/)!;
		recorderOpen = false;
		if (tab === 'preview' && previewEl) await insertInPreview(`<a href="#" data-joplin-id="${m[2]}">${m[1].replace(/&/g, '&amp;').replace(/</g, '&lt;')}</a>&nbsp;`);
		else insertInCode(markdown);
	}

	function onBodyKey(e: KeyboardEvent) {
		if (e.isComposing) return;
		if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && bodyEl) {
			const edit = fmt.continueList(body, bodyEl.selectionStart, bodyEl.selectionEnd);
			if (edit) {
				e.preventDefault();
				run(edit);
			}
		} else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
			if (e.key === 'Enter' && bodyEl) {
				const edit = fmt.exitCodeBlock(body, bodyEl.selectionStart);
				if (edit) {
					e.preventDefault();
					run(edit);
				}
				return;
			}
			const action = ({ b: 'bold', i: 'italic', k: 'link' } as const)[e.key.toLowerCase() as 'b' | 'i' | 'k'];
			if (action) {
				e.preventDefault();
				format(action);
			}
		}
	}

	$effect(() => {
		previewHtml;
		if (!previewEl) return;
		let cancelled = false;
		queueMicrotask(() => {
			if (!previewEl) return;
			previewEl.querySelectorAll<HTMLInputElement>('input.task').forEach((i) => (i.disabled = false)); // checkboxes are clickable while editing
			return resolveMedia(previewEl, app.db!, (u) => urls.push(u), () => cancelled);
		});
		return () => (cancelled = true);
	});

	const thumbs = new Map<string, string>(); // video id -> attached image, so a retried save doesn't upload again

	async function save(overwrite = false) {
		if (saving || !dirty || recorderOpen || needsFolder) return;
		const bodyNow = body;
		saving = true;
		error = '';
		conflict = null;
		try {
			// A YouTube link added in this edit gets its thumbnail above it.
			const body = !prefs.youtubeThumbnails ? bodyNow : await addThumbnails(base.body, bodyNow, async (id) => {
				let md = thumbs.get(id);
				if (!md) thumbs.set(id, (md = await addImage(app.db!, await fetchThumbnail(id))));
				return md;
			});
			if (isNew) {
				const created = await createNote(app.db!, { id: note.id, parentId: folder, title, body });
				rememberFolder(folder);
				leaving = true;
				await app.reload();
				if (pendingUrl) await goto(pendingUrl);
				else onsaved?.(created);
				return;
			}
			await saveNote(app.db!, note.id, { title, body }, { baseUpdatedTime: base.updated, overwrite });
			leaving = true;
			await app.reload();
			if (pendingUrl) await goto(pendingUrl);
			onexit();
		} catch (e) {
			if (e instanceof ConflictError) conflict = e;
			else {
				error = (e as Error).message;
				pendingUrl = null; // the user stays with the unsaved note
			}
		} finally {
			saving = false;
		}
	}

	/** Gives up on my edits and shows what's on the server instead. */
	async function useServerVersion() {
		const remote = conflict!.remote;
		await app.db!.items.put(remote);
		leaving = true;
		conflict = null;
		await app.reload();
		if (pendingUrl) await goto(pendingUrl);
		onexit();
	}

	// Saving isn't offered when there is nothing it could write: only a recording that isn't in the note yet, or signed out.
	const canSave = $derived(dirty && !recorderOpen && !needsFolder && !!app.session);

	function keepEditing() {
		discardOpen = false;
		conflict = null;
		pendingUrl = null;
	}

	function saveAndLeave() {
		discardOpen = false;
		void save();
	}

	function cancel() {
		if (!unsaved) return onexit();
		pendingUrl = null;
		discardOpen = true;
	}

	function discard() {
		leaving = true;
		discardOpen = false;
		if (pendingUrl) void goto(pendingUrl);
		else onexit();
	}

	// Leaving the note (picking another one, searching, signing out...) with unsaved work asks first.
	beforeNavigate((nav) => {
		if (!unsaved || leaving) return;
		nav.cancel(); // for reloads/closing the tab this makes the browser show its own prompt
		if (nav.willUnload) return;
		pendingUrl = nav.to?.url.href ?? null;
		discardOpen = true;
	});

	function onkeydown(e: KeyboardEvent) {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
			e.preventDefault();
			void save();
		} else if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyI' || e.code === 'KeyR') && !discardOpen && !conflict && !notebookOpen) {
			e.preventDefault();
			if (e.code === 'KeyI') {
				if (!uploading) format('image');
			} else format('audio');
		} else if (e.key === 'Escape' && !discardOpen && !conflict) {
			e.preventDefault(); // else this same Esc also cancels the "Discard?" dialog that cancel() opens, and it closes at once
			cancel();
		}
	}

	const when = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
</script>

<svelte:window {onkeydown} />

<div class="editor">
	<div class="toolbar">
		<div class="tabs" role="tablist" aria-label="Editor mode">
			<button role="tab" aria-selected={tab === 'write'} class:on={tab === 'write'} onclick={() => setTab('write')}><Icon name="codeSlash" size={15} />Code</button>
			<button role="tab" aria-selected={tab === 'preview'} class:on={tab === 'preview'} onclick={() => setTab('preview')}><Icon name="eye" size={15} />Preview</button>
		</div>
		<span class="status" aria-live="polite">{saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'No changes'}</span>
		{#if app.e2ee && !note.encryption_applied}<span class="enc" role="img" aria-label="Not encrypted" title="Not encrypted"><Icon name="lockOpen" size={16} /></span>{/if}
		<button class="btn" title="Cancel (Esc)" onclick={cancel} disabled={saving}>Cancel</button>
		<button class="btn primary" onclick={() => save()} disabled={!dirty || saving || recorderOpen || needsFolder} title={recorderOpen ? 'Insert or discard the recording first' : needsFolder ? 'Choose a notebook first' : `Save (${mod}S)`}>
			{#if saving}<span class="spinner" aria-hidden="true"></span>{:else}<Icon name="check" size={16} />{/if}Save
		</button>
	</div>

	<div class="page">
		{#if error}<p class="msg error" role="alert"><Icon name="alert" size={16} />{error}</p>{/if}
		{#if changedRemotely && !conflict}
			<p class="msg warn" role="status"><Icon name="alert" size={16} />This note was updated on the server while you were editing. You'll be asked how to proceed when you save.</p>
		{/if}

		{#if isNew}
			<div class="field nb">
				<label for="nb-select">Notebook</label>
				<select id="nb-select" class="control" value={folder} onchange={pickNotebook}>
					{#if !folder}<option value="" disabled>{app.syncing ? 'Loading notebooks…' : 'Choose a notebook'}</option>{/if}
					{#each choices as c (c.id)}<option value={c.id}>{c.path}</option>{/each}
					<option value={newNotebook}>＋ New notebook…</option>
				</select>
			</div>
		{/if}

		<input class="title" bind:this={titleEl} bind:value={title} placeholder="Title" aria-label="Title" spellcheck="true" onkeydown={onTitleKey} />

		{#if isNew}
			<p class="hint">Save the note first, then you can add tags to it.</p>
		{:else}
			<TagPicker noteId={note.id} />
		{/if}

		<FormatBar {active} {uploading} recording={recorderOpen} onaction={format} />
		{#if recorderOpen}<AudioRecorder oninsert={insertAudio} onclose={() => (recorderOpen = false)} />{/if}
		<input bind:this={fileEl} type="file" accept="image/*" hidden onchange={onImage} />
		{#if tab === 'write'}
			<textarea
				bind:this={bodyEl} bind:value={body} aria-label="Note body (Markdown)" placeholder="Start writing…" spellcheck="true"
				onkeydown={onBodyKey} onkeyup={syncSel} onpointerup={syncSel} onfocus={syncSel} oninput={onBodyInput} onselect={syncSel}
			></textarea>
			{#if inSourceCode}<p class="codehint source">{codeHint}</p>{/if}
		{:else}
			<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
			<div
				class="preview" bind:this={previewEl} contenteditable="true" role="textbox" aria-multiline="true" aria-label="Note body" tabindex="0" spellcheck="true"
				oninput={onPreviewInput} onchange={onPreviewChange} onkeydown={onPreviewKey} onpaste={onPreviewPaste}
				onfocus={() => document.execCommand('defaultParagraphSeparator', false, 'p')}
			>{@html previewHtml}</div>
			{#if hintTop !== null}<p class="codehint under" style:top="{hintTop}px">{codeHint}</p>{/if}
		{/if}
	</div>
</div>

<NewNotebookDialog open={notebookOpen} onclose={() => (notebookOpen = false)} oncreated={(f) => { picked = true; folder = f.id; notebookOpen = false; }} />

<Dialog open={discardOpen} title={canSave ? 'Save your changes?' : 'Discard your changes?'} onclose={keepEditing}>
	<p>Your edits to this note haven't been saved.</p>
	{#snippet actions()}
		<button class="btn" onclick={keepEditing}>Keep editing</button>
		<button class="btn danger" onclick={discard}>Discard changes</button>
		{#if canSave}<button class="btn primary" onclick={saveAndLeave}>Save</button>{/if}
	{/snippet}
</Dialog>

<Dialog open={!!conflict} title="This note changed on the server" onclose={keepEditing}>
	<p>It was updated {conflict ? when(conflict.remote.updated_time ?? 0) : ''}, from another device or app, after you started editing.</p>
	<p>Overwriting replaces that version with yours. Using theirs throws away your edits.</p>
	{#snippet actions()}
		<button class="btn" onclick={keepEditing}>Keep editing</button>
		<button class="btn" onclick={useServerVersion}>Use their version</button>
		<button class="btn danger" onclick={() => save(true)}>Overwrite with mine</button>
	{/snippet}
</Dialog>

<style>
	.editor { min-height: 100%; display: flex; flex-direction: column; }
	.toolbar { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 0.5rem; padding: 0.55rem 1rem; background: color-mix(in srgb, var(--bg) 88%, transparent); backdrop-filter: blur(8px); border-bottom: 1px solid var(--border); }
	.tabs { display: inline-flex; padding: 3px; gap: 2px; border-radius: var(--radius); background: var(--surface); border: 1px solid var(--border); margin-right: auto; }
	.tabs button { display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.3rem 0.75rem; border: 0; border-radius: 7px; background: none; color: var(--muted); font-weight: 550; }
	.tabs button.on { background: var(--surface-raised); color: var(--text); box-shadow: 0 1px 2px rgb(16 24 40 / 0.1); }
	.status { font-size: 0.8rem; color: var(--muted); margin-right: 0.3rem; }

	.btn { display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; padding: 0.4rem 0.9rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-raised); font-weight: 550; transition: background 0.12s, filter 0.12s; }
	.btn:hover:not(:disabled) { background: var(--hover); }
	.btn:disabled { opacity: 0.5; cursor: default; }
	.btn.primary { background: var(--accent); border-color: transparent; color: var(--on-accent); }
	.btn.primary:hover:not(:disabled) { background: var(--accent); filter: brightness(1.08); }
	.btn.danger { background: var(--danger); border-color: transparent; color: var(--on-accent); }
	.btn.danger:hover:not(:disabled) { background: var(--danger); filter: brightness(1.08); }
	.spinner { width: 0.9rem; height: 0.9rem; border: 2px solid color-mix(in srgb, var(--on-accent) 35%, transparent); border-top-color: var(--on-accent); border-radius: 50%; animation: spin 0.7s linear infinite; }
	@keyframes spin { to { transform: rotate(360deg); } }

	.page { flex: 1; width: 100%; padding: 0.9rem 2rem 3rem; position: relative; display: flex; flex-direction: column; gap: 0.8rem; }
	.msg { display: flex; gap: 0.5rem; align-items: flex-start; margin: 0; padding: 0.6rem 0.8rem; border-radius: var(--radius-sm); font-size: 0.85rem; line-height: 1.4; }
	.msg :global(svg) { margin-top: 0.1rem; }
	.msg.error { background: var(--danger-soft); color: var(--danger); }
	.msg.warn { background: var(--accent-soft); color: var(--accent-text); }

	.title { width: 100%; padding: 0.2rem 0 0.7rem; border: 0; border-bottom: 1px solid var(--border); border-radius: 0; background: none; font-size: 2rem; line-height: 1.2; font-weight: 700; letter-spacing: -0.025em; outline: none; box-shadow: none; }
	.title::placeholder { color: var(--muted); opacity: 0.6; }
	.title:focus { border-bottom-color: var(--accent); }

	textarea { flex: 1; width: 100%; min-height: 50vh; margin-top: 0.4rem; padding: 0; border: 0; background: none; resize: none; outline: none; box-shadow: none; font: 0.95rem/1.7 var(--font-mono); color: var(--text-soft); field-sizing: content; }
	textarea::placeholder { color: var(--muted); opacity: 0.6; }

	.preview { flex: 1; min-height: 50vh; margin-top: 0.4rem; outline: none; font-size: 1.02rem; line-height: 1.75; color: var(--text-soft); overflow-wrap: anywhere; }
	.preview:empty::before { content: 'Start writing…'; color: var(--muted); opacity: 0.6; }
	.preview :global(table) { border-collapse: collapse; margin: 0 0 1em; display: block; overflow: auto; }
	.preview :global(th), .preview :global(td) { min-width: 4rem; padding: 0.35rem 0.7rem; border: 1px solid var(--border); text-align: left; overflow-wrap: normal; }
	.preview :global(th) { background: var(--surface); color: var(--text); }
	.preview :global(h1), .preview :global(h2), .preview :global(h3) { color: var(--text); line-height: 1.3; letter-spacing: -0.015em; margin: 1.6em 0 0.5em; }
	.preview :global(p), .preview :global(ul), .preview :global(ol), .preview :global(pre), .preview :global(blockquote) { margin: 0 0 1em; }
	.preview :global(> :first-child) { margin-top: 0; }
	.preview :global(a) { color: var(--accent-text); }
	.preview :global(audio) { display: block; width: 100%; max-width: 26rem; margin: 0.4rem 0; }
	.preview :global(img) { max-width: 100%; border-radius: var(--radius); }
	.preview :global(code) { font: 0.88em var(--font-mono); padding: 0.15em 0.4em; border-radius: 6px; background: var(--surface); border: 1px solid var(--border); }
	.preview :global(pre) { overflow: auto; padding: 1rem; border-radius: var(--radius); background: var(--surface); border: 1px solid var(--border); }
	.preview :global(pre code) { padding: 0; border: 0; background: none; }
	.preview :global(blockquote) { padding-left: 1rem; border-left: 3px solid var(--accent); color: var(--muted); }
	.preview :global(li.task-item) { list-style: none; margin-left: -1.3rem; }
	.codehint { margin: 0 0 0 1rem; font-style: italic; font-size: 0.72rem; line-height: 1.3; color: var(--muted); pointer-events: none; }
	/* Fits in the block's bottom margin, so nothing moves when it appears. */
	.codehint.under { position: absolute; left: 2rem; }
	.codehint.source { position: sticky; bottom: 0.5rem; align-self: flex-start; }
	@media (pointer: coarse) { .codehint { display: none; } } /* no such keys on a touch screen */
	.hint { color: var(--muted); margin: 0; font-size: 0.85rem; }
	.nb { grid-template-columns: auto minmax(0, 18rem); align-items: center; gap: 0.7rem; }

	@media (max-width: 700px) {
		.toolbar { padding: 0.5rem 0.6rem; gap: 0.35rem; }
		.tabs { min-width: 0; }
		.tabs button { padding: 0.3rem 0.6rem; }
		.tabs :global(svg) { display: none; }
		.btn { padding: 0.4rem 0.7rem; }
		.status { display: none; }
		.page { padding: 1.1rem 1.1rem 3rem; }
		.codehint.under { left: 1.1rem; }
		.title { font-size: 1.6rem; }
	}
	.enc { display: grid; flex: none; color: var(--muted); }
</style>
