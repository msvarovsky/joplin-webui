// Restoring a JEX backup. Everything is added under a new notebook with new ids, so nothing already on the
// server is overwritten. The one thing shared with what is there is a tag of the same name, which is reused.
import { deleteItem } from './client';
import { writeBlob, writeItem } from './vault';
import type { JoplinDb } from './db';
import { withSyncLock } from './edit';
import { allOfType } from './queries';
import { isEncrypted, newItemId, serializeFolder, unserialize } from './serializer';
import { mapLimit } from './sync';
import { untar } from './tar';
import { ModelType, type JoplinItem } from './types';

interface Parsed {
	item: JoplinItem;
	raw: string;
}

export interface BackupContents {
	items: Parsed[];
	/** Attachment files by the id they have in the backup. */
	files: Map<string, Blob>;
	notes: number;
	attachments: number;
	/** Encrypted items, which can't be restored from here. */
	encrypted: number;
}

const restorable: number[] = [ModelType.Note, ModelType.Folder, ModelType.Resource, ModelType.Tag, ModelType.NoteTag];

/** Reads and checks the whole file, so that a damaged one is refused before anything is written. */
export async function readBackup(file: Blob): Promise<BackupContents> {
	const out: BackupContents = { items: [], files: new Map(), notes: 0, attachments: 0, encrypted: 0 };

	for (const { name, data } of await untar(file)) {
		const attachment = /^resources\/([0-9a-f]{32})(\.[^/]*)?$/i.exec(name);
		if (attachment) out.files.set(attachment[1], data);
		if (!/^[0-9a-f]{32}\.md$/i.test(name)) continue;

		const raw = await data.text();
		if (isEncrypted(raw)) {
			out.encrypted++;
			continue;
		}
		let item: JoplinItem;
		try {
			item = unserialize(raw);
		} catch (e) {
			throw new Error(`The backup has a damaged item (${name}): ${(e as Error).message}`);
		}
		if (item.encryption_applied) out.encrypted++;
		else if (item.id && restorable.includes(item.type_)) out.items.push({ item, raw });
	}

	out.notes = out.items.filter((p) => p.item.type_ === ModelType.Note).length;
	out.attachments = out.items.filter((p) => p.item.type_ === ModelType.Resource && out.files.has(p.item.id)).length;
	if (!out.items.some((p) => p.item.type_ === ModelType.Note || p.item.type_ === ModelType.Folder)) throw new Error('There are no notes or notebooks in this file.');
	return out;
}

/** Changes property lines of a serialized item, and in a note the ":/<id>" links of its text. */
function rewrite(raw: string, props: Record<string, string>, ids?: Map<string, string>): string {
	const lines = raw.replace(/\s+$/, '').split('\n');
	let split = lines.length - 1;
	while (split >= 0 && lines[split].trim() !== '') split--;

	const head = lines.slice(0, split + 1).map((l) => (ids ? l.replace(/:\/([0-9a-f]{32})/gi, (all, id) => (ids.has(id) ? `:/${ids.get(id)}` : all)) : l));
	const tail = lines.slice(split + 1).map((l) => {
		const key = l.slice(0, l.indexOf(':'));
		return Object.hasOwn(props, key) ? `${key}: ${props[key]}` : l;
	});
	return [...head, ...tail].join('\n');
}

const pad = (n: number) => String(n).padStart(2, '0');

export function restoreTitle(now = new Date()): string {
	return `Restored ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/**
 * Uploads the backup into a new top-level notebook called `title`. If anything fails, what was
 * already uploaded is removed again. The caller syncs afterwards to see the result.
 */
export async function restoreBackup(db: JoplinDb, backup: BackupContents, title: string, onProgress: (done: number, total: number) => void = () => {}): Promise<void> {
	const of = (type: ModelType) => backup.items.filter((p) => p.item.type_ === type);
	const ids = new Map(backup.items.map((p) => [p.item.id, newItemId()]));
	const rootId = newItemId();

	// A tag that is already there (by name) is used instead of adding a second one.
	const tagIds = new Map((await allOfType(db, ModelType.Tag)).map((t) => [(t.title ?? '').toLowerCase(), t.id]));
	const newTags = of(ModelType.Tag).filter((p) => {
		const key = (p.item.title ?? '').toLowerCase();
		const existing = tagIds.get(key);
		if (existing) ids.set(p.item.id, existing);
		else tagIds.set(key, ids.get(p.item.id)!);
		return !existing;
	});

	const present = (type: ModelType) => new Set(of(type).map((p) => p.item.id));
	const folders = present(ModelType.Folder);
	const notes = present(ModelType.Note);
	const tags = present(ModelType.Tag);

	const copy = (p: Parsed, extra: Record<string, string> = {}, links?: Map<string, string>) => ({
		name: `${ids.get(p.item.id)}.md`,
		data: rewrite(p.raw, { id: ids.get(p.item.id)!, is_shared: '0', share_id: '', ...extra }, links),
	});
	// A parent that isn't in the backup (or is the top level) becomes the new notebook.
	const parent = (p: Parsed) => (folders.has(p.item.parent_id ?? '') ? ids.get(p.item.parent_id!)! : rootId);

	const files = of(ModelType.Resource).filter((p) => backup.files.has(p.item.id));
	const links = of(ModelType.NoteTag).filter((p) => notes.has(p.item.note_id ?? '') && tags.has(p.item.tag_id ?? ''));

	// In this order nothing ever points at something that isn't there yet.
	const stages: { name: string; data: string | Blob }[][] = [
		[{ name: `${rootId}.md`, data: serializeFolder(rootId, title, '', Date.now()) }],
		files.map((p) => ({ name: `.resource/${ids.get(p.item.id)}`, data: backup.files.get(p.item.id)! })),
		of(ModelType.Resource).map((p) => copy(p)),
		of(ModelType.Folder).map((p) => copy(p, { parent_id: parent(p) })),
		newTags.map((p) => copy(p)),
		of(ModelType.Note).map((p) => copy(p, { parent_id: parent(p) }, ids)),
		links.map((p) => copy(p, { note_id: ids.get(p.item.note_id!)!, tag_id: ids.get(p.item.tag_id!)! })),
	];
	const total = stages.reduce((n, s) => n + s.length, 0);

	await withSyncLock(async () => {
		const written: string[] = [];
		let failure: Error | null = null;
		let done = 0;

		for (const stage of stages) {
			// Errors are collected, not thrown, so that no upload is still running when the clean-up starts.
			await mapLimit(stage, 4, async ({ name, data }) => {
				if (failure) return;
				written.push(name);
				try {
					await (typeof data === 'string' ? writeItem(name, data) : writeBlob(name, data));
					onProgress(++done, total);
				} catch (e) {
					failure ??= e as Error;
				}
			});
			if (failure) break;
		}

		if (!failure) return;
		let left = 0;
		await mapLimit(written, 4, (name) => deleteItem(name).catch(() => void left++));
		const reason = (failure as Error).message.trim();
		throw new Error(left ? `${reason}. Part of the backup was uploaded and couldn't be removed; delete the notebook “${title}”.` : `${reason}. Nothing was restored.`);
	});
}
