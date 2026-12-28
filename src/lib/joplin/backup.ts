// A backup of the whole account as a JEX file (Joplin's export format), which the Joplin apps can import:
// a tar holding each item as "<id>.md" and each attachment as "resources/<id>.<ext>".
// It is read from the server rather than from the local index, so every item is stored exactly as the
// server has it, including the properties this app doesn't know about.
import { delta } from './client';
import { readBlob, readItem } from './vault';
import { isEncrypted, unserialize } from './serializer';
import { mapLimit } from './sync';
import { tar, type TarEntry } from './tar';
import { ModelType } from './types';

export interface Backup {
	blob: Blob;
	fileName: string;
	notes: number;
	attachments: number;
	/** Items left out because they are encrypted, which this app can't read. */
	encrypted: number;
	/** Attachments whose record is there but whose file isn't on the server. */
	missingFiles: number;
}

// What Joplin itself puts in an export. Revisions, settings and master keys are not part of one.
const exported: number[] = [ModelType.Note, ModelType.Folder, ModelType.Resource, ModelType.Tag, ModelType.NoteTag];

export async function itemNames(): Promise<string[]> {
	// The last change to each name wins. Without a cursor the feed lists everything there is.
	const types = new Map<string, number>();
	let cursor: string | null = null;
	for (;;) {
		const page = await delta(cursor);
		for (const c of page.items) types.set(c.item_name, c.type);
		cursor = page.cursor ?? cursor;
		if (!page.has_more) break;
	}
	return [...types].filter(([name, type]) => type !== 3 && /^[0-9a-f]{32}\.md$/i.test(name)).map(([name]) => name);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Throws if anything can't be downloaded: a backup that is silently incomplete is worse than none. */
export async function createBackup(onProgress: (done: number, total: number) => void = () => {}): Promise<Backup> {
	const names = await itemNames();
	const entries: TarEntry[] = [];
	const result = { notes: 0, attachments: 0, encrypted: 0, missingFiles: 0 };
	let done = 0;

	await mapLimit(names, 6, async (name) => {
		const text = await readItem(name);
		if (text !== null) {
			if (isEncrypted(text)) result.encrypted++;
			else {
				const item = unserialize(text);
				if (exported.includes(item.type_)) {
					// The file in the backup is readable, whatever the server's copy is.
					entries.push({ name, data: new Blob([item.type_ === ModelType.Resource ? text.replace(/^encryption_blob_encrypted: 1$/m, 'encryption_blob_encrypted: 0') : text]) });
					if (item.type_ === ModelType.Note) result.notes++;
					if (item.type_ === ModelType.Resource) {
						const file = await readBlob(`.resource/${item.id}`);
						const ext = String(item.file_extension ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 10);
						if (file) {
							entries.push({ name: `resources/${item.id}${ext && `.${ext}`}`, data: file });
							result.attachments++;
						} else result.missingFiles++;
					}
				}
			}
		}
		onProgress(++done, names.length);
	});

	if (!entries.length) throw new Error(result.encrypted ? "Everything on this server is encrypted, which this app can't read." : 'There is nothing to back up yet.');

	entries.sort((a, b) => a.name.localeCompare(b.name));
	const now = new Date();
	const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
	return { ...result, blob: tar(entries, now), fileName: `joplin-backup-${stamp}.jex` };
}
