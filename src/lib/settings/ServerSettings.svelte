<script lang="ts">
	import { app } from '#lib/app.svelte.ts';
	import { relativeTime } from '#lib/format.ts';
	import Dialog from '#lib/Dialog.svelte';
	import Icon from '#lib/Icon.svelte';
	import EncryptionCard from '#lib/settings/EncryptionCard.svelte';
	import BackupCard from '#lib/settings/BackupCard.svelte';

	let { isAdmin }: { isAdmin: boolean } = $props();

	const server = $derived(app.session?.server ?? '');
	let resetOpen = $state(false);
	let resetting = $state(false);
	let resetDone = $state(false);

	const encryption = $derived(app.e2ee === null ? 'Unknown' : app.e2ee ? 'On' : 'Off');

	async function reset() {
		resetting = true;
		resetDone = false;
		try {
			await app.resetLocal();
			resetDone = true;
		} finally {
			resetting = false;
			resetOpen = false;
		}
	}

	// These exist only as pages of the server itself: they need its own login, a one-time form token,
	// or (for MFA) an authenticator app, none of which the server's API exposes.
	const links = $derived([
		{ href: `${server}/login`, title: 'Multi-factor authentication', text: 'Sign in there, then turn two-factor sign-in on or off in your profile, if the server has it enabled.' },
		{ href: `${server}/recovery_codes`, title: 'Recovery codes', text: 'Backup codes for when you lose your authenticator.' },
		{ href: `${server}/applications`, title: 'Connected apps', text: 'The Joplin apps signed in to your account, and which to disconnect.' },
		...(isAdmin
			? [
					{ href: `${server}/admin/users`, title: 'Disable or delete users', text: 'Disabling, restoring, scheduling deletion, and sending confirmation emails.' },
					{ href: `${server}/admin/dashboard`, title: 'Dashboard', text: 'Server statistics.' },
					{ href: `${server}/admin/tasks`, title: 'Scheduled tasks', text: 'Background jobs such as cleanup, and running them on demand.' },
					{ href: `${server}/admin/emails`, title: 'Emails', text: 'The queue of emails the server has sent or failed to send.' },
					{ href: `${server}/admin/user_deletions`, title: 'User deletions', text: 'Accounts waiting to be deleted.' },
					{ href: `${server}/admin/reports`, title: 'Reports', text: 'Downloadable usage reports.' },
				]
			: []),
	]);
</script>

<section class="card" aria-labelledby="conn-h">
	<h2 id="conn-h">Connection</h2>
	<p class="lead">The Joplin Server this app is connected to.</p>
	<dl>
		<dt>Server</dt><dd><a href={server} target="_blank" rel="noopener noreferrer">{server}</a></dd>
		<dt>Signed in as</dt><dd>{app.session?.email}</dd>
		<dt>Last sync</dt><dd>{app.lastSync ? relativeTime(app.lastSync) : 'Never'}</dd>
		<dt>Encryption</dt><dd>{encryption}</dd>
	</dl>
	<div class="actions">
		<button class="btn" onclick={() => app.sync()} disabled={app.syncing}><Icon name="refresh" size={15} />{app.syncing ? 'Syncing…' : 'Sync now'}</button>
	</div>
</section>

<section class="card" aria-labelledby="local-h">
	<h2 id="local-h">Local data</h2>
	<p class="lead">This app keeps a copy of your notes in this browser so it can show them instantly.</p>
	<div class="actions">
		<button class="btn" onclick={() => (resetOpen = true)} disabled={app.syncing || resetting}><Icon name="database" size={15} />Clear local copy and re-sync</button>
		{#if resetDone}<span class="note-msg ok" role="status"><Icon name="check" size={16} />Local copy rebuilt from the server.</span>{/if}
	</div>
</section>

<EncryptionCard />

<BackupCard />

<section class="card" aria-labelledby="more-h">
	<h2 id="more-h">More settings on the server</h2>
	<p class="lead">
		The server only lets its own web pages change these. They open in a new tab, where you sign in to the server separately.
	</p>
	<ul class="links">
		{#each links as l (l.href)}
			<li>
				<a href={l.href} target="_blank" rel="noopener noreferrer"><strong>{l.title}</strong><Icon name="external" size={14} /></a>
				<span>{l.text}</span>
			</li>
		{/each}
	</ul>
</section>

<Dialog open={resetOpen} title="Clear the local copy?" onclose={() => !resetting && (resetOpen = false)}>
	<p>The notes stored in this browser are removed and downloaded again from the server. Nothing changes on the server.</p>
	{#snippet actions()}
		<button class="btn" onclick={() => (resetOpen = false)} disabled={resetting}>Cancel</button>
		<button class="btn primary" onclick={reset} disabled={resetting}>{resetting ? 'Working…' : 'Clear and re-sync'}</button>
	{/snippet}
</Dialog>

<style>
	dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.5rem 1.5rem; margin: 0 0 1rem; }
	dt { color: var(--muted); }
	dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
	a { color: var(--accent-text); }
	.links { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.2rem; }
	.links li { display: grid; gap: 0.1rem; padding: 0.6rem 0; }
	.links li + li { border-top: 1px solid var(--border); }
	.links a { display: inline-flex; align-items: center; gap: 0.4rem; text-decoration: none; width: fit-content; }
	.links a:hover strong { text-decoration: underline; }
	.links span { color: var(--muted); font-size: 0.85rem; }
</style>
