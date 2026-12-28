<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { app } from '#lib/app.svelte.ts';
	import { theme } from '#lib/theme.svelte.ts';
	import { hostConfig, ping } from '#lib/joplin/client.ts';
	import { addServerName, forgetServer, loadServerNames, loadServerOrder, loadServers, normalizeServer, rememberServer, renameServer, saveServerOrder } from '#lib/joplin/servers.ts';
	import Dialog from '#lib/Dialog.svelte';
	import Icon from '#lib/Icon.svelte';
	import Logo from '#lib/Logo.svelte';

	let server = $state('');
	let email = $state('');
	let password = $state('');
	let error = $state('');
	let busy = $state(false);
	let known = $state<string[]>([]);
	// The only servers a restricted host reaches; empty: any.
	let allowed = $state<string[]>([]);
	let names = $state<Record<string, string[]>>({});
	// Which of the address's names was clicked, when it has more than one.
	let chosen = $state('');
	// The dialog for a new server, or for the button being edited.
	let adding = $state(false);
	let editing = $state<{ url: string; name: string } | null>(null);
	let newName = $state('');
	let newUrl = $state('');
	let addError = $state('');
	const address = $derived(normalizeServer(server));
	// Such a server can be saved, but the dialog says beforehand that this host won't connect to it.
	const notAllowed = $derived.by(() => {
		const url = normalizeServer(newUrl);
		return allowed.length && url && !allowed.some((a) => new URL(a).origin === new URL(url).origin) ? new URL(url).origin : '';
	});
	const keyOf = (url: string, name: string) => `${url}\n${name}`;
	let order = $state<string[]>([]);
	// One button per name; a server without a name shows its address. New ones join at the right end.
	const entries = $derived.by(() => {
		const all = known.flatMap((url) => (names[url]?.length ? names[url] : ['']).map((name) => ({ url, name })));
		const place = (e: { url: string; name: string }) => (order.includes(keyOf(e.url, e.name)) ? order.indexOf(keyOf(e.url, e.name)) : order.length);
		return all.sort((a, b) => place(a) - place(b));
	});

	function keepOrder(keys = entries.map((e) => keyOf(e.url, e.name))) {
		order = keys;
		saveServerOrder(keys);
	}
	const selected = $derived(entries.find((e) => e.url === address && e.name === chosen) ?? entries.find((e) => e.url === address));

	function pick(url: string, name: string) {
		server = url;
		chosen = name;
	}
	// The password is only unmasked while the eye button is held down.
	let reveal = $state(false);
	const hide = () => (reveal = false);
	function holdKey(e: KeyboardEvent) {
		if (e.key === ' ' || e.key === 'Enter') {
			e.preventDefault();
			reveal = true;
		}
	}

	onMount(async () => {
		theme.init();
		names = loadServerNames();
		const cfg = await hostConfig();
		allowed = cfg.allowedServers;
		// Saved servers are listed even if this host won't reach them: that is reported on signing in.
		known = [...new Set([...loadServers(), ...(allowed.length ? allowed : [cfg.defaultServer])].filter(Boolean))];
		if (!server) server = known[0] ?? '';
		// The saved list is most recently used first, so reversed it is closest to the order of adding.
		order = loadServerOrder();
		if (!order.length) order = [...entries].reverse().map((e) => keyOf(e.url, e.name));
		keepOrder();
	});

	function openNew() {
		editing = null;
		newName = newUrl = addError = '';
		adding = true;
	}

	function openEdit(e: { url: string; name: string }) {
		editing = e;
		newName = e.name;
		newUrl = e.url;
		addError = '';
		adding = true;
	}

	/** Adds or changes a button and selects it; other buttons stay, even for the same address. */
	function add(e: SubmitEvent) {
		e.preventDefault();
		const url = normalizeServer(newUrl);
		if (!url) return void (addError = 'Enter the server address, e.g. http://192.168.1.14:3020');
		// An edited button keeps its place; a new one goes to the end.
		const before = entries.map((e) => keyOf(e.url, e.name));
		const old = editing && keyOf(editing.url, editing.name);
		if (editing && editing.url === url) renameServer(url, editing.name, newName);
		else {
			if (editing) drop(editing.url, editing.name);
			addServerName(url, newName);
			rememberServer(url);
		}
		names = loadServerNames();
		if (!known.includes(url)) known = [...known, url];
		const added = entries.map((e) => keyOf(e.url, e.name)).find((k) => !before.includes(k));
		if (added) keepOrder(old ? before.map((k) => (k === old ? added : k)) : [...before, added]);
		pick(url, newName.trim());
		adding = false;
	}

	function drop(url: string, name: string) {
		// A restricted host's allowed servers stay listed; only the name goes.
		const keep = allowed.includes(url);
		forgetServer(url, name, keep);
		names = loadServerNames();
		if (!keep && !loadServers().includes(url)) known = known.filter((k) => k !== url);
		if (!known.includes(server)) server = known[0] ?? '';
	}

	function remove() {
		if (editing) drop(editing.url, editing.name);
		adding = false;
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const target = normalizeServer(server);
		if (!target) return void (error = 'Add your server with “New server” first.');

		busy = true;
		try {
			await ping(target); // clear "cannot reach" / "not a Joplin Server" errors before asking for credentials
			await app.login(target, email.trim(), password);
			// Only ever follow paths on this site: "//evil.example" or "https://…" would be an open redirect.
			const next = page.url.searchParams.get('next') ?? '';
			await goto(next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login') ? next : '/');
		} catch (err) {
			error = (err as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<svelte:window onpointerup={hide} onblur={hide} />
<svelte:head><title>Sign in · Joplin WebUI</title></svelte:head>

<main class="login">
	<button class="theme" type="button" aria-label="Theme: {theme.value}. Click to change" title="Theme: {theme.value}" onclick={() => theme.cycle()}>
		<Icon name={theme.value === 'dark' ? 'moon' : theme.value === 'light' ? 'sun' : 'monitor'} size={17} />
	</button>

	<form onsubmit={submit}>
		<div class="head">
			<span class="logo"><Logo size={46} /></span>
			<h1>Sign in</h1>
			<p>to your Joplin Server</p>
		</div>

		<div class="field">
			<label for="server">Server</label>
			<ul class="servers" aria-label="Saved servers">
				<li class="new-server"><button type="button" class="pick" aria-label="New server" title="New server" onclick={openNew}>+</button></li>
				{#each entries as e (keyOf(e.url, e.name))}
					<li class:active={e === selected}>
						<button type="button" class="pick" title={e.url} onclick={() => pick(e.url, e.name)} aria-pressed={e === selected}>{e.name || e.url}</button>
						<button type="button" class="edit" aria-label="Edit {e.name || e.url}" title="Edit server" onclick={() => openEdit(e)}><Icon name="pencilColor" size={14} /></button>
					</li>
				{/each}
			</ul>
			<span class="input shown">
				<Icon name="server" size={17} />
				<input id="server" type="text" value={server} readonly placeholder="No server selected" />
			</span>
		</div>

		<div class="field">
			<label for="email">Email</label>
			<span class="input">
				<Icon name="mail" size={17} />
				<input id="email" type="email" bind:value={email} autocomplete="username" required />
			</span>
		</div>

		<div class="field">
			<label for="password">Password</label>
			<span class="input">
				<Icon name="key" size={17} />
				<input id="password" type={reveal ? 'text' : 'password'} bind:value={password} autocomplete="current-password" required />
				<button
					type="button"
					class="eye"
					aria-label="Hold to show password"
					aria-pressed={reveal}
					title="Hold to show password"
					onpointerdown={(e) => { e.preventDefault(); reveal = true; }}
					onpointerleave={hide}
					onpointercancel={hide}
					onkeydown={holdKey}
					onkeyup={hide}
					onblur={hide}
				>
					<Icon name={reveal ? 'eyeOff' : 'eye'} size={18} />
				</button>
			</span>
		</div>

		{#if error}
			<p class="error" role="alert"><Icon name="alert" size={16} />{error}</p>
		{/if}

		<button class="submit" disabled={busy}>
			{#if busy}<span class="spinner" aria-hidden="true"></span>Signing in…{:else}Sign in{/if}
		</button>
	</form>
</main>

<Dialog open={adding} title={editing ? 'Edit server' : 'New server'} onclose={() => (adding = false)}>
	<form class="add" id="new-server" onsubmit={add} novalidate>
		<div class="field">
			<label for="new-name">Name</label>
			<input id="new-name" class="control" maxlength="40" bind:value={newName} placeholder="e.g. Raspberry Pi" autocomplete="off" />
		</div>
		<div class="field">
			<label for="new-url">URL</label>
			<input id="new-url" class="control" inputmode="url" bind:value={newUrl} placeholder="http://192.168.1.14:3020" autocomplete="url" spellcheck="false" />
		</div>
		{#if notAllowed}<p class="warning" role="status"><Icon name="alert" size={16} />{notAllowed} is not allowed on this host (address or port). You can save it, but signing in will be refused. Allowed: {allowed.join(', ')}</p>{/if}
		{#if addError}<p class="error" role="alert"><Icon name="alert" size={16} />{addError}</p>{/if}
	</form>
	{#snippet actions()}
		{#if editing && (editing.name || !allowed.includes(editing.url))}
			<button class="btn danger remove" type="button" onclick={remove}>Delete</button>
		{/if}
		<button class="btn" type="button" onclick={() => (adding = false)}>Cancel</button>
		<button class="btn primary" type="submit" form="new-server" disabled={!newUrl.trim()}>{editing ? 'Save' : 'Add'}</button>
	{/snippet}
</Dialog>

<style>
	.login {
		position: relative; min-height: 100dvh; display: grid; place-items: center; padding: 1.5rem;
		background:
			radial-gradient(60rem 30rem at 15% -10%, color-mix(in srgb, var(--accent) 16%, transparent), transparent 60%),
			radial-gradient(50rem 28rem at 100% 110%, color-mix(in srgb, var(--accent) 12%, transparent), transparent 60%),
			var(--bg);
	}
	.theme { position: absolute; top: 1rem; right: 1rem; display: grid; place-items: center; width: 2.4rem; height: 2.4rem; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface-raised); color: var(--muted); }
	.theme:hover { color: var(--text); }

	.login > form { display: grid; gap: 1.05rem; width: min(24rem, 100%); padding: 2rem; border: 1px solid var(--border); border-radius: 18px; background: var(--surface-raised); box-shadow: var(--shadow); animation: rise 0.35s var(--ease); }
	@keyframes rise { from { opacity: 0; transform: translateY(8px); } }

	.head { display: grid; justify-items: center; gap: 0.1rem; margin-bottom: 0.4rem; text-align: center; }
	.logo { display: block; margin-bottom: 0.7rem; filter: drop-shadow(0 6px 10px color-mix(in srgb, var(--accent) 35%, transparent)); }
	h1 { margin: 0; font-size: 1.4rem; letter-spacing: -0.02em; }
	.head p { margin: 0; color: var(--muted); }

	.field { display: grid; gap: 0.35rem; }
	label { font-size: 0.82rem; font-weight: 550; color: var(--text-soft); }
	.input { display: flex; align-items: center; gap: 0.6rem; padding: 0 0.75rem; border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg); color: var(--muted); transition: border-color 0.12s, box-shadow 0.12s; }
	.input:focus-within { border-color: var(--accent); box-shadow: var(--ring); color: var(--accent); }
	.input input { flex: 1; min-width: 0; padding: 0.7rem 0; border: 0; outline: 0; background: none; box-shadow: none; color: var(--text); }
	.input input::placeholder { color: var(--muted); opacity: 0.7; }

	.servers { display: flex; flex-wrap: wrap; gap: 0.35rem; margin: 0 0 0.15rem; padding: 0; list-style: none; }
	.servers li { display: flex; align-items: center; max-width: 100%; border: 1px solid var(--border); border-radius: var(--radius-sm); }
	.servers li.active { border-color: var(--accent); background: var(--hover); }
	.servers .pick { flex: 1; min-width: 0; padding: 0.4rem 0.6rem; border: 0; background: none; color: var(--text); font-size: 0.85rem; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.servers .edit { display: grid; place-items: center; align-self: stretch; padding: 0 0.55rem; border: 0; border-left: 1px solid var(--border); background: none; color: light-dark(#b7791f, #e3b341); }
	.servers .edit:hover { color: light-dark(#92600f, #f2cc60); }
	/* With a mouse the pencil takes no room of its own: while the pointer (or the keyboard) is on a button, it
	   sits as a badge on its top right corner. A touch screen has no hover, so there it stays beside the name. */
	@media (hover: hover) {
		.servers li:not(.new-server) { position: relative; }
		.servers .edit { position: absolute; top: -0.7rem; right: -0.6rem; z-index: 1; width: 1.5rem; height: 1.5rem; padding: 0; border: 1px solid var(--border); border-radius: 50%; background: var(--surface-raised); box-shadow: var(--shadow); opacity: 0; pointer-events: none; transition: opacity 0.12s; }
		.servers li.active .edit { background: linear-gradient(var(--hover), var(--hover)), var(--surface-raised); }
		.servers li:hover .edit, .servers li:has(:focus-visible) .edit { opacity: 1; pointer-events: auto; }
		/* Stronger than the rules above, so the highlight also shows on the selected server. */
		.servers li .edit:hover { background: linear-gradient(light-dark(rgb(245 197 66 / 0.28), rgb(227 179 65 / 0.26)), light-dark(rgb(245 197 66 / 0.28), rgb(227 179 65 / 0.26))), var(--surface-raised); }
	}

	.servers .new-server { border-style: dashed; }
	.servers .new-server .pick { color: var(--accent-text); min-width: 2.4rem; font-size: 1.15rem; line-height: 1; text-align: center; }
	.shown input { color: var(--muted); text-overflow: ellipsis; }
	.remove { margin-right: auto; }

	/* Everything that can be clicked or typed into answers the pointer. */
	@media (hover: hover) {
		.theme:hover { background: var(--hover); border-color: color-mix(in srgb, var(--accent) 55%, var(--border)); }
		.input:not(:focus-within):hover, .add .control:not(:focus):hover, .servers li:not(.active):hover { border-color: color-mix(in srgb, var(--accent) 55%, var(--border)); }
		.servers .pick:hover { background: color-mix(in srgb, var(--accent) 9%, transparent); }
		.submit:hover:not(:disabled) { box-shadow: 0 4px 14px color-mix(in srgb, var(--accent) 35%, transparent); }
	}
	.add { display: grid; gap: 0.9rem; margin-top: 0.5rem; }

	.eye { display: grid; place-items: center; width: 2rem; height: 2rem; margin-right: -0.4rem; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--muted); touch-action: none; user-select: none; }
	.eye:hover, .eye[aria-pressed='true'] { color: var(--text); background: var(--hover); }

	.error { display: flex; gap: 0.5rem; align-items: flex-start; margin: 0; padding: 0.65rem 0.8rem; border-radius: var(--radius-sm); background: var(--danger-soft); color: var(--danger); font-size: 0.86rem; line-height: 1.4; }
	.error :global(svg) { margin-top: 0.1rem; }
	.warning { display: flex; gap: 0.5rem; align-items: flex-start; margin: 0; padding: 0.65rem 0.8rem; border-radius: var(--radius-sm); background: light-dark(#fdf3d7, #3a3016); color: light-dark(#7a5200, #f2cc60); font-size: 0.86rem; line-height: 1.4; overflow-wrap: anywhere; }
	.warning :global(svg) { flex: none; margin-top: 0.1rem; }

	.submit { display: inline-flex; align-items: center; justify-content: center; gap: 0.6rem; padding: 0.75rem; border: 0; border-radius: var(--radius); background: var(--accent); color: var(--on-accent); font-weight: 600; transition: filter 0.12s, transform 0.05s; }
	.submit:hover:not(:disabled) { filter: brightness(1.08); }
	.submit:active:not(:disabled) { transform: translateY(1px); }
	.submit:disabled { opacity: 0.75; cursor: default; }
	.spinner { width: 1rem; height: 1rem; border: 2px solid color-mix(in srgb, var(--on-accent) 35%, transparent); border-top-color: var(--on-accent); border-radius: 50%; animation: spin 0.7s linear infinite; }
	@keyframes spin { to { transform: rotate(360deg); } }
</style>
