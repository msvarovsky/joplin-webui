// Port of BaseItem.unserialize (packages/lib/models/BaseItem.ts) from Joplin,
// Copyright (c) Laurent Cozic, AGPL-3.0-or-later (https://github.com/laurent22/joplin).
// Layout: "title\n\nbody\n\nkey: value\n...\ntype_: N". Properties are read
// from the bottom up until the first blank line.
import { ModelType, type JoplinItem } from './types';

// deleted_time is NOT an ISO date like the other times: Joplin writes it as plain milliseconds
// ("deleted_time: 1793300000000"; 0 = not deleted). Reading it as a date made trashed items look alive.
const timeFields = ['created_time', 'updated_time', 'user_created_time', 'user_updated_time'];
const numberFields = ['is_todo', 'todo_completed', 'todo_due', 'encryption_applied', 'type_', 'is_shared', 'latitude', 'longitude', 'altitude', 'deleted_time', 'size', 'blob_updated_time', 'encryption_blob_encrypted'];

/**
 * Is this item file end-to-end encrypted? Joplin uploads an ordinary property list with
 * "encryption_applied: 1" and the cipher text ("JED01...") in encryption_cipher_text; title and body
 * are inside the cipher text. Only the property block counts, so a note that merely mentions it doesn't.
 */
export function isEncrypted(content: string): boolean {
	if (/^JED\d\d/.test(content)) return true;
	const lines = content.trimEnd().split('\n');
	for (let i = lines.length - 1; i >= 0 && lines[i].trim() !== ''; i--) {
		if (lines[i].trim() === 'encryption_applied: 1') return true;
	}
	return false;
}

function unescapeValue(v: string): string {
	return v.replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\\n/g, '\\n').replace(/\\\r/g, '\\r');
}

export function unserialize(content: string): JoplinItem {
	const lines = content.split('\n');
	const props: Record<string, string> = {};
	let bodyLines: string[] = [];

	for (let i = lines.length - 1; i >= 0; i--) {
		const line = lines[i].trim();
		if (line === '') {
			bodyLines = lines.slice(0, i);
			break;
		}
		const p = line.indexOf(':');
		if (p < 0) throw new Error(`Invalid property format: ${line}`);
		props[line.substring(0, p).trim()] = line.substring(p + 1).trim();
	}

	if (!props.type_) throw new Error('Missing required property: type_');
	const type = Number(props.type_);

	const out: JoplinItem = { id: '', type_: type };
	if (bodyLines.length) out.title = bodyLines.splice(0, 2)[0];
	if (type === ModelType.Note) out.body = bodyLines.join('\n');

	for (const [k, v] of Object.entries(props)) {
		if (k.endsWith('_') && k !== 'type_') continue;
		if (k === 'type_') continue;
		// Times are ISO strings, but unset ones are '' or a bare '0' (e.g. "deleted_time: 0").
		if (timeFields.includes(k)) out[k] = v && v !== '0' ? Date.parse(v) || 0 : 0;
		else if (numberFields.includes(k)) out[k] = v === '' ? 0 : Number(v);
		else out[k] = unescapeValue(v);
	}

	if (out.id && !/^[a-fA-F0-9]{32}$/.test(out.id)) throw new Error(`Invalid item ID: ${out.id}`);
	return out;
}

export interface NoteEdit {
	title: string;
	body: string;
}

/**
 * Applies an edit to the serialized form of a note, as returned by the server.
 *
 * Only the title, the body and the two "updated" timestamps change. Every other
 * property line is kept verbatim (including ones this app doesn't know about), so
 * editing here can't drop data that other Joplin apps rely on.
 */
export function patchNote(raw: string, edit: NoteEdit, now: number): string {
	const lines = raw.replace(/\s+$/, '').split('\n');

	// Properties are everything after the last blank line (same rule as unserialize()).
	let split = -1;
	for (let i = lines.length - 1; i >= 0; i--) {
		if (lines[i].trim() === '') {
			split = i;
			break;
		}
	}
	const props = split < 0 ? [] : lines.slice(split + 1);
	if (!props.some((l) => l.trim() === `type_: ${ModelType.Note}`)) throw new Error('Not a serialized Joplin note');

	const time = new Date(now).toISOString();
	const patched = props.map((l) => (/^(updated_time|user_updated_time):/.test(l) ? `${l.slice(0, l.indexOf(':'))}: ${time}` : l));

	// Titles are a single line; the server rejects null bytes.
	const title = edit.title.replace(/[\r\n]+/g, ' ').replace(/\0/g, '').trim();
	const body = edit.body.replace(/\0/g, '');

	return [title, body, patched.join('\n')].filter((part, i) => i !== 1 || part !== '').join('\n\n');
}

/** A new random item id: 32 hex characters, like the ones the Joplin apps generate. */
export function newItemId(): string {
	return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timeProps(now: number): string[] {
	const t = new Date(now).toISOString();
	return [`created_time: ${t}`, `updated_time: ${t}`, `user_created_time: ${t}`, `user_updated_time: ${t}`];
}

export function serializeTag(id: string, title: string, now: number): string {
	return [title, ['id: ' + id, ...timeProps(now), 'encryption_cipher_text: ', 'encryption_applied: 0', 'is_shared: 0', 'parent_id: ', 'user_data: ', `type_: ${ModelType.Tag}`].join('\n')].join('\n\n');
}

/** The record for an attachment (its bytes are stored separately at .resource/<id>). The title is the file name. */
export function serializeResource(id: string, fileName: string, mime: string, size: number, now: number): string {
	const title = fileName.replace(/[\r\n\0]+/g, ' ').trim() || 'image';
	const ext = /\.([a-z0-9]{1,10})$/i.exec(title)?.[1].toLowerCase() ?? '';
	return [title, [
		`id: ${id}`, `mime: ${mime}`, 'filename: ', ...timeProps(now), `file_extension: ${ext}`,
		'encryption_cipher_text: ', 'encryption_applied: 0', 'encryption_blob_encrypted: 0', `size: ${size}`,
		'is_shared: 0', 'share_id: ', 'master_key_id: ', 'user_data: ', `blob_updated_time: ${now}`, `type_: ${ModelType.Resource}`,
	].join('\n')].join('\n\n');
}

export function serializeNoteTag(id: string, noteId: string, tagId: string, now: number): string {
	return ['id: ' + id, `note_id: ${noteId}`, `tag_id: ${tagId}`, ...timeProps(now), 'encryption_cipher_text: ', 'encryption_applied: 0', 'is_shared: 0', `type_: ${ModelType.NoteTag}`].join('\n');
}

/** Renames a serialized tag or notebook: only the title and the two update times change; every other line is kept verbatim. */
function patchTitle(raw: string, type: ModelType, what: string, title: string, now: number): string {
	const lines = raw.replace(/\s+$/, '').split('\n');
	let split = -1;
	for (let i = lines.length - 1; i >= 0; i--) {
		if (lines[i].trim() === '') {
			split = i;
			break;
		}
	}
	const props = split < 0 ? [] : lines.slice(split + 1);
	if (!props.some((l) => l.trim() === `type_: ${type}`)) throw new Error(`Not a serialized Joplin ${what}`);

	const time = new Date(now).toISOString();
	const patched = props.map((l) => (/^(updated_time|user_updated_time):/.test(l) ? `${l.slice(0, l.indexOf(':'))}: ${time}` : l));
	const clean = title.replace(/[\r\n\0]+/g, ' ').trim();
	return [clean, patched.join('\n')].join('\n\n');
}

export const patchTagTitle = (raw: string, title: string, now: number) => patchTitle(raw, ModelType.Tag, 'tag', title, now);
/** Re-parents a serialized notebook ('' = top level): only `parent_id` and the two update times change. */
export function patchFolderParent(raw: string, parentId: string, now: number): string {
	const lines = raw.replace(/\s+$/, '').split('\n');
	let split = -1;
	for (let i = lines.length - 1; i >= 0; i--) {
		if (lines[i].trim() === '') {
			split = i;
			break;
		}
	}
	const props = split < 0 ? [] : lines.slice(split + 1);
	if (!props.some((l) => l.trim() === `type_: ${ModelType.Folder}`)) throw new Error('Not a serialized Joplin notebook');
	const time = new Date(now).toISOString();
	const patched = props.map((l) =>
		l.startsWith('parent_id:') ? `parent_id: ${parentId}` : /^(updated_time|user_updated_time):/.test(l) ? `${l.slice(0, l.indexOf(':'))}: ${time}` : l,
	);
	return [...lines.slice(0, split + 1), ...patched].join('\n');
}

export const patchFolderTitle = (raw: string, title: string, now: number) => patchTitle(raw, ModelType.Folder, 'notebook', title, now);

/**
 * A brand-new note, in the layout the server itself stores (the same property order and defaults the
 * Joplin apps write). Title/body are cleaned exactly as for an edit by going through patchNote().
 */
export function serializeNewNote(id: string, parentId: string, edit: NoteEdit, now: number): string {
	const t = new Date(now).toISOString();
	const props = [
		`id: ${id}`, `parent_id: ${parentId}`, `created_time: ${t}`, `updated_time: ${t}`,
		'is_conflict: 0', 'latitude: 0.00000000', 'longitude: 0.00000000', 'altitude: 0.0000',
		'author: ', 'source_url: ', 'is_todo: 0', 'todo_due: 0', 'todo_completed: 0',
		'source: joplin-webui', 'source_application: joplin-webui', 'application_data: ', 'order: 0',
		`user_created_time: ${t}`, `user_updated_time: ${t}`,
		'encryption_cipher_text: ', 'encryption_applied: 0', 'markup_language: 1',
		'is_shared: 0', 'share_id: ', 'conflict_original_id: ', 'master_key_id: ', 'user_data: ', 'deleted_time: 0',
		`type_: ${ModelType.Note}`,
	];
	return patchNote(`\n\n${props.join('\n')}`, edit, now);
}

/** A new notebook (folder), in the layout the server stores. `parentId` '' = top level. */
export function serializeFolder(id: string, title: string, parentId: string, now: number): string {
	const t = new Date(now).toISOString();
	const clean = title.replace(/[\r\n\0]+/g, ' ').trim();
	return [
		clean,
		[
			`id: ${id}`, `created_time: ${t}`, `updated_time: ${t}`, `user_created_time: ${t}`, `user_updated_time: ${t}`,
			'encryption_cipher_text: ', 'encryption_applied: 0', `parent_id: ${parentId}`, 'is_shared: 0', 'share_id: ',
			'master_key_id: ', 'icon: ', 'user_data: ', 'deleted_time: 0', `type_: ${ModelType.Folder}`,
		].join('\n'),
	].join('\n\n');
}

/** Moves a serialized note to another notebook: only `parent_id` and `updated_time` change; every other line is kept verbatim. */
export function patchParentId(raw: string, parentId: string, now: number): string {
	const lines = raw.replace(/\s+$/, '').split('\n');
	let split = -1;
	for (let i = lines.length - 1; i >= 0; i--) {
		if (lines[i].trim() === '') {
			split = i;
			break;
		}
	}
	const props = split < 0 ? [] : lines.slice(split + 1);
	if (!props.some((l) => l.trim() === `type_: ${ModelType.Note}`)) throw new Error('Not a serialized Joplin note');

	const patched = props.map((l) =>
		l.startsWith('parent_id:') ? `parent_id: ${parentId}` : l.startsWith('updated_time:') ? `updated_time: ${new Date(now).toISOString()}` : l,
	);
	return [...lines.slice(0, split + 1), ...patched].join('\n');
}

/**
 * Moves a note or notebook to the Trash (deletedTime = now in ms) or restores it (0), the way the Joplin
 * apps do: only `deleted_time` and `updated_time` change; everything else, including the parent, is kept.
 */
export function patchDeletedTime(raw: string, deletedTime: number, now: number): string {
	const lines = raw.replace(/\s+$/, '').split('\n');
	let split = -1;
	for (let i = lines.length - 1; i >= 0; i--) {
		if (lines[i].trim() === '') {
			split = i;
			break;
		}
	}
	const props = split < 0 ? [] : lines.slice(split + 1);
	if (!props.some((l) => l.trim() === `type_: ${ModelType.Note}` || l.trim() === `type_: ${ModelType.Folder}`)) throw new Error('Not a serialized Joplin note or notebook');

	let patched = props.map((l) =>
		l.startsWith('deleted_time:') ? `deleted_time: ${deletedTime}` : l.startsWith('updated_time:') ? `updated_time: ${new Date(now).toISOString()}` : l,
	);
	// Items written before the Trash existed have no deleted_time line: add it just above type_.
	if (!patched.some((l) => l.startsWith('deleted_time:'))) {
		const at = patched.findIndex((l) => l.startsWith('type_:'));
		patched = [...patched.slice(0, at), `deleted_time: ${deletedTime}`, ...patched.slice(at)];
	}
	return [...lines.slice(0, split + 1), ...patched].join('\n');
}
