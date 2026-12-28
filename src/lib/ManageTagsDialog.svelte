<script lang="ts">
	import { tick } from 'svelte';
	import { app } from '#lib/app.svelte.ts';
	import { deleteTag, renameTag } from '#lib/joplin/edit.ts';
	import { tagHue } from '#lib/joplin/tags.ts';
	import Dialog from './Dialog.svelte';
	import Icon from './Icon.svelte';

	let { open, onclose, ondeleted }: { open: boolean; onclose: () => void; ondeleted: (tagId: string) => void } = $props();

	const formId = $props.id();
	const blocked = $derived(app.editBlockedReason);

	// How many notes carry each tag (the notes that filtering on it would list)
	const counts = $derived(app.tagCounts);

	let renaming = $state(''); // id of the tag being renamed
	let name = $state('');
	let deleting = $state(''); // id of the tag awaiting delete confirmation
	let busy = $state(false);
	let error = $state('');
	let nameEl = $state<HTMLInputElement>();

	// Every time the dialog opens it starts from a clean list.
	$effect(() => {
		if (open) {
			renaming = deleting = error = '';
		}
	});

	async function startRename(id: string, title: string) {
		deleting = error = '';
		renaming = id;
		name = title;
		await tick();
		nameEl?.select();
	}

	async function run(action: () => Promise<void>): Promise<boolean> {
		busy = true;
		error = '';
		try {
			await action();
			await app.reload();
			return true;
		} catch (e) {
			error = (e as Error).message.trim();
			return false;
		} finally {
			busy = false;
		}
	}

	async function rename(e: SubmitEvent) {
		e.preventDefault();
		if (busy || !renaming) return;
		const id = renaming;
		if (await run(async () => void (await renameTag(app.db!, id, name)))) renaming = '';
	}

	async function remove(id: string) {
		if (busy) return;
		if (await run(() => deleteTag(app.db!, id))) {
			deleting = '';
			ondeleted(id);
		}
	}
</script>

<Dialog {open} wide title="Manage tags" onclose={() => !busy && onclose()}>
	{#if app.tags.length}
		<ul>
			{#each app.tags as t (t.id)}
				<li>
					{#if renaming === t.id}
						<form id={formId} onsubmit={rename}>
							<input bind:this={nameEl} bind:value={name} aria-label="New name for tag {t.title}" autocomplete="off" spellcheck="false" disabled={busy} onkeydown={(e) => e.key === 'Escape' && (e.preventDefault(), e.stopPropagation(), (renaming = ''))} />
							<button class="btn primary" type="submit" disabled={busy || !name.trim()}>{busy ? 'Saving…' : 'Save'}</button>
							<button class="btn" type="button" onclick={() => (renaming = '')} disabled={busy}>Cancel</button>
						</form>
					{:else if deleting === t.id}
						<span class="confirm">
							Delete “{t.title}”{counts[t.id] ? ` from ${counts[t.id]} ${counts[t.id] === 1 ? 'note' : 'notes'}` : ''}? The notes stay.
						</span>
						<button class="btn danger" onclick={() => remove(t.id)} disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</button>
						<button class="btn" onclick={() => (deleting = '')} disabled={busy}>Cancel</button>
					{:else}
						<span class="chip" style:--h={app.tagHues[t.id] ?? tagHue(t.title ?? '')}>{t.title}</span>
						<span class="count">{counts[t.id] ?? 0} {(counts[t.id] ?? 0) === 1 ? 'note' : 'notes'}{#if app.tagTrashCounts[t.id]}{' '}({app.tagTrashCounts[t.id]} in Trash){/if}</span>
						<button class="icon-btn" aria-label="Rename tag {t.title}" title={blocked ?? 'Rename'} disabled={!!blocked || busy} onclick={() => startRename(t.id, t.title ?? '')}><Icon name="pencil" size={15} /></button>
						<button class="icon-btn" aria-label="Delete tag {t.title}" title={blocked ?? 'Delete'} disabled={!!blocked || busy} onclick={() => { renaming = error = ''; deleting = t.id; }}><Icon name="trash" size={15} /></button>
					{/if}
				</li>
			{/each}
		</ul>
	{:else}
		<p class="empty">No tags yet. Use the + next to “Tags” to create one.</p>
	{/if}
	{#if error}<p class="err" role="alert">{error}</p>{/if}
	{#snippet actions()}
		<button class="btn" onclick={onclose} disabled={busy}>Close</button>
	{/snippet}
</Dialog>

<style>
	ul { list-style: none; margin: 0.5rem 0 0; padding: 0; max-height: min(26rem, 60dvh); overflow: auto; }
	li { display: flex; align-items: center; gap: 0.5rem; min-height: 2.6rem; padding: 0.3rem 0.4rem; border-radius: var(--radius-sm); }
	li:hover { background: var(--hover); }
	.chip { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0.22rem 0.6rem; border-radius: 6px; background: light-dark(oklch(95% 0.035 var(--h)), oklch(31% 0.06 var(--h))); font-size: 0.8rem; font-weight: 600; color: light-dark(oklch(43% 0.13 var(--h)), oklch(88% 0.08 var(--h))); }
	.count { flex: 1; font-size: 0.78rem; color: var(--muted); white-space: nowrap; }
	.confirm { flex: 1; font-size: 0.88rem; color: var(--text); }
	form { display: flex; flex: 1; min-width: 0; align-items: center; gap: 0.5rem; }
	input { flex: 1; min-width: 0; padding: 0.45rem 0.65rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg); }
	.empty { margin: 0.6rem 0 0; color: var(--muted); }
	.err { margin: 0.6rem 0 0; font-size: 0.85rem; color: var(--danger); }

	.icon-btn { display: grid; place-items: center; width: 1.9rem; height: 1.9rem; padding: 0; border: 0; background: none; border-radius: var(--radius-sm); color: var(--muted); }
	.icon-btn:hover:not(:disabled) { background: var(--active); color: var(--text); }
	.icon-btn:disabled { opacity: 0.45; cursor: not-allowed; }

	.btn { display: inline-flex; align-items: center; justify-content: center; padding: 0.4rem 0.85rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-raised); font-weight: 550; }
	.btn:hover:not(:disabled) { background: var(--hover); }
	.btn:disabled { opacity: 0.5; cursor: default; }
	.btn.primary { background: var(--accent); border-color: transparent; color: var(--on-accent); }
	.btn.primary:hover:not(:disabled) { background: var(--accent); filter: brightness(1.08); }
	.btn.danger { background: var(--danger); border-color: transparent; color: var(--on-accent); }
	.btn.danger:hover:not(:disabled) { background: var(--danger); filter: brightness(1.08); }
</style>
