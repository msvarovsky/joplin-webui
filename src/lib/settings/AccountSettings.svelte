<script lang="ts">
	import { onMount } from 'svelte';
	import { app } from '#lib/app.svelte.ts';
	import { accountTypeNames, getAccount, updateUser, type Account } from '#lib/joplin/users.ts';
	import Icon from '#lib/Icon.svelte';
	import PasswordInput from '#lib/PasswordInput.svelte';

	type Msg = { kind: 'ok' | 'error'; text: string } | null;

	let account = $state<Account | null>(null);
	let loadError = $state('');
	let fullName = $state('');
	let email = $state('');
	let profileBusy = $state(false);
	let profileMsg = $state<Msg>(null);

	let password = $state('');
	let password2 = $state('');
	let pwBusy = $state(false);
	let pwMsg = $state<Msg>(null);

	const clean = (e: unknown) => (e as Error).message.trim();
	const when = (ms: number) => (ms ? new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '–');
	const profileDirty = $derived(!!account && (fullName.trim() !== account.full_name || email.trim() !== account.email));

	async function load() {
		try {
			account = await getAccount(app.session!.user_id);
			fullName = account.full_name;
			email = account.email;
		} catch (e) {
			loadError = clean(e);
		}
	}
	onMount(load);

	async function saveProfile(e: SubmitEvent) {
		e.preventDefault();
		if (!account || profileBusy) return;
		const patch: { full_name?: string; email?: string } = {};
		if (fullName.trim() !== account.full_name) patch.full_name = fullName.trim();
		if (email.trim() !== account.email) patch.email = email.trim();

		profileBusy = true;
		profileMsg = null;
		try {
			await updateUser(account.id, patch);
			if (patch.email) app.updateSessionEmail(patch.email);
			await load();
			profileMsg = { kind: 'ok', text: 'Profile saved.' };
		} catch (err) {
			profileMsg = { kind: 'error', text: clean(err) };
		} finally {
			profileBusy = false;
		}
	}

	async function changePassword(e: SubmitEvent) {
		e.preventDefault();
		if (!account || pwBusy) return;
		if (!password) return void (pwMsg = { kind: 'error', text: 'Enter a new password.' });
		if (password !== password2) return void (pwMsg = { kind: 'error', text: "The two passwords don't match." });

		pwBusy = true;
		pwMsg = null;
		try {
			await updateUser(account.id, { password });
			password = password2 = '';
			pwMsg = { kind: 'ok', text: 'Password changed.' };
		} catch (err) {
			pwMsg = { kind: 'error', text: clean(err) };
		} finally {
			pwBusy = false;
		}
	}

	const serverPage = $derived(`${app.session?.server}/login`);
</script>

{#if loadError}
	<p class="note-msg error" role="alert"><Icon name="alert" size={16} />{loadError}</p>
{:else if !account}
	<p class="help">Loading…</p>
{:else}
	<section class="card" aria-labelledby="profile-h">
		<h2 id="profile-h">Profile</h2>
		<p class="lead">How you appear on this server, and the address you sign in with.</p>
		<form onsubmit={saveProfile}>
			<div class="field">
				<label for="full_name">Full name</label>
				<input id="full_name" class="control" bind:value={fullName} autocomplete="name" />
			</div>
			<div class="field">
				<label for="email">Email</label>
				<input id="email" class="control" type="email" bind:value={email} autocomplete="email" required />
				<p class="help">This is what you sign in with. Changing it takes effect immediately, without a confirmation email.</p>
			</div>
			{#if profileMsg}<p class="note-msg {profileMsg.kind}" role={profileMsg.kind === 'error' ? 'alert' : 'status'}><Icon name={profileMsg.kind === 'ok' ? 'check' : 'alert'} size={16} />{profileMsg.text}</p>{/if}
			<div class="actions"><button class="btn primary" disabled={!profileDirty || profileBusy}>{profileBusy ? 'Saving…' : 'Save profile'}</button></div>
		</form>
	</section>

	<section class="card" aria-labelledby="pw-h">
		<h2 id="pw-h">Password</h2>
		<p class="lead">Choose a long, uncommon password. The server rejects weak ones.</p>
		<form onsubmit={changePassword}>
			<div class="field">
				<label for="new-password">New password</label>
				<PasswordInput id="new-password" bind:value={password} autocomplete="new-password" />
			</div>
			<div class="field">
				<label for="new-password2">Repeat new password</label>
				<PasswordInput id="new-password2" bind:value={password2} autocomplete="new-password" />
			</div>
			<p class="help">
				Other devices and apps that are already signed in stay signed in. To sign everything else out, sign in on
				<a href={serverPage} target="_blank" rel="noopener noreferrer">the server's own website</a> and change your password in your profile there instead.
			</p>
			{#if pwMsg}<p class="note-msg {pwMsg.kind}" role={pwMsg.kind === 'error' ? 'alert' : 'status'}><Icon name={pwMsg.kind === 'ok' ? 'check' : 'alert'} size={16} />{pwMsg.text}</p>{/if}
			<div class="actions"><button class="btn primary" disabled={pwBusy || !password}>{pwBusy ? 'Changing…' : 'Change password'}</button></div>
		</form>
	</section>

	<section class="card" aria-labelledby="acct-h">
		<h2 id="acct-h">Account</h2>
		<p class="lead">Set by the server. Only an administrator can change these.</p>
		<dl>
			<dt>Account type</dt><dd>{accountTypeNames[account.account_type] ?? account.account_type}</dd>
			<dt>Member since</dt><dd>{when(account.created_time)}</dd>
			<dt>Last changed</dt><dd>{when(account.updated_time)}</dd>
			<dt>Account ID</dt><dd><code>{account.id}</code></dd>
		</dl>
	</section>
{/if}

<style>
	dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.5rem 1.5rem; margin: 0; }
	dt { color: var(--muted); }
	dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
	code { font: 0.85em var(--font-mono); }
	a { color: var(--accent-text); }
</style>
