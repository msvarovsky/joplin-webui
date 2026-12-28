<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { app } from '#lib/app.svelte.ts';
	import { ApiError } from '#lib/joplin/client.ts';
	import { listUsers, type ManagedUser } from '#lib/joplin/users.ts';
	import { theme } from '#lib/theme.svelte.ts';
	import Icon from '#lib/Icon.svelte';
	import AccountSettings from '#lib/settings/AccountSettings.svelte';
	import AppearanceSettings from '#lib/settings/AppearanceSettings.svelte';
	import ServerSettings from '#lib/settings/ServerSettings.svelte';
	import UsersSettings from '#lib/settings/UsersSettings.svelte';

	// The AGPL license asks that users of the app can get its source. This is the public repository,
	// shown under every settings section.
	const sourceUrl = 'https://github.com/msvarovsky/joplin-webui';

	let ready = $state(false);
	let isAdmin = $state<boolean | null>(null); // null while we find out
	let users = $state<ManagedUser[]>([]);
	let usersError = $state('');

	// Only the server knows who is an administrator, and it only says so by letting you list users.
	async function loadUsers() {
		try {
			users = await listUsers();
			isAdmin = true;
			usersError = '';
		} catch (e) {
			if (e instanceof ApiError && e.status === 403) isAdmin = false;
			else {
				isAdmin = isAdmin ?? false;
				usersError = (e as Error).message;
			}
		}
	}

	onMount(async () => {
		theme.init();
		if (!(await app.restore())) return void goto(`/login?next=${encodeURIComponent(`${location.pathname}${location.search}`)}`);
		ready = true;
		await loadUsers();
	});

	const tabs = $derived([
		{ id: 'account', label: 'Account', icon: 'user' as const },
		{ id: 'appearance', label: 'Preferences', icon: 'settings' as const },
		...(isAdmin ? [{ id: 'users', label: 'Users', icon: 'users' as const }] : []),
		{ id: 'server', label: 'Server', icon: 'server' as const },
	]);
	const wanted = $derived(page.url.searchParams.get('tab') ?? 'account');
	// Until we know whether the user is an admin, don't bounce them off #users.
	const tab = $derived(tabs.some((t) => t.id === wanted) ? wanted : wanted === 'users' && isAdmin === null ? 'users' : 'account');
</script>

<svelte:head><title>Settings · Joplin WebUI</title></svelte:head>

{#if ready}
	<div class="settings">
		<header>
			<a class="back" href="/"><Icon name="back" size={16} />Notes</a>
			<h1>Settings</h1>
		</header>

		<div class="layout">
			<nav class="tabs" aria-label="Settings sections">
				{#each tabs as t (t.id)}
					<a href="/settings?tab={t.id}" class:on={tab === t.id} aria-current={tab === t.id ? 'page' : undefined}><Icon name={t.icon} size={16} />{t.label}</a>
				{/each}
			</nav>

			<main>
				{#if tab === 'account'}
					<AccountSettings />
				{:else if tab === 'appearance'}
					<AppearanceSettings />
				{:else if tab === 'users'}
					{#if isAdmin}
						<UsersSettings {users} onchange={loadUsers} />
					{:else}
						<p class="help">Checking permissions…</p>
					{/if}
					{#if usersError}<p class="note-msg error" role="alert"><Icon name="alert" size={16} />{usersError}</p>{/if}
				{:else}
					<ServerSettings isAdmin={!!isAdmin} />
				{/if}
				<p class="source"><a href={sourceUrl} target="_blank" rel="noopener noreferrer">Source code</a> · AGPL-3.0-or-later</p>
			</main>
		</div>
	</div>
{/if}

<style>
	.settings { --head: 3.9rem; min-height: 100dvh; background: var(--surface); }
	/* The header and the section menu stay put while the settings scroll under them. */
	header { position: sticky; top: 0; z-index: 10; box-sizing: border-box; height: var(--head); display: flex; align-items: center; gap: 1rem; padding: 0 1.5rem; background: var(--bg); border-bottom: 1px solid var(--border); }
	h1 { margin: 0; font-size: 1.2rem; letter-spacing: -0.015em; }
	.back { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.35rem 0.65rem; margin-left: -0.65rem; border-radius: var(--radius-sm); color: var(--accent-text); font-weight: 550; text-decoration: none; }
	.back:hover { background: var(--hover); }

	.layout { display: grid; grid-template-columns: 13rem minmax(0, 1fr); gap: 2rem; max-width: 62rem; margin: 0 auto; padding: 1.8rem 1.5rem 4rem; }
	.tabs { display: grid; align-self: start; align-content: start; gap: 2px; position: sticky; top: calc(var(--head) + 1.8rem); }
	.tabs a { display: flex; align-items: center; gap: 0.6rem; padding: 0.5rem 0.7rem; border-radius: var(--radius-sm); color: var(--text-soft); text-decoration: none; font-weight: 500; }
	.tabs a :global(svg) { color: var(--muted); }
	.tabs a:hover { background: var(--hover); }
	.tabs a.on { background: var(--accent-soft); color: var(--accent-text); font-weight: 600; }
	.tabs a.on :global(svg) { color: var(--accent); }
	main { min-width: 0; }
	.source { margin: 1.5rem 0 0; color: var(--muted); font-size: 0.85rem; text-align: center; }

	@media (max-width: 700px) {
		header { padding: 0 1rem; }
		.layout { grid-template-columns: 1fr; gap: 1rem; padding: 1rem 0.75rem 3rem; }
		.tabs { top: var(--head); z-index: 5; align-self: auto; display: flex; overflow-x: auto; gap: 0.3rem; margin: -1rem -0.75rem 0; padding: 0.5rem 0.75rem; background: var(--surface); }
		.tabs { gap: 0.1rem; }
		.tabs a { white-space: nowrap; padding: 0.5rem 0.5rem; font-size: 0.92rem; }
		.tabs a :global(svg) { display: none; } /* so all the sections fit without scrolling */
	}
</style>
