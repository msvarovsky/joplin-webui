<script lang="ts">
	import { app } from '#lib/app.svelte.ts';
	import Icon from '#lib/Icon.svelte';
	import PasswordInput from '#lib/PasswordInput.svelte';
	import UnlockForm from '#lib/UnlockForm.svelte';
	import { createBackup } from '#lib/joplin/backup.ts';
	import { decryptExisting, disableEncryption, enableEncryption, encryptExisting } from '#lib/joplin/enable.ts';
	import { allOfType } from '#lib/joplin/queries.ts';
	import { ModelType } from '#lib/joplin/types.ts';

	/** Which password protects the key: the sign-in one, or one defined here. */
	let mode = $state<'signin' | 'own'>('signin');
	/** The sign-in password is only asked for when the page was reloaded since signing in. */
	let password = $state('');
	let ownPassword = $state('');
	let again = $state('');
	const missing = $derived(mode === 'own' ? !ownPassword || !again : !app.knowsSignInPassword && !password);
	let understood = $state(false);
	let busy = $state('');
	let error = $state('');
	let done = $state('');
	/** Items this browser knows to be stored readable although encryption is on. */
	let readable = $state(0);
	/** Items still stored encrypted although encryption is off (an interrupted switching off). */
	let leftover = $state(0);
	let understoodOff = $state(false);

	$effect(() => {
		app.version;
		const db = app.db;
		const on = app.e2ee;
		if (!db || on === null || !app.unlocked) return void (readable = leftover = 0);
		Promise.all([ModelType.Note, ModelType.Folder, ModelType.Resource, ModelType.Tag, ModelType.NoteTag].map((t) => allOfType(db, t))).then((lists) => {
			const own = lists.flat().filter((i) => !i.share_id && !Number(i.is_shared));
			readable = on ? own.filter((i) => !i.encryption_applied).length : 0;
			leftover = on ? 0 : own.filter((i) => i.encryption_applied).length;
		});
	});

	function save(blob: Blob, name: string) {
		const a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = name;
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
	}

	async function encryptRest() {
		busy = 'Encrypting…';
		const r = await encryptExisting((n, total) => (busy = `Encrypting ${n} / ${total}`));
		await refresh();
		done = `${r.encrypted} item(s) encrypted.` + (r.shared ? ` ${r.shared} in shared notebooks left as they were.` : '');
	}

	/** Syncs, so that the local copy matches what was just uploaded. */
	async function refresh() {
		while (app.syncing) await new Promise((res) => setTimeout(res, 100));
		await app.sync();
	}

	async function decryptRest() {
		busy = 'Decrypting…';
		const r = await decryptExisting((n, total) => (busy = `Decrypting ${n} / ${total}`));
		await refresh();
		done = `${r.decrypted} item(s) decrypted.` + (r.unreadable ? ` ${r.unreadable} couldn't be read and stay encrypted.` : '');
	}

	async function backupFirst() {
		busy = 'Downloading a backup first…';
		const backup = await createBackup();
		save(backup.blob, backup.fileName);
	}

	function switchOff(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		run(async () => {
			await backupFirst();
			busy = 'Switching off…';
			await disableEncryption();
			understoodOff = false;
			await decryptRest();
		});
	}

	async function run(work: () => Promise<void>) {
		error = done = '';
		try {
			await work();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = '';
		}
	}

	function switchOn(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		const own = mode === 'own';
		if (own && ownPassword !== again) return void (error = 'The passwords do not match.');
		run(async () => {
			busy = 'Checking the password…';
			const secret = own ? ownPassword : await app.confirmSignInPassword(password);
			await backupFirst();
			busy = 'Creating the key…';
			await enableEncryption(secret);
			await app.unlock(secret);
			password = ownPassword = again = '';
			await encryptRest();
		});
	}
</script>

<svelte:window onbeforeunload={(e) => busy && e.preventDefault()} />

<section class="card" aria-labelledby="e2ee-h">
	<h2 id="e2ee-h">Encryption</h2>
	{#if app.e2ee === null}
		<p class="lead">Sync first to see whether the server is encrypted.</p>
	{:else if !app.e2ee}
		<p class="lead">
			Encrypt everything on the server. A backup is downloaded first. Your Joplin apps will ask for the encryption
			password. Don't edit notes elsewhere while this runs.
		</p>
		<form onsubmit={switchOn}>
			<fieldset class="mode" disabled={!!busy}>
				<legend>Encryption password</legend>
				<label class:on={mode === 'signin'}><input type="radio" bind:group={mode} value="signin" />Same as sign-in</label>
				<label class:on={mode === 'own'}><input type="radio" bind:group={mode} value="own" />A new one</label>
			</fieldset>
			{#if mode === 'own'}
				<label for="e2ee-new">New encryption password</label>
				<PasswordInput id="e2ee-new" bind:value={ownPassword} autocomplete="new-password" required disabled={!!busy} />
				<label for="e2ee-again">Repeat it</label>
				<PasswordInput id="e2ee-again" bind:value={again} autocomplete="new-password" required disabled={!!busy} />
				<p class="hint">You'll type it after each sign-in. The server never receives it.</p>
			{:else}
				<p class="hint">The app unlocks by itself when you sign in. The server receives this password, though, so encryption doesn't keep your notes secret from whoever runs it. If you change it later, the encryption password stays the old one.</p>
				{#if !app.knowsSignInPassword}
					<label for="e2ee-signin">Your sign-in password</label>
					<PasswordInput id="e2ee-signin" bind:value={password} autocomplete="current-password" required disabled={!!busy} />
				{/if}
			{/if}
			<label class="check"><input type="checkbox" bind:checked={understood} disabled={!!busy} />I understand that without this password the notes can't be recovered.</label>
			<div class="actions">
				<button class="btn primary" disabled={!!busy || !understood || missing}><Icon name="lock" size={15} />{busy || 'Switch on encryption'}</button>
			</div>
		</form>
		{#if leftover}
			<p>{leftover} item(s) on the server are still encrypted.</p>
			<div class="actions">
				<button class="btn" disabled={!!busy} onclick={() => run(decryptRest)}>{busy || 'Decrypt them now'}</button>
			</div>
		{/if}
	{:else if !app.unlocked}
		<p class="lead">Encryption is on. Enter its password to read and edit your notes.</p>
		<UnlockForm id="e2ee-unlock" />
	{:else}
		<p class="lead">Encryption is on: what you save here is encrypted before it is uploaded.</p>
		{#if readable || busy}
			<p>{readable} item(s) on the server are still not encrypted.</p>
			<div class="actions">
				<button class="btn" disabled={!!busy} onclick={() => run(encryptRest)}>{busy || 'Encrypt them now'}</button>
			</div>
		{/if}
		<form onsubmit={switchOff}>
			<label class="check"><input type="checkbox" bind:checked={understoodOff} disabled={!!busy} />I want everything stored readable on the server.</label>
			<div class="actions">
				<button class="btn" disabled={!!busy || !understoodOff}><Icon name="lockOpen" size={15} />{busy || 'Switch off encryption'}</button>
			</div>
		</form>
	{/if}
	{#if done}<p class="note-msg ok" role="status"><Icon name="check" size={16} />{done}</p>{/if}
	{#if error}<p class="note-msg error" role="alert"><Icon name="alert" size={16} />{error}</p>{/if}
</section>

<style>
	form { display: grid; gap: 0.4rem; max-width: 24rem; }
	.check { display: flex; gap: 0.5rem; align-items: baseline; margin: 0.4rem 0; font-size: 0.85rem; }
	.mode { display: flex; flex-wrap: wrap; gap: 0.25rem; width: fit-content; margin: 0 0 0.4rem; padding: 0; border: 0; }
	.mode legend { margin-bottom: 0.35rem; padding: 0; font-weight: 600; }
	.mode label { display: flex; align-items: center; gap: 0.4rem; padding: 0.35rem 0.7rem; border: 1px solid var(--border); border-radius: var(--radius-sm); cursor: pointer; }
	.mode label.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }
	.hint { margin: 0; font-size: 0.8rem; color: var(--muted); }
	.note-msg { margin-top: 0.8rem; }
</style>
