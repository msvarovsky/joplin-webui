<script lang="ts">
	import { flushSync, onMount } from 'svelte';
	import { app } from '#lib/app.svelte.ts';
	import { theme } from '#lib/theme.svelte.ts';
	import { duration, relativeTime } from '#lib/format.ts';
	import Icon from './Icon.svelte';
	import Logo from './Logo.svelte';

	let {
		search = $bindable(''), onsearch, hasTagFilter = false, onmenu, onnew, newBlocked = null,
	}: {
		search: string;
		/** `submit`: Enter was pressed, so the first result should get focus once the results are in. */
		onsearch: (text: string, immediate: boolean, submit?: boolean, clearTags?: boolean) => void;
		/** Tags are filtering the list, so Escape clears those too. */
		hasTagFilter?: boolean;
		onmenu: () => void;
		onnew: () => void;
		newBlocked?: string | null;
	} = $props();

	let searchEl = $state<HTMLInputElement>();
	let splitEl = $state<HTMLElement>();
	let syncMenu = $state(false);

	// On a narrow screen the box is behind an icon. Text in it keeps it on show, so a filter is never hidden.
	let searchOpen = $state(false);
	const searchShown = $derived(searchOpen || !!search);

	// The box has to be on screen before focus() within the same tap, or phones don't bring up the keyboard.
	function openSearch() {
		flushSync(() => (searchOpen = true));
		searchEl?.focus();
		searchEl?.select();
	}

	function toggleSearch() {
		if (!searchShown) return openSearch();
		searchOpen = false;
		if (search) {
			search = '';
			onsearch('', true);
		}
	}

	function sync() {
		syncMenu = false;
		void app.sync();
	}

	function resync() {
		syncMenu = false;
		void app.resetLocal();
	}

	// Enter runs the search now and hands focus to the first result; Escape clears the whole filter: the search text and any tags.
	function onSearchKey(e: KeyboardEvent) {
		if (e.key === 'Enter') {
			e.preventDefault();
			onsearch(search, true, true);
			// On a phone the box has taken the buttons' room and the keyboard half the screen: give both back.
			if (matchMedia('(max-width: 700px)').matches) searchEl?.blur();
		} else if (e.key === 'Escape' && (search || hasTagFilter)) {
			e.preventDefault();
			e.stopPropagation(); // the page's own Escape (closing the menu drawer) can wait
			search = '';
			searchOpen = false;
			onsearch('', true, false, true);
		} else if (e.key === 'Escape') {
			searchOpen = false;
		}
	}
	let now = $state(Date.now());
	onMount(() => {
		const t = setInterval(() => (now = Date.now()), 30_000);
		const key = (e: KeyboardEvent) => {
			const el = e.target as HTMLElement;
			if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || el.isContentEditable) return;
			// Space also presses focused buttons and links, so it only starts a search when nothing interactive has focus.
			const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
			// The rows of the notebook tree and the note list are the exception: Space has no job there, so it goes to the search.
			const row = !!el.closest('.side .name, .list a.note');
			const pressable = !row && !!el.closest('button, a, summary, [role="option"], [role="menuitem"], [role="tab"]');
			if ((e.key === '/' && !typing) || (e.key === ' ' && !typing && !pressable)) {
				e.preventDefault();
				openSearch();
			}
		};
		window.addEventListener('keydown', key);
		const away = (e: PointerEvent) => {
			if (syncMenu && !splitEl?.contains(e.target as Node)) syncMenu = false;
		};
		window.addEventListener('pointerdown', away);
		return () => {
			window.removeEventListener('pointerdown', away);
			clearInterval(t);
			window.removeEventListener('keydown', key);
		};
	});

	const themeIcon = $derived(theme.value === 'dark' ? 'moon' : theme.value === 'light' ? 'sun' : 'monitor');
	const cipherNote = 'Joplin end-to-end encryption: AES-256-GCM, with a key protected by your encryption password.';
	const syncWord = $derived(app.e2ee && app.unlocked ? 'Syncing and decrypting' : 'Syncing');
	const syncLabel = $derived(
		app.syncing
			? app.progress?.phase === 'fetching' && app.progress.total ? `${syncWord} ${app.progress.done} / ${app.progress.total}` : `${syncWord}…`
			: app.lastSync ? `Synced ${relativeTime(app.lastSync, now)}` : 'Not synced yet',
	);
	// How long it took is news only for a moment: 5 seconds after a sync finishes.
	let justDone = $state(false);
	$effect(() => {
		const left = (app.lastSync ?? 0) + 5000 - Date.now();
		justDone = left > 0;
		if (!justDone) return;
		const t = setTimeout(() => (justDone = false), left);
		return () => clearTimeout(t);
	});
	const took = $derived(justDone && !app.syncing && app.lastSyncMs !== null ? `took ${duration(app.lastSyncMs)}` : '');
	const progress = $derived(app.progress?.phase === 'fetching' && app.progress.total ? (app.progress.done / app.progress.total) * 100 : null);
</script>

<header class="top">
	<button class="icon-btn menu" aria-label="Open menu" onclick={onmenu}><Icon name="menu" /></button>

	<a class="brand" href="/" aria-label="Joplin WebUI">
		<Logo size={32} />
		<span class="name">Joplin WebUI</span>
		<span class="version">{import.meta.env.VITE_APP_VERSION ? `v${import.meta.env.VITE_APP_VERSION}` : 'dev'}</span>
	</a>

	<div class="search" class:shown={searchShown}>
		<span class="glass"><Icon name="search" size={16} /></span>
		<!-- While the box has the focus, the magnifier's place is a button that empties it (or, when it is empty, leaves it). -->
		<button type="button" class="clear lead" aria-label="Clear search" title="Clear search (Esc)" onpointerdown={(e) => e.preventDefault()} onclick={() => { if (!search) return searchEl?.blur(); search = ''; onsearch('', true); searchEl?.focus(); }}><Icon name="x" size={16} /></button>
		<input
			bind:this={searchEl}
			type="search"
			placeholder="Search notes…"
			aria-label="Search notes"
			bind:value={search}
			oninput={() => onsearch(search, false)}
			onkeydown={onSearchKey}
		/>
		{#if search}
			<button class="clear trail" aria-label="Clear search" title="Clear search (Esc)" onpointerdown={(e) => e.preventDefault()} onclick={() => { search = ''; onsearch('', true); searchEl?.focus(); }}><Icon name="x" size={14} /></button>
		{:else}
			<kbd>/ or Space</kbd>
		{/if}
	</div>

	<div class="right">
		{#if app.e2ee}
			{@const label = app.readableNotes ? `${app.readableNotes} note(s) are not encrypted` : 'All notes are encrypted'}
			<span class="e2ee" class:partial={!!app.readableNotes} role="img" aria-label={label} title={`${label}\n${cipherNote}`}><Icon name={app.readableNotes ? 'lockOpen' : 'lock'} size={20} /></span>
		{/if}

		<button class="icon-btn search-toggle" aria-label={searchShown ? 'Close search' : 'Open search'} title={searchShown ? 'Close search (Esc)' : 'Open search (/ or Space)'} aria-expanded={searchShown} onclick={toggleSearch}><Icon name={searchShown ? 'x' : 'search'} size={18} /></button>

		<!-- A split button: the pill starts a sync, the chevron opens a menu with "Sync" and "Resync"; the latter wipes the local copy and downloads everything again. -->
		<div class="split" class:busy={app.syncing} bind:this={splitEl}>
			<button class="sync" disabled={app.syncing} aria-busy={app.syncing} aria-label={app.syncing ? syncLabel : `Sync now. ${syncLabel}${took && `, ${took}`}`} title={app.syncing ? undefined : 'Click to sync now'} onclick={() => app.sync()}>
				<span class="sync-icon"><Icon name="refresh" size={16} /></span>
				<span class="status">{syncLabel}{#if took}<small>{took}</small>{/if}</span>
			</button>
			<button class="caret" disabled={app.syncing} aria-label="More sync options" aria-haspopup="menu" aria-expanded={syncMenu} onclick={() => (syncMenu = !syncMenu)}>
				<Icon name="chevronDown" size={14} />
			</button>
			{#if syncMenu}
				<div class="syncmenu" role="menu" tabindex="-1" onkeydown={(e) => e.key === 'Escape' && (e.stopPropagation(), (syncMenu = false))}>
					<button role="menuitem" onclick={sync}>
						<Icon name="refresh" size={20} />
						<span><b>Sync</b><small>Fetch the latest changes from the server</small></span>
					</button>
					<button role="menuitem" onclick={resync}>
						<Icon name="refreshTrash" size={20} />
						<span><b>Resync</b><small>Delete the local copy and download everything from the server again</small></span>
					</button>
				</div>
			{/if}
		</div>

		<button class="new" aria-label="New note" title={newBlocked ?? 'New note'} disabled={!!newBlocked} onclick={onnew}><Icon name="plus" size={16} /><span>New note</span></button>

		<button class="icon-btn" aria-label="Theme: {theme.value}. Click to change" title="Theme: {theme.value}" onclick={() => theme.cycle()}><Icon name={themeIcon} size={16} /></button>
	</div>

	{#if progress !== null}<div class="bar" aria-hidden="true"><span style:width="{progress}%"></span></div>{/if}
</header>

<style>
	.top { position: relative; display: flex; align-items: center; gap: 0.75rem 1rem; padding: 0.75rem 1.25rem; background: var(--bg); border-bottom: 1px solid var(--border); }
	.brand { display: flex; align-items: center; gap: 0.6rem; flex: none; color: inherit; text-decoration: none; }
	.version { font-size: 0.7rem; color: var(--muted, #888); margin-left: -0.25rem; align-self: flex-end; padding-bottom: 0.2rem; }
	.name { font-weight: 650; font-size: 1.05rem; letter-spacing: -0.01em; }

	.search { flex: 1 1 0; min-width: 0; max-width: 40rem; display: flex; align-items: center; gap: 0.6rem; height: 2.5rem; padding: 0 0.75rem; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); color: var(--muted); transition: border-color 0.12s, box-shadow 0.12s; }
	.search:focus-within { border-color: var(--accent); box-shadow: var(--ring); }
	.search input { flex: 1; min-width: 0; padding: 0; border: 0; outline: 0; background: none; box-shadow: none; }
	.search input::-webkit-search-cancel-button { display: none; }
	kbd { font: 0.72rem var(--font); padding: 0.1rem 0.4rem; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: var(--muted); white-space: nowrap; }
	.clear { display: grid; place-items: center; flex: none; border: 0; background: color-mix(in srgb, var(--danger) 16%, transparent); color: var(--danger); padding: 0.2rem; border-radius: 5px; }
	.glass { display: grid; }
	.clear.lead, .search:focus-within .glass, .search:focus-within .clear.trail { display: none; }
	.search:focus-within .clear.lead { display: grid; margin: 0 -0.2rem; }
	.clear:hover { background: color-mix(in srgb, var(--danger) 26%, transparent); }

	.right { display: flex; flex: none; align-items: center; gap: 0.5rem; margin-left: auto; }

	.e2ee { display: grid; flex: none; place-items: center; width: 2.1rem; height: 2.1rem; color: var(--success); }
	.e2ee.partial { color: var(--muted); }

	.split { position: relative; display: inline-flex; }
	.sync { display: inline-flex; align-items: center; gap: 0.5rem; height: 2.5rem; padding: 0 0.75rem; border: 1px solid var(--border); border-radius: var(--radius) 0 0 var(--radius); background: var(--bg); color: var(--text-soft); font-size: 0.85rem; transition: background 0.12s; }
	.status { display: grid; text-align: left; line-height: 1.25; }
	.status small { font-size: 0.7rem; color: var(--muted); }
	.caret { display: grid; place-items: center; width: 2rem; height: 2.5rem; padding: 0; border: 1px solid var(--border); border-left: 0; border-radius: 0 var(--radius) var(--radius) 0; background: var(--bg); color: var(--muted); transition: background 0.12s, color 0.12s; }
	.sync:hover:not(:disabled), .caret:hover:not(:disabled), .caret[aria-expanded='true'] { background: var(--hover); }
	.caret:hover:not(:disabled) { color: var(--text); }
	.sync:disabled, .caret:disabled { cursor: progress; }
	.syncmenu { position: absolute; z-index: 30; top: calc(100% + 4px); right: 0; width: 17rem; padding: 0.3rem; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface-raised); box-shadow: 0 8px 24px rgb(16 24 40 / 0.18); color: var(--text); }
	.syncmenu button { display: flex; align-items: center; gap: 0.6rem; width: 100%; padding: 0.5rem 0.6rem; border: 0; border-radius: var(--radius-sm); background: none; text-align: left; }
	.syncmenu button :global(svg) { flex: none; color: var(--success); }
	.syncmenu button + button :global(svg) { color: var(--danger); }
	.syncmenu button:hover, .syncmenu button:focus-visible { background: var(--hover); outline: none; }
	.syncmenu span { display: grid; gap: 0.1rem; }
	.syncmenu small { color: var(--muted); font-size: 0.78rem; line-height: 1.35; }
	.sync-icon { display: grid; place-items: center; color: var(--success); }
	.split.busy .sync-icon { color: var(--accent); animation: spin 0.9s linear infinite; }
	@keyframes spin { to { transform: rotate(360deg); } }

	.new { display: inline-flex; align-items: center; gap: 0.5rem; height: 2.5rem; padding: 0 1rem; border: 0; border-radius: var(--radius); background: var(--accent); color: var(--on-accent); font-weight: 600; transition: filter 0.12s; }
	.new:hover:not(:disabled) { filter: brightness(1.08); }
	.new:disabled { opacity: 0.45; cursor: not-allowed; }

	.icon-btn { display: grid; place-items: center; width: 2.1rem; height: 2.1rem; padding: 0; border: 0; background: none; border-radius: var(--radius-sm); color: var(--muted); transition: background 0.12s, color 0.12s; }
	.icon-btn:hover { background: var(--hover); color: var(--text); }
	.icon-btn.menu, .icon-btn.search-toggle { display: none; }

	.bar { position: absolute; inset: auto 0 -1px 0; height: 3px; background: var(--border); overflow: hidden; }
	.bar span { display: block; height: 100%; background: var(--accent); transition: width 0.2s var(--ease); }

	@media (max-width: 1000px) {
		.icon-btn.menu { display: grid; }
		/* The name and the shortcut hint go first, so the search box keeps a usable width. */
		.name, .version, kbd { display: none; }
	}
	@media (max-width: 700px) {
		.top { padding: 0.6rem 0.75rem; }
		.new span, .sync .status { display: none; }
		.new { padding: 0 0.7rem; }
		.sync { padding: 0 0.65rem; }
		.syncmenu { width: min(17rem, 85vw); }
		.top { gap: 0.6rem 0.5rem; }
	}
	/* While typing on a phone the box takes over the buttons' room. (Below 400px it already has a row of its own.) */
	@media (min-width: 400px) and (max-width: 700px) {
		/* They slide off the right edge while the box grows into their place; the header clips what leaves it. */
		.top { overflow-x: clip; }
		.right { max-width: 12rem; transition: max-width 0.4s var(--ease), margin 0.4s var(--ease), opacity 0.25s, visibility 0s; }
		.right > * { flex: none; }
		.top:has(.search input:focus) .right { max-width: 0; margin-left: -0.5rem; opacity: 0; visibility: hidden; transition: max-width 0.4s var(--ease), margin 0.4s var(--ease), opacity 0.25s, visibility 0s 0.4s; }
	}
	/* Too narrow for a usable box beside the buttons: an icon opens it on a row of its own. */
	@media (max-width: 399px) {
		.top { flex-wrap: wrap; }
		.icon-btn.search-toggle { display: grid; }
		.search { display: none; }
		.search.shown { display: flex; order: 3; flex-basis: 100%; max-width: none; }
	}
</style>
