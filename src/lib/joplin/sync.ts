// One-way (server -> browser) sync: walk the delta feed, fetch changed item
// files, parse them and upsert into the local index.
import { delta, getText, ApiError, type DeltaChange } from './client';
import { getMeta, setMeta, type JoplinDb } from './db';
import { isEncrypted, unserialize } from './serializer';
import { readStored, setServerEncryption } from './vault';
import { ModelType, type JoplinItem } from './types';

export interface SyncProgress {
	phase: 'listing' | 'fetching' | 'done';
	done: number;
	total: number;
}

export interface SyncResult {
	updated: number;
	deleted: number;
	skippedEncrypted: number;
	failed: string[];
}

const itemIdFromName = (name: string) => (/^[0-9a-zA-Z]{32}\.md$/.test(name) ? name.slice(0, 32) : null);

/** What is readable of an encrypted note: where it is and when it changed. null = not a note. */
function encryptedNote(text: string): JoplinItem | null {
	if (/^JED/.test(text)) return null;
	const { id, type_, parent_id, updated_time, deleted_time } = unserialize(text);
	return type_ === ModelType.Note ? { id, type_, parent_id, updated_time, deleted_time, encryption_applied: 1 } : null;
}

export async function mapLimit<T>(list: T[], limit: number, fn: (v: T) => Promise<void>) {
	let i = 0;
	await Promise.all(
		Array.from({ length: Math.min(limit, list.length) }, async () => {
			while (i < list.length) await fn(list[i++]);
		}),
	);
}

async function collectChanges(db: JoplinDb, onProgress: (p: SyncProgress) => void) {
	let cursor = (await getMeta<string | null>(db, 'deltaCursor')) ?? null;
	// Last change per item name wins.
	const changes = new Map<string, DeltaChange>();
	let latestCursor = cursor;

	for (;;) {
		let page;
		try {
			page = await delta(cursor);
		} catch (e) {
			// Stale cursor: start over from scratch.
			if (cursor && e instanceof ApiError && e.code === 'resyncRequired') {
				await db.items.clear();
				await setMeta(db, 'encryptedIds', []);
				cursor = null;
				latestCursor = null;
				changes.clear();
				continue;
			}
			throw e;
		}
		for (const c of page.items) {
			changes.delete(c.item_name); // to the end: the map stays in the order of each item's last change
			changes.set(c.item_name, c);
		}
		if (page.cursor) latestCursor = cursor = page.cursor;
		onProgress({ phase: 'listing', done: changes.size, total: 0 });
		if (!page.has_more) break;
	}
	// Newest first: what was worked on recently shows up while the rest is still downloading.
	return { changes: [...changes.values()].reverse(), cursor: latestCursor };
}

export interface SyncInfo {
	/** End-to-end encryption on? null = couldn't tell. Editing relies on this: we must not write plain text to an encrypted target. */
	e2ee: boolean | null;
	/** Sync format version from info.json (3+ has the Trash); null = no info.json. */
	version: number | null;
}

export async function readSyncInfo(): Promise<SyncInfo> {
	const text = await getText('info.json');
	if (text === null) return { e2ee: false, version: null }; // a target that was never synced has no info.json
	try {
		const info = JSON.parse(text);
		const e2ee = info?.e2ee;
		return {
			// No "e2ee" entry at all means encryption was never set up: off (the default in SyncInfo).
			e2ee: e2ee === undefined ? false : typeof e2ee === 'boolean' ? e2ee : typeof e2ee?.value === 'boolean' ? e2ee.value : null,
			version: typeof info?.version === 'number' ? info.version : null,
		};
	} catch {
		return { e2ee: null, version: null };
	}
}

export async function sync(db: JoplinDb, onProgress: (p: SyncProgress) => void = () => {}): Promise<SyncResult> {
	const started = Date.now();
	const result: SyncResult = { updated: 0, deleted: 0, skippedEncrypted: 0, failed: [] };
	const { changes, cursor } = await collectChanges(db, onProgress);

	// A sync only sees what changed, so the encrypted items are remembered from one sync to the next.
	const encrypted = new Set((await getMeta<string[]>(db, 'encryptedIds')) ?? []);

	const toDelete: string[] = [];
	const toFetch: string[] = [];
	for (const c of changes) {
		const id = itemIdFromName(c.item_name);
		if (!id) continue; // info.json, .resource/*, locks/, temp/
		if (c.type === 3) {
			toDelete.push(id);
			encrypted.delete(id);
		} else toFetch.push(c.item_name);
	}

	if (toDelete.length) {
		await db.items.bulkDelete(toDelete);
		result.deleted = toDelete.length;
	}

	let done = 0;
	await mapLimit(toFetch, 6, async (name) => {
		try {
			const id = name.slice(0, 32);
			const stored = await readStored(name);
			if (stored === null) return void encrypted.delete(id); // deleted since the listing
			const { text } = stored;
			if (isEncrypted(text)) {
				result.skippedEncrypted++;
				encrypted.add(id);
				// Title and body can't be read, but an encrypted note is still listed (with a lock), so keep
				// what Joplin leaves readable. Any readable copy from before it was encrypted goes away.
				const stub = encryptedNote(text);
				if (stub) await db.items.put(stub);
				else await db.items.delete(id);
				return;
			}
			encrypted.delete(id);
			const item = unserialize(text);
			if (item.type_ === ModelType.MasterKey) return;

			// This download may have started before the user changed the item here (edited, tagged, moved
			// it to the Trash...). Every local change makes updated_time newer than the server's, so an
			// older copy is stale: keep ours. The next sync brings the server up to date with it.
			const local = await db.items.get(item.id);
			if (local && (local.updated_time ?? 0) > (item.updated_time ?? 0)) return;

			// The lock icon shows how the server stores it, not how we hold it here.
			await db.items.put(stored.encrypted ? { ...item, encryption_applied: 1 } : item);
			result.updated++;
		} catch (e) {
			result.failed.push(`${name}: ${(e as Error).message}`);
		} finally {
			onProgress({ phase: 'fetching', done: ++done, total: toFetch.length });
		}
	});

	// Saved before the cursor: once that has moved on, these items aren't listed again.
	await setMeta(db, 'encryptedIds', [...encrypted]);
	await setMeta(db, 'encryptedSkipped', encrypted.size);
	// Only advance the cursor if everything was applied, so failed items are retried.
	if (result.failed.length === 0 && cursor) await setMeta(db, 'deltaCursor', cursor);
	const info = await readSyncInfo();
	await setMeta(db, 'e2ee', info.e2ee);
	setServerEncryption(info.e2ee === true);
	await setMeta(db, 'syncVersion', info.version);
	await setMeta(db, 'lastSync', Date.now());
	await setMeta(db, 'lastSyncMs', Date.now() - started);
	onProgress({ phase: 'done', done: toFetch.length, total: toFetch.length });
	return result;
}
