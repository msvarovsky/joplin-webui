<script lang="ts">
	import { app } from '#lib/app.svelte.ts';
	import { bytesToMb, formatBytes, mbToBytes } from '#lib/format.ts';
	import { createUser, updateUser, type AdminPatch, type ManagedUser } from '#lib/joplin/users.ts';
	import Dialog from '#lib/Dialog.svelte';
	import Icon from '#lib/Icon.svelte';
	import PasswordInput from '#lib/PasswordInput.svelte';

	let { users, onchange }: { users: ManagedUser[]; onchange: () => Promise<void> } = $props();

	let query = $state('');
	const shown = $derived(
		users
			.filter((u) => `${u.full_name} ${u.email}`.toLowerCase().includes(query.trim().toLowerCase()))
			.sort((a, b) => (a.full_name || a.email).localeCompare(b.full_name || b.email)),
	);

	// "Default" means "use whatever the server is configured with" (stored as null).
	type Tri = 'default' | '1' | '0';
	const toTri = (n: number | null): Tri => (n === null ? 'default' : n ? '1' : '0');
	const fromTri = (t: Tri): number | null => (t === 'default' ? null : Number(t));

	let editing = $state<ManagedUser | null>(null);
	let creating = $state(false);
	let busy = $state(false);
	let error = $state('');

	let fullName = $state('');
	let email = $state('');
	let isAdmin = $state(false);
	let canUpload = $state<'1' | '0'>('1');
	let canShare = $state<Tri>('default');
	let canReceive = $state<Tri>('default');
	let maxItem = $state('');
	let maxTotal = $state('');
	let password = $state('');

	const isSelf = $derived(!!editing && editing.id === app.session?.user_id);
	const open = $derived(!!editing || creating);

	function reset() {
		error = '';
		password = '';
	}

	function openEdit(u: ManagedUser) {
		reset();
		editing = u;
		fullName = u.full_name;
		email = u.email;
		isAdmin = u.is_admin;
		canUpload = u.can_upload === 0 ? '0' : '1';
		canShare = toTri(u.can_share_folder);
		canReceive = toTri(u.can_receive_folder);
		maxItem = bytesToMb(u.max_item_size);
		maxTotal = bytesToMb(u.max_total_item_size);
	}

	function openCreate() {
		reset();
		creating = true;
		fullName = email = '';
	}

	function close() {
		if (busy) return;
		editing = null;
		creating = false;
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		busy = true;
		error = '';
		try {
			if (creating) {
				await createUser({ email: email.trim(), full_name: fullName.trim(), password: password || undefined });
			} else if (editing) {
				const u = editing;
				const patch: AdminPatch = {};
				if (fullName.trim() !== u.full_name) patch.full_name = fullName.trim();
				if (email.trim() !== u.email) patch.email = email.trim();
				if (isAdmin !== u.is_admin) patch.is_admin = isAdmin ? 1 : 0;
				if (Number(canUpload) !== (u.can_upload ?? 1)) patch.can_upload = Number(canUpload);
				if (fromTri(canShare) !== u.can_share_folder) patch.can_share_folder = fromTri(canShare);
				if (fromTri(canReceive) !== u.can_receive_folder) patch.can_receive_folder = fromTri(canReceive);
				const mi = mbToBytes(maxItem);
				const mt = mbToBytes(maxTotal);
				if (mi !== u.max_item_size) patch.max_item_size = mi;
				if (mt !== u.max_total_item_size) patch.max_total_item_size = mt;
				if (password) patch.password = password;

				if (Object.keys(patch).length) {
					await updateUser(u.id, patch);
					if (u.id === app.session?.user_id && patch.email) app.updateSessionEmail(patch.email);
				}
			}
			editing = null;
			creating = false;
			await onchange();
		} catch (err) {
			error = (err as Error).message.trim();
			if (creating) await onchange(); // the user may exist even though a later step failed
		} finally {
			busy = false;
		}
	}

	const usage = (u: ManagedUser) =>
		u.max_total_item_size ? `${formatBytes(u.total_item_size)} of ${formatBytes(u.max_total_item_size)}` : formatBytes(u.total_item_size);
	const created = (ms: number) => new Date(ms).toLocaleDateString(undefined, { dateStyle: 'medium' });
</script>

<section class="card" aria-labelledby="users-h">
	<div class="head">
		<div>
			<h2 id="users-h">Users</h2>
			<p class="lead">{users.length} {users.length === 1 ? 'account' : 'accounts'} on this server. Only administrators see this.</p>
		</div>
		<button class="btn primary" onclick={openCreate}><Icon name="plus" size={16} />New user</button>
	</div>

	<input class="control search" type="search" placeholder="Search by name or email…" aria-label="Search users" bind:value={query} />

	<ul class="list">
		{#each shown as u (u.id)}
			<li>
				<div class="who">
					<strong>{u.full_name || '(no name)'}</strong>
					<span class="mail">{u.email}</span>
					<span class="badges">
						{#if u.is_admin}<span class="badge accent"><Icon name="shield" size={11} />Admin</span>{/if}
						{#if !u.enabled}<span class="badge warn">Disabled</span>{/if}
						{#if !u.email_confirmed}<span class="badge">Email not confirmed</span>{/if}
						{#if u.must_set_password}<span class="badge">Must set password</span>{/if}
						{#if u.can_upload === 0}<span class="badge warn">Uploads off</span>{/if}
					</span>
				</div>
				<div class="meta"><span>{usage(u)}</span><span>Since {created(u.created_time)}</span></div>
				<button class="btn" aria-label="Edit {u.email}" onclick={() => openEdit(u)}><Icon name="pencil" size={15} />Edit</button>
			</li>
		{:else}
			<li class="none">No users match.</li>
		{/each}
	</ul>
</section>

<Dialog {open} wide title={creating ? 'New user' : `Edit ${editing?.email ?? ''}`} onclose={close}>
	<form id="user-form" onsubmit={save}>
		<div class="field">
			<label for="u-name">Full name</label>
			<input id="u-name" class="control" bind:value={fullName} />
		</div>
		<div class="field">
			<label for="u-email">Email</label>
			<input id="u-email" class="control" type="email" bind:value={email} required />
		</div>

		{#if editing}
			<label class="check">
				<input type="checkbox" bind:checked={isAdmin} disabled={isSelf} />
				<span>Administrator{#if isSelf}<small>You can't remove your own admin rights.</small>{/if}</span>
			</label>

			<div class="grid">
				<div class="field">
					<label for="u-upload">Can upload</label>
					<select id="u-upload" class="control" bind:value={canUpload}><option value="1">Yes</option><option value="0">No</option></select>
				</div>
				<div class="field">
					<label for="u-share">Can share notebooks</label>
					<select id="u-share" class="control" bind:value={canShare}><option value="default">Default</option><option value="1">Yes</option><option value="0">No</option></select>
				</div>
				<div class="field">
					<label for="u-receive">Can receive shared notebooks</label>
					<select id="u-receive" class="control" bind:value={canReceive}><option value="default">Default</option><option value="1">Yes</option><option value="0">No</option></select>
				</div>
				<span></span>
				<div class="field">
					<label for="u-max-item">Max item size (MB)</label>
					<input id="u-max-item" class="control" inputmode="decimal" placeholder="Default" bind:value={maxItem} />
				</div>
				<div class="field">
					<label for="u-max-total">Max total size (MB)</label>
					<input id="u-max-total" class="control" inputmode="decimal" placeholder="Default" bind:value={maxTotal} />
				</div>
			</div>
			<p class="help">Leave a size empty, or pick “Default”, to use the server's own setting.</p>
		{/if}

		<div class="field">
			<label for="u-pass">{creating ? 'Password (optional)' : 'New password (optional)'}</label>
			<PasswordInput id="u-pass" bind:value={password} autocomplete="new-password" />
			<p class="help">
				{creating
					? "If you leave it empty the user must set one from the link in the email the server sends them, so the server needs email set up."
					: 'Leave empty to keep the current password.'}
			</p>
		</div>
		{#if error}<p class="note-msg error" role="alert"><Icon name="alert" size={16} />{error}</p>{/if}
	</form>
	{#snippet actions()}
		<button class="btn" onclick={close} disabled={busy}>Cancel</button>
		<button class="btn primary" type="submit" form="user-form" disabled={busy}>{busy ? 'Saving…' : creating ? 'Create user' : 'Save changes'}</button>
	{/snippet}
</Dialog>

<style>
	.head { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
	.head .lead { margin-bottom: 0.8rem; }
	.search { margin-bottom: 0.8rem; }
	.list { list-style: none; margin: 0; padding: 0; border: 1px solid var(--border); border-radius: var(--radius); }
	li { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 1rem; padding: 0.75rem 1rem; }
	li + li { border-top: 1px solid var(--border); }
	li.none { color: var(--muted); display: block; }
	.who { display: grid; gap: 0.1rem; min-width: 0; }
	.mail { color: var(--muted); font-size: 0.85rem; overflow: hidden; text-overflow: ellipsis; }
	.badges { display: flex; flex-wrap: wrap; gap: 0.3rem; margin-top: 0.25rem; }
	.badges:empty { display: none; }
	.meta { display: grid; justify-items: end; font-size: 0.8rem; color: var(--muted); font-variant-numeric: tabular-nums; }

	form { display: grid; gap: 0.9rem; margin-top: 0.5rem; }
	.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.9rem; }
	.check { display: flex; align-items: flex-start; gap: 0.6rem; }
	.check input { margin-top: 0.25rem; }
	.check small { display: block; color: var(--muted); }

	@media (max-width: 700px) {
		li { grid-template-columns: minmax(0, 1fr) auto; }
		.meta { display: none; }
		.grid { grid-template-columns: 1fr; }
		.head { flex-direction: column; }
	}
</style>
