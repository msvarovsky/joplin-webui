<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { app } from '#lib/app.svelte.ts';
	import { addTagToNote, createTag, removeTagFromNote } from '#lib/joplin/edit.ts';
	import { tagsForNote } from '#lib/joplin/queries.ts';
	import { findTagByTitle, tagHue } from '#lib/joplin/tags.ts';
	import type { JoplinItem } from '#lib/joplin/types.ts';
	import Icon from './Icon.svelte';

	// With tagHref, a chip links to that tag's notes; without it (in the editor) it's plain text.
	let { noteId, tagHref }: { noteId: string; tagHref?: (id: string) => string } = $props();

	const uid = $props.id();
	let root = $state<HTMLElement>();
	let inputEl = $state<HTMLInputElement>();
	let addBtn = $state<HTMLButtonElement>();

	let noteTags = $state<JoplinItem[]>([]);
	let open = $state(false);
	let query = $state('');
	let active = $state(0);
	let busy = $state(false);
	let error = $state('');

	const blocked = $derived(app.editBlockedReason);

	$effect(() => {
		const id = noteId;
		app.version;
		tagsForNote(app.db!, id).then((t) => (noteTags = t.sort((a, b) => (a.title ?? '').localeCompare(b.title ?? ''))));
	});

	type Option = { kind: 'tag'; tag: JoplinItem } | { kind: 'create'; title: string };

	const options = $derived.by((): Option[] => {
		const q = query.trim().toLowerCase();
		const attached = new Set(noteTags.map((t) => t.id));
		const out: Option[] = app.tags
			.filter((t) => !attached.has(t.id) && (t.title ?? '').toLowerCase().includes(q))
			.map((tag) => ({ kind: 'tag', tag }));
		if (q && !findTagByTitle(app.tags, query)) out.push({ kind: 'create', title: query.trim() });
		return out;
	});
	const alreadyOn = $derived(!!query.trim() && noteTags.some((t) => findTagByTitle([t], query)));

	$effect(() => {
		options; // keep the highlighted row in range as the list changes
		active = Math.min(active, Math.max(options.length - 1, 0));
	});

	async function openPicker() {
		open = true;
		error = '';
		query = '';
		active = 0;
		await tick();
		inputEl?.focus();
	}

	function closePicker(refocus = false) {
		open = false;
		query = '';
		error = '';
		if (refocus) addBtn?.focus();
	}

	async function run(action: () => Promise<void>) {
		busy = true;
		error = '';
		try {
			await action();
			await app.reload();
			return true;
		} catch (e) {
			error = (e as Error).message;
			return false;
		} finally {
			busy = false;
		}
	}

	async function choose(o: Option | undefined) {
		// Enter with nothing highlighted means "use what I typed" (creates it, or reports why it can't be).
		const ok = await run(async () => {
			const tag = o?.kind === 'tag' ? o.tag : await createTag(app.db!, o?.kind === 'create' ? o.title : query);
			await addTagToNote(app.db!, noteId, tag.id);
		});
		if (ok) closePicker(true);
	}

	const remove = (t: JoplinItem) => run(() => removeTagFromNote(app.db!, noteId, t.id));

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			active = options.length ? (active + 1) % options.length : 0;
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			active = options.length ? (active - 1 + options.length) % options.length : 0;
		} else if (e.key === 'Enter') {
			e.preventDefault();
			if (busy) return;
			void choose(options[active]);
		} else if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation(); // don't also cancel an edit in progress
			closePicker(true);
		}
	}

	onMount(() => {
		const away = (e: PointerEvent) => {
			if (open && root && !root.contains(e.target as Node)) closePicker();
		};
		window.addEventListener('pointerdown', away);
		return () => window.removeEventListener('pointerdown', away);
	});
</script>

<div class="tags" bind:this={root}>
	{#each noteTags as t (t.id)}
		<span class="tag" style:--h={app.tagHues[t.id] ?? tagHue(t.title ?? '')}>
			{#if tagHref}
				<a href={tagHref(t.id)}>{t.title}</a>
			{:else}
				<span class="lbl">{t.title}</span>
			{/if}
			{#if !blocked}
				<button class="x" aria-label="Remove tag {t.title}" title="Remove tag" disabled={busy} onclick={() => remove(t)}><Icon name="x" size={12} /></button>
			{/if}
		</span>
	{/each}

	<span class="add">
		<button bind:this={addBtn} class="addbtn" disabled={!!blocked} title={blocked ?? 'Add a tag'} aria-haspopup="listbox" aria-expanded={open} onclick={() => (open ? closePicker() : openPicker())}>
			<Icon name="plus" size={13} />Add tag
		</button>

		{#if open}
			<div class="pop" aria-busy={busy}>
				<div class="field">
				<input
					bind:this={inputEl}
					bind:value={query}
					role="combobox"
					aria-label="Tag name"
					aria-expanded="true"
					aria-controls="{uid}-list"
					aria-activedescendant={options.length ? `${uid}-opt-${active}` : undefined}
					placeholder="Find or create a tag…"
					autocomplete="off"
					spellcheck="false"
					{onkeydown}
				/>
				{#if busy}<span class="spinner" role="status" aria-label="Adding tag…"></span>{/if}
				</div>
				<ul id="{uid}-list" role="listbox" aria-label="Tags">
					{#each options as o, i (o.kind === 'tag' ? o.tag.id : 'create')}
						<!-- pointerdown (not click) so the input keeps focus -->
						<li
							id="{uid}-opt-{i}"
							role="option"
							aria-selected={i === active}
							class:active={i === active}
								class:create={o.kind === 'create'}
							onpointerdown={(e) => { e.preventDefault(); void choose(o); }}
							onmouseenter={() => (active = i)}
						>
							{#if o.kind === 'tag'}<span class="chip" style:--h={app.tagHues[o.tag.id] ?? tagHue(o.tag.title ?? '')}>{o.tag.title}</span>{:else}<Icon name="plus" size={13} />Create “{o.title}”{/if}
						</li>
					{:else}
						<li class="none" role="presentation">
							{alreadyOn ? 'Already on this note.' : app.tags.length ? 'No other tags. Type a name to create one.' : 'No tags yet. Type a name to create one.'}
						</li>
					{/each}
				</ul>
				{#if error}<p class="err" role="alert">{error}</p>{/if}
			</div>
		{/if}
	</span>

	{#if error && !open}<p class="err inline" role="alert">{error}</p>{/if}
</div>

<style>
	.tags { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; }
	.tag { display: inline-flex; align-items: center; border-radius: 6px; background: light-dark(oklch(95% 0.035 var(--h)), oklch(31% 0.06 var(--h))); color: light-dark(oklch(43% 0.13 var(--h)), oklch(88% 0.08 var(--h))); font-weight: 550; font-size: 0.8rem; }
	.tag a, .tag .lbl { display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.15rem 0.35rem 0.15rem 0.6rem; color: inherit; text-decoration: none; }
	.tag a:hover { text-decoration: underline; }
	.x { display: grid; place-items: center; width: 1.25rem; height: 1.25rem; margin-right: 0.2rem; padding: 0; border: 0; border-radius: 4px; background: none; color: inherit; opacity: 0.65; }
	.x:hover:not(:disabled) { opacity: 1; background: color-mix(in srgb, var(--accent) 18%, transparent); }
	.x:disabled { cursor: default; }
	.tag:not(:has(.x)) :is(a, .lbl) { padding-right: 0.6rem; }

	.add { position: relative; }
	.addbtn { display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.15rem 0.65rem; border: 1px dashed var(--border); border-radius: 6px; background: none; color: var(--muted); font-size: 0.8rem; font-weight: 550; transition: color 0.12s, border-color 0.12s; }
	.addbtn:hover:not(:disabled) { color: var(--accent-text); border-color: var(--accent); }
	.addbtn:disabled { opacity: 0.5; cursor: not-allowed; }

	.pop { position: absolute; z-index: 10; top: calc(100% + 6px); left: 0; width: 16rem; padding: 0.4rem; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface-raised); box-shadow: var(--shadow); animation: pop 0.14s var(--ease); }
	@keyframes pop { from { opacity: 0; transform: translateY(-3px); } }
	.field { position: relative; }
	.spinner { position: absolute; top: 50%; right: 0.6rem; width: 0.9rem; height: 0.9rem; margin-top: -0.45rem; border: 2px solid color-mix(in srgb, var(--accent) 30%, transparent); border-top-color: var(--accent); border-radius: 50%; animation: spin 0.7s linear infinite; }
	@keyframes spin { to { transform: rotate(360deg); } }
	.pop input { width: 100%; padding: 0.45rem 2rem 0.45rem 0.6rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg); font-size: 0.88rem; font-weight: 400; color: var(--text); }
	ul { list-style: none; display: flex; flex-wrap: wrap; gap: 0.3rem; margin: 0.35rem 0 0; padding: 0; max-height: min(26rem, 55dvh); overflow: auto; }
	li { display: flex; align-items: center; gap: 0.45rem; max-width: 100%; padding: 0.2rem; border-radius: var(--radius-sm); font-size: 0.86rem; font-weight: 400; color: var(--text); cursor: pointer; }
	li :global(svg) { color: var(--muted); }
	/* The same colours as the tag chips in the sidebar */
	.chip { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0.22rem 0.6rem; border-radius: 6px; background: light-dark(oklch(95% 0.035 var(--h)), oklch(31% 0.06 var(--h))); font-size: 0.8rem; font-weight: 600; color: light-dark(oklch(43% 0.13 var(--h)), oklch(88% 0.08 var(--h))); }
	li.active { background: var(--accent-soft); color: var(--accent-text); }
	li.active :global(svg) { color: var(--accent); }
	li.create, li.none { flex-basis: 100%; padding: 0.4rem 0.55rem; } /* "Create …" and the empty message get a row of their own */
	li.none { color: var(--muted); cursor: default; white-space: normal; }
	.err { margin: 0.4rem 0.2rem 0.1rem; font-size: 0.8rem; font-weight: 400; color: var(--danger); }
	.err.inline { flex-basis: 100%; margin: 0; }
</style>
