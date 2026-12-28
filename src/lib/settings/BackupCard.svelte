<script lang="ts">
	import { createBackup, type Backup } from '#lib/joplin/backup.ts';
	import { app } from '#lib/app.svelte.ts';
	import { readBackup, restoreBackup, restoreTitle, type BackupContents } from '#lib/joplin/restore.ts';
	import Dialog from '#lib/Dialog.svelte';
	import Icon from '#lib/Icon.svelte';

	let busy = $state(false);
	let progress = $state<{ done: number; total: number } | null>(null);
	let result = $state<Backup | null>(null);
	let error = $state('');

	const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

	function save(blob: Blob, fileName: string) {
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = fileName;
		a.click();
		// The download reads the URL after the click returns, so it can't be revoked right away.
		setTimeout(() => URL.revokeObjectURL(url), 60_000);
	}

	let input = $state<HTMLInputElement>();
	/** A file that has been read and is waiting for the user's go-ahead. */
	let pending = $state.raw<{ contents: BackupContents; title: string } | null>(null);
	let restoring = $state(false);
	let restoreProgress = $state<{ done: number; total: number } | null>(null);
	let restored = $state('');
	let restoreError = $state('');

	// Before the first sync it isn't known yet whether the server is encrypted; restore() syncs and then checks.
	const restoreBlocked = $derived(app.e2ee === null && !app.encryptedSkipped ? null : app.editBlockedReason);

	async function pick() {
		const file = input?.files?.[0];
		if (input) input.value = ''; // so that picking the same file again is noticed
		if (!file) return;
		restored = restoreError = '';
		try {
			pending = { contents: await readBackup(file), title: restoreTitle() };
		} catch (e) {
			restoreError = (e as Error).message;
		}
	}

	async function restore() {
		if (!pending || !app.db || restoring) return;
		const { contents, title } = pending;
		restoring = true;
		restoreProgress = null;
		try {
			await app.sync(); // so that tags made elsewhere are reused
			if (app.editBlockedReason) throw new Error(app.syncError ?? app.editBlockedReason);
			await restoreBackup(app.db, contents, title, (done, total) => (restoreProgress = { done, total }));
			await app.sync();
			restored = title;
		} catch (e) {
			restoreError = (e as Error).message;
		} finally {
			restoring = false;
			pending = null;
		}
	}

	async function download() {
		busy = true;
		progress = null;
		result = null;
		error = '';
		try {
			const backup = await createBackup((done, total) => (progress = { done, total }));
			save(backup.blob, backup.fileName);
			result = backup;
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<svelte:window onbeforeunload={(e) => restoring && e.preventDefault()} />

<section class="card" aria-labelledby="backup-h">
	<h2 id="backup-h">Backup</h2>
	<p class="lead">
		Download your notes, notebooks, tags and attachments as one file, including what is in the Trash, or restore such a file
		(Joplin apps can import it too). The file is not encrypted, so keep it somewhere safe.
	</p>
	<div class="actions">
		<button class="btn" onclick={download} disabled={busy}>
			<Icon name="download" size={15} />{busy ? (progress ? `Downloading ${progress.done} / ${progress.total}` : 'Preparing…') : 'Download backup'}
		</button>
		<button class="btn" onclick={() => input?.click()} disabled={restoring || !!restoreBlocked}>Restore from file…</button>
		<input bind:this={input} type="file" accept=".jex" onchange={pick} hidden aria-label="Backup file" />
	</div>
	{#if result}
		<p class="note-msg ok" role="status"><Icon name="check" size={16} />Backup created with {count(result.notes, 'note')} and {count(result.attachments, 'attachment')}.</p>
		{#if result.encrypted}
			<p class="note-msg error" role="alert"><Icon name="alert" size={16} />{count(result.encrypted, 'encrypted item')} left out. Export these from a Joplin app instead.</p>
		{/if}
		{#if result.missingFiles}
			<p class="note-msg error" role="alert"><Icon name="alert" size={16} />{count(result.missingFiles, 'attachment')} had no file on the server. Sync the device that added them, then back up again.</p>
		{/if}
	{:else if error}
		<p class="note-msg error" role="alert"><Icon name="alert" size={16} />Backup failed: {error}</p>
	{/if}
	{#if restoreBlocked}<p class="note-msg info">{restoreBlocked}</p>{/if}
	{#if restored}
		<p class="note-msg ok" role="status"><Icon name="check" size={16} />Restored into the notebook “{restored}”.</p>
	{:else if restoreError}
		<p class="note-msg error" role="alert"><Icon name="alert" size={16} />Restore failed: {restoreError}</p>
	{/if}
</section>

<Dialog open={!!pending} title="Restore this backup?" onclose={() => !restoring && (pending = null)}>
	{#if pending}
		<p>{count(pending.contents.notes, 'note')} and {count(pending.contents.attachments, 'attachment')} will be added in a new notebook, “{pending.title}”. Nothing you have now is changed or replaced.</p>
		{#if pending.contents.encrypted}<p>{count(pending.contents.encrypted, 'encrypted item')} in the file can't be restored here.</p>{/if}
	{/if}
	{#snippet actions()}
		<button class="btn" onclick={() => (pending = null)} disabled={restoring}>Cancel</button>
		<button class="btn primary" onclick={restore} disabled={restoring}>{restoring ? (restoreProgress ? `Uploading ${restoreProgress.done} / ${restoreProgress.total}` : 'Preparing…') : 'Restore'}</button>
	{/snippet}
</Dialog>

<style>
	.note-msg { margin-top: 0.8rem; }
</style>
