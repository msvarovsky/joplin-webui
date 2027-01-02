// Global app state: session, local DB handle, sync status, folder/tag lists.
import { goto } from '$app/navigation';
import { loadSession, saveSession, login as apiLogin, setUnauthorizedHandler, type Session } from '#lib/joplin/client.ts';
import { rememberServer } from '#lib/joplin/servers.ts';
import { openDb, getMeta, setMeta, type JoplinDb } from '#lib/joplin/db.ts';
import * as vault from '#lib/joplin/vault.ts';
import { readSyncInfo, sync, type SyncProgress } from '#lib/joplin/sync.ts';
import { allOfType } from '#lib/joplin/queries.ts';
import { spreadHues } from '#lib/joplin/tags.ts';
import type { TagChange } from '#lib/joplin/edit.ts';
import { toast } from '#lib/toast.svelte.ts';
import { buildFolderTree, type FolderNode } from '#lib/joplin/tree.ts';
import { ModelType, type JoplinItem } from '#lib/joplin/types.ts';

class App {
	session = $state<Session | null>(null);
	tree = $state<FolderNode[]>([]);
	tags = $state<JoplinItem[]>([]);
	/** The colour of each tag's chip, kept apart from one another like the notebooks'. */
	tagHues = $derived(spreadHues(this.tags));
	/** Notes per notebook (direct children only) and in total, excluding the trash. */
	counts = $state<Record<string, number>>({});
	totalNotes = $state(0);
	trashedNotes = $state(0);
	/** Tags of each note, by note id, sorted by title. */
	tagsByNote = $state<Record<string, JoplinItem[]>>({});
	/** Notes per tag, counting only notes that exist and aren't in the Trash (what filtering on the tag lists). */
	tagCounts = $state<Record<string, number>>({});
	/** Notes per tag that are in the Trash. */
	tagTrashCounts = $state<Record<string, number>>({});
	/** Bumped when only tags were reloaded (`version` is for everything). */
	tagVersion = $state(0);
	/** Tag changes on their way to the server. */
	tagsSaving = $state(0);
	private liveNotes = new Set<string>();
	private trashedNoteIds = new Set<string>();
	folderById = $state<Record<string, JoplinItem>>({});
	/** The colour of each notebook's icon, when notebook colours are switched on. */
	notebookHues = $derived(spreadHues(Object.values(this.folderById)));
	syncing = $state(false);
	progress = $state<SyncProgress | null>(null);
	syncError = $state<string | null>(null);
	failed = $state<string[]>([]);
	encryptedSkipped = $state(0);
	lastSync = $state<number | null>(null);
	lastSyncMs = $state<number | null>(null); // how long that sync took
	/** Whether the sync target is end-to-end encrypted; null = unknown. */
	e2ee = $state<boolean | null>(null);
	/** Notes, live or trashed, that the server still stores readable. */
	readableNotes = $state(0);
	/** Whether the encryption password has been entered, so the keys are at hand. */
	unlocked = $state(false);
	/** The user closed the password prompt; the sidebar still offers it. */
	unlockDismissed = $state(false);
	/** Sync format version of the server (info.json); null = unknown. The Trash needs 3+. */
	syncVersion = $state<number | null>(null);
	/** Why notes can't be edited right now, or null if they can. */
	get editBlockedReason(): string | null {
		if (this.e2ee && !this.unlocked) return 'This server uses end-to-end encryption. Enter the encryption password to edit.';
		if (this.encryptedSkipped && !this.unlocked) return 'Some items are encrypted. Enter the encryption password to edit.';
		if (this.e2ee === null) return 'Editing is unavailable until the first sync completes.';
		return null;
	}

	/** Why notes and notebooks can't be deleted right now, or null if they can. Deleting means "move to the Trash". */
	get deleteBlockedReason(): string | null {
		if (this.editBlockedReason) return this.editBlockedReason;
		if (this.syncVersion !== null && this.syncVersion < 3) {
			return "This server's sync format is older than Joplin's Trash, so a deletion made here wouldn't reach your other apps. Delete in Joplin instead.";
		}
		return null;
	}

	/** Bumped after every sync so views re-query the local DB. */
	version = $state(0);
	db: JoplinDb | null = null;
	/** The password signed in with, kept in memory only (gone on reload): it is also what encryption uses. */
	private signInPassword = $state('');
	get knowsSignInPassword(): boolean {
		return !!this.signInPassword;
	}

	constructor() {
		setUnauthorizedHandler(() => void this.logout());
	}

	/** Restores the session from sessionStorage. Returns false if the user must log in. */
	async restore(): Promise<boolean> {
		if (this.db && this.session) return true;
		const s = loadSession();
		if (!s) return false;
		this.session = s;
		this.db = openDb(s.server, s.user_id);
		await this.openVault();
		await this.reload();
		return true;
	}

	async login(server: string, email: string, password: string) {
		const s = await apiLogin(server, email, password);
		saveSession(s);
		rememberServer(s.server);
		this.session = s;
		this.db = openDb(s.server, s.user_id);
		this.unlockDismissed = false;
		this.signInPassword = password;
		// Every sign-in downloads everything again. A sync from before a sign-out may still be running
		// and writing into the local copy, so let it finish before emptying it.
		while (this.syncing) await new Promise((r) => setTimeout(r, 100));
		await this.db.items.clear();
		await this.db.meta.clear();
		await this.openVault();
		// Ask for the encryption password straight away, not only after everything is downloaded.
		try {
			const { e2ee } = await readSyncInfo();
			await setMeta(this.db, 'e2ee', e2ee);
			if (e2ee && !this.unlocked) await this.unlockWithSignIn(password);
		} catch {
			/* the first sync finds out */
		}
		await this.reload();
	}

	/** The sign-in password, checked with the server. Pass what the user typed if it isn't at hand. */
	async confirmSignInPassword(typed = ''): Promise<string> {
		const password = typed || this.signInPassword;
		if (!this.session) throw new Error('Sign in first.');
		try {
			await apiLogin(this.session.server, this.session.email, password);
		} catch (e) {
			this.signInPassword = ''; // changed since: ask for it
			throw new Error(`The sign-in password could not be checked: ${(e as Error).message}`);
		}
		this.signInPassword = password;
		return password;
	}

	/** If the encryption password is the same as the sign-in one, nothing more has to be typed. */
	private async unlockWithSignIn(password: string) {
		try {
			await vault.unlock(password, this.owner);
		} catch {
			return; // a different password: the prompt asks for it
		}
		await setMeta(this.db!, 'holdsDecrypted', true);
		await setMeta(this.db!, 'deltaCursor', null); // download again, this time readable
		this.unlocked = true;
	}

	/** Which account the keys kept for this tab belong to. */
	private get owner() {
		return `${this.session?.server}|${this.session?.user_id}`;
	}

	private async openVault() {
		vault.restoreKeys(this.owner);
		this.unlocked = vault.isUnlocked();
		// Decrypted notes left behind by an earlier sign-in don't stay readable without the password.
		if (!this.unlocked) await this.forgetDecrypted();
		else await setMeta(this.db!, 'holdsDecrypted', true);
		vault.setServerEncryption((await getMeta<boolean | null>(this.db!, 'e2ee')) === true);
	}

	private async forgetDecrypted() {
		if (!this.db || !(await getMeta<boolean>(this.db, 'holdsDecrypted'))) return;
		await this.db.items.clear();
		await this.db.meta.clear();
	}

	/** Opens the encryption keys and downloads everything again, this time readable. */
	async unlock(password: string) {
		if (!this.db) return;
		await vault.unlock(password, this.owner);
		await setMeta(this.db, 'holdsDecrypted', true);
		while (this.syncing) await new Promise((r) => setTimeout(r, 100));
		await setMeta(this.db, 'deltaCursor', null);
		this.unlocked = true;
		await this.sync();
	}

	async logout() {
		vault.lock();
		this.unlocked = false;
		this.signInPassword = '';
		// No note stays in the browser after signing out.
		await this.db?.items.clear();
		await this.db?.meta.clear();
		saveSession(null);
		this.session = null;
		this.tree = [];
		this.tags = [];
		this.counts = {};
		this.totalNotes = 0;
		this.trashedNotes = 0;
		this.tagsByNote = {};
		this.tagCounts = {};
		this.tagTrashCounts = {};
		this.folderById = {};
		await goto('/login');
	}

	/** After the user changes their own email, keep the session (and what the sidebar shows) in step. */
	updateSessionEmail(email: string) {
		if (!this.session) return;
		this.session = { ...this.session, email };
		saveSession(this.session);
	}

	/** Forget the local copy of this account's notes and download everything again. */
	async resetLocal() {
		if (!this.db) return;
		await this.db.items.clear();
		await this.db.meta.clear();
		if (this.unlocked) await setMeta(this.db, 'holdsDecrypted', true);
		await this.reload();
		await this.sync();
	}

	async reload() {
		if (!this.db) return;
		// Notebooks in the Trash are hidden (their notes carry their own deleted_time).
		const folders = (await allOfType(this.db, ModelType.Folder)).filter((f) => !f.deleted_time);
		this.tree = buildFolderTree(folders);
		this.folderById = Object.fromEntries(folders.map((f) => [f.id, f]));

		const counts: Record<string, number> = {};
		let total = 0;
		let trashed = 0;
		const liveNotes = new Set<string>();
		const trashedNotes = new Set<string>();
		let readable = 0;
		await this.db.items.where('type_').equals(ModelType.Note).each((n) => {
			if (!n.encryption_applied) readable++;
			if (n.deleted_time) return void (trashed++, trashedNotes.add(n.id));
			total++;
			liveNotes.add(n.id);
			if (n.parent_id) counts[n.parent_id] = (counts[n.parent_id] ?? 0) + 1;
		});
		this.counts = counts;
		this.readableNotes = readable;
		this.totalNotes = total;
		this.liveNotes = liveNotes;
		this.trashedNoteIds = trashedNotes;
		this.trashedNotes = trashed;
		await this.loadTags();
		this.lastSync = (await getMeta<number>(this.db, 'lastSync')) ?? null;
		this.lastSyncMs = (await getMeta<number>(this.db, 'lastSyncMs')) ?? null;
		this.encryptedSkipped = (await getMeta<number>(this.db, 'encryptedSkipped')) ?? 0;
		this.e2ee = (await getMeta<boolean | null>(this.db, 'e2ee')) ?? null;
		this.syncVersion = (await getMeta<number | null>(this.db, 'syncVersion')) ?? null;
		this.version++;
	}

	/** Refreshes what a tag change touches, without reading every note again. */
	async reloadTags() {
		if (!this.db) return;
		await this.loadTags();
		this.tagVersion++;
	}

	/** Shows a tag change at once; if the server then refuses it, shows it undone and says why. */
	async showTagChange(change: TagChange | null) {
		if (!change) return;
		this.tagsSaving++;
		change.saved
			.catch(async (e) => {
				await this.reloadTags();
				toast.show(`Tag change not saved: ${(e as Error).message.trim()}`);
			})
			.finally(() => this.tagsSaving--);
		await this.reloadTags();
	}

	private async loadTags() {
		if (!this.db) return;
		this.tags = (await allOfType(this.db, ModelType.Tag)).sort((a, b) => (a.title ?? '').localeCompare(b.title ?? ''));
		const tagById = new Map(this.tags.map((t) => [t.id, t]));
		const byNote: Record<string, JoplinItem[]> = {};
		const tagCounts: Record<string, number> = {};
		const tagTrashCounts: Record<string, number> = {};
		for (const l of await allOfType(this.db, ModelType.NoteTag)) {
			const t = l.tag_id ? tagById.get(l.tag_id) : undefined;
			if (!t || !l.note_id) continue;
			const list = (byNote[l.note_id] ??= []);
			if (!list.includes(t)) {
				list.push(t); // two devices can link the same note and tag twice
				if (this.liveNotes.has(l.note_id)) tagCounts[t.id] = (tagCounts[t.id] ?? 0) + 1;
				else if (this.trashedNoteIds.has(l.note_id)) tagTrashCounts[t.id] = (tagTrashCounts[t.id] ?? 0) + 1;
			}
		}
		for (const list of Object.values(byNote)) list.sort((a, b) => (a.title ?? '').localeCompare(b.title ?? ''));
		this.tagsByNote = byNote;
		this.tagCounts = tagCounts;
		this.tagTrashCounts = tagTrashCounts;
	}

	async sync() {
		if (!this.db || this.syncing) return;
		this.syncing = true;
		this.syncError = null;
		const db = this.db;
		// Show what has arrived while the rest is still downloading (and being decrypted).
		let shownAt = Date.now();
		let showing: Promise<void> | null = null;
		try {
			const r = await sync(this.db, (p) => {
				this.progress = p;
				// Showing it reloads and redraws the whole list, so the longer the list, the less often.
				if (p.phase !== 'fetching' || !p.done || showing || Date.now() - shownAt < Math.max(500, this.totalNotes * 3)) return;
				showing = this.reload().finally(() => {
					shownAt = Date.now();
					showing = null;
				});
			});
			this.failed = r.failed;
		} catch (e) {
			this.syncError = (e as Error).message;
		} finally {
			await (showing as Promise<void> | null)?.catch(() => {}); // it must not finish after the final reload
			// Signed out while this was running: it may have written into the emptied copy.
			if (!this.session) {
				await db.items.clear();
				await db.meta.clear();
			}
			this.syncing = false;
			this.progress = null;
			await this.reload();
		}
	}
}

export const app = new App();

/** "Work / Projects" for a notebook id. */
export function folderPath(id: string | undefined): string[] {
	const out: string[] = [];
	for (let f = id ? app.folderById[id] : undefined, guard = 0; f && guard < 50; f = f.parent_id ? app.folderById[f.parent_id] : undefined, guard++) {
		out.unshift(f.title ?? '');
	}
	return out;
}
