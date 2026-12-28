// The unlocked encryption keys, and the reading/writing of items through them. The rest of the app
// works with plain serialized items: it reads with readItem() and writes with writeItem(), which
// decrypt and encrypt as the server requires.
import { getBlob, getText, putBlob, putText } from './client';
import { decryptBytes, decryptMasterKey, decryptString, encryptBytes, encryptString, isCipherText, MissingKeyError, type Keys, type MasterKey } from './e2ee';
import { isEncrypted, unserialize } from './serializer';
import { ModelType, type JoplinItem } from './types';

const storageKey = 'joplin.keys';

let keys = new Map<string, string>();
/** The key new data is encrypted with. */
let activeKeyId = '';
/** Whether the server has encryption switched on, as of the last sync. */
let serverE2ee = false;
/** Items that were encrypted when last read: they are written back encrypted even if the flag is out of date. */
const wasEncrypted = new Set<string>();

export const isUnlocked = () => keys.size > 0;
export const setServerEncryption = (on: boolean) => void (serverE2ee = on);

/** Forgets the keys. */
export function lock() {
	keys = new Map();
	activeKeyId = '';
	wasEncrypted.clear();
	try {
		sessionStorage.removeItem(storageKey);
	} catch {
		/* storage unavailable */
	}
}

/** Brings the keys back after a page reload. They last as long as the sign-in (same tab). */
export function restoreKeys(owner: string) {
	try {
		localStorage.removeItem(`${storageKey}:${owner}`); // an earlier build could keep keys here
		const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
		if (saved?.owner !== owner) return;
		keys = new Map(saved.keys);
		activeKeyId = saved.activeKeyId;
	} catch {
		/* storage unavailable or corrupt: ask for the password again */
	}
}

/** Opens the master keys listed in the server's info.json with the encryption password. */
export async function unlock(password: string, owner: string): Promise<void> {
	const text = await getText('info.json');
	const info = text === null ? null : JSON.parse(text);
	const masterKeys: MasterKey[] = info?.masterKeys ?? [];
	if (!masterKeys.length) throw new Error('This server has no encryption key yet. Switch encryption on in a Joplin app first.');
	const active: string = info.activeMasterKeyId?.value ?? info.activeMasterKeyId ?? '';

	const opened = new Map<string, string>();
	for (const mk of masterKeys) {
		try {
			opened.set(mk.id, await decryptMasterKey(mk, password));
		} catch {
			/* an older key may have a different password */
		}
	}
	if (!opened.size || (active && !opened.has(active))) throw new Error('Wrong encryption password.');

	keys = opened;
	activeKeyId = active || [...opened.keys()][0];
	try {
		sessionStorage.setItem(storageKey, JSON.stringify({ owner, activeKeyId, keys: [...keys] }));
	} catch {
		/* storage unavailable: the keys live until the page is reloaded */
	}
}

/**
 * Turns an encrypted item file into the plain one. As in Joplin, the item is what was encrypted,
 * except for updated_time, which is the one readable outside.
 */
function open(raw: string, open: Keys): string {
	const outer = unserialize(raw);
	const plain = decryptString(String(outer.encryption_cipher_text), open);
	if (unserialize(plain).id !== outer.id) throw new Error('The encrypted item does not match its id');
	const updated = /^updated_time: .*$/m.exec(raw)?.[0];
	if (!updated) return plain;
	const at = plain.lastIndexOf('\nupdated_time: ');
	return at < 0 ? plain : plain.slice(0, at + 1) + updated + plain.slice(plain.indexOf('\n', at + 1));
}

export interface ReadItem {
	/** The plain item, or the file as stored if it can't be decrypted (see isEncrypted). */
	text: string;
	encrypted: boolean;
}

export async function readStored(name: string): Promise<ReadItem | null> {
	const raw = await getText(name);
	if (raw === null) return null;
	if (!isEncrypted(raw)) {
		wasEncrypted.delete(name);
		return { text: raw, encrypted: false };
	}
	wasEncrypted.add(name);
	if (!keys.size) return { text: raw, encrypted: true };
	try {
		return { text: open(raw, keys), encrypted: true };
	} catch (e) {
		if (e instanceof MissingKeyError) return { text: raw, encrypted: true };
		throw e;
	}
}

export async function readItem(name: string): Promise<string | null> {
	return (await readStored(name))?.text ?? null;
}

/** What Joplin leaves readable, so that items can be linked and synced without the key. */
const readableKeys = ['id', 'note_id', 'tag_id', 'parent_id', 'share_id', 'updated_time', 'deleted_time', 'type_', 'is_locked', 'extracted_resource_ids'];
const encryptableTypes: number[] = [ModelType.Note, ModelType.Folder, ModelType.Resource, ModelType.Tag, ModelType.NoteTag, ModelType.Revision];
export const isEncryptable = (type: number) => encryptableTypes.includes(type);

/** Whether writing this item has to encrypt it. Throws if it has to, but can't. */
function mustEncrypt(name: string, item: JoplinItem): boolean {
	if (!(serverE2ee || wasEncrypted.has(name)) || !encryptableTypes.includes(item.type_)) return false;
	if (Number(item.is_shared)) return false; // published notes are uploaded readable, as Joplin does
	if (item.share_id) throw new Error("This item is in a shared notebook, whose encryption this app doesn't support. Change it in a Joplin app.");
	if (!keys.has(activeKeyId)) throw new Error('Enter the encryption password first: nothing is written unencrypted.');
	return true;
}

/** Encrypts a plain serialized item the way Joplin uploads it. */
function seal(plain: string): string {
	const lines = plain.replace(/\s+$/, '').split('\n');
	let split = lines.length - 1;
	while (split >= 0 && lines[split].trim() !== '') split--;
	const kept = lines.slice(split + 1).filter((l) => readableKeys.includes(l.slice(0, l.indexOf(':'))));
	const type = kept.findIndex((l) => l.startsWith('type_:'));
	const cipherText = encryptString(plain, activeKeyId, keys);
	if (decryptString(cipherText, keys) !== plain) throw new Error('Encrypting failed its own check; nothing was written.');
	kept.splice(type, 0, `encryption_cipher_text: ${cipherText}`, 'encryption_applied: 1');
	return kept.join('\n');
}

export async function writeItem(name: string, plain: string): Promise<void> {
	const item = unserialize(plain);
	const encrypt = mustEncrypt(name, item);
	// An attachment's record says whether its file is stored encrypted.
	if (item.type_ === ModelType.Resource) plain = plain.replace(/^encryption_blob_encrypted: [01]$/m, `encryption_blob_encrypted: ${encrypt ? 1 : 0}`);
	await putText(name, encrypt ? seal(plain) : plain);
}

/** Uploads an already decrypted item readable, for switching encryption off. */
export async function writePlain(name: string, plain: string): Promise<void> {
	await putText(name, plain.replace(/^encryption_blob_encrypted: 1$/m, 'encryption_blob_encrypted: 0'));
	wasEncrypted.delete(name);
}

/** The local record of an item just written: parsed, and marked if it is stored encrypted (the lock icon). */
export function localItem(raw: string): JoplinItem {
	const item = unserialize(raw);
	return mustEncrypt(`${item.id}.md`, item) ? { ...item, encryption_applied: 1 } : item;
}

/** Uploads an attachment's content (at .resource/<id>), encrypted if the server is. */
export async function writeBlob(name: string, blob: Blob): Promise<void> {
	if (!serverE2ee) return putBlob(name, blob);
	if (!keys.has(activeKeyId)) throw new Error('Enter the encryption password first: nothing is written unencrypted.');
	const cipherText = encryptBytes(new Uint8Array(await blob.arrayBuffer()), activeKeyId, keys);
	return putBlob(name, new Blob([cipherText]));
}

/** An attachment's content, decrypted. null = missing, or encrypted with a key that isn't unlocked. */
export async function readBlob(name: string): Promise<Blob | null> {
	const blob = await getBlob(name);
	if (!blob || !isCipherText(await blob.slice(0, 45).text())) return blob;
	try {
		return new Blob([decryptBytes(await blob.text(), keys)]);
	} catch (e) {
		if (e instanceof MissingKeyError) return null;
		throw e;
	}
}
