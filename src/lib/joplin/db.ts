// Local index of the user's items, built from the server's delta feed.
import Dexie, { type Table } from 'dexie';
import type { JoplinItem } from './types';

export interface MetaRow {
	key: string;
	value: unknown;
}

class JoplinDb extends Dexie {
	items!: Table<JoplinItem, string>;
	meta!: Table<MetaRow, string>;

	constructor(name: string) {
		super(`joplin-webui-${name}`);
		const schema = {
			items: 'id, type_, parent_id, updated_time, note_id, tag_id',
			meta: 'key',
		};
		this.version(1).stores(schema);
		// v2: deleted_time used to be read as a date, so anything already in the Trash was stored as alive.
		// Dropping the local copy makes the next sync download everything again, correctly.
		this.version(2).stores(schema).upgrade(async (tx) => {
			await tx.table('items').clear();
			await tx.table('meta').clear();
		});
		// v3: encrypted items used to be forgotten after the sync that skipped them. Downloading
		// everything once more finds them all again.
		this.version(3).stores(schema).upgrade(async (tx) => {
			await tx.table('items').clear();
			await tx.table('meta').clear();
		});
		// v5: encrypted items weren't recognised and were stored as blank ones. Download everything again.
		this.version(5).stores(schema).upgrade(async (tx) => {
			await tx.table('items').clear();
			await tx.table('meta').clear();
		});
	}
}

let current: { name: string; db: JoplinDb } | null = null;

/** One local database per server + user, so switching servers or accounts never mixes data. */
export function openDb(server: string, userId: string): JoplinDb {
	const name = `${server}|${userId}`;
	if (current?.name !== name) {
		current?.db.close();
		current = { name, db: new JoplinDb(name) };
	}
	return current.db;
}

export type { JoplinDb };

export async function getMeta<T>(db: JoplinDb, key: string): Promise<T | undefined> {
	return (await db.meta.get(key))?.value as T | undefined;
}
export async function setMeta(db: JoplinDb, key: string, value: unknown) {
	await db.meta.put({ key, value });
}
