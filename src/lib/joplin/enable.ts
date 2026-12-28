// Switching end-to-end encryption on and off, the way a Joplin app does it. On: a master key protected
// by the user's password goes into info.json, and everything already on the server is uploaded again,
// encrypted. Off: info.json says so and everything is uploaded again, readable; the keys stay, so it can
// be switched on again. info.json goes first, so that other apps follow; an interrupted run leaves a
// mix, and encryptExisting() / decryptExisting() pick up where it stopped.
import { itemNames } from './backup';
import { acquireSyncLock, getBlob, getText, putBlob, putText, releaseSyncLock } from './client';
import { createMasterKey, decryptMasterKey, isCipherText, type MasterKey } from './e2ee';
import { isEncrypted, newItemId, unserialize } from './serializer';
import { mapLimit } from './sync';
import { ModelType } from './types';
import { isEncryptable, isUnlocked, readBlob, readStored, setServerEncryption, writeBlob, writeItem, writePlain } from './vault';

/** Holds a sync lock for as long as `fn` runs (the server expires one that isn't renewed). */
async function locked<T>(fn: () => Promise<T>): Promise<T> {
	const id = newItemId();
	await acquireSyncLock(id);
	const renew = setInterval(() => void acquireSyncLock(id).catch(() => {}), 60_000);
	try {
		return await fn();
	} finally {
		clearInterval(renew);
		await releaseSyncLock(id).catch(() => {});
	}
}

async function readInfo() {
	const text = await getText('info.json');
	if (text === null) throw new Error('This server has never been synced by a Joplin app. Sync one first.');
	const info = JSON.parse(text);
	if (!(info.version >= 3)) throw new Error("This server's sync format is too old. Upgrade it with a Joplin app first.");
	return info;
}

export async function enableEncryption(password: string): Promise<void> {
	await locked(async () => {
		const info = await readInfo();
		if (info.e2ee?.value) throw new Error('Encryption is already on.');
		const masterKeys: MasterKey[] = info.masterKeys ?? [];

		// Encryption may have been on before: keep using that key if this is its password.
		let keyId = '';
		for (const mk of masterKeys) {
			if (await decryptMasterKey(mk, password).then(() => true, () => false)) {
				keyId = mk.id;
				break;
			}
		}
		const now = Date.now();
		if (!keyId) {
			const mk = await createMasterKey(newItemId(), password, now);
			await decryptMasterKey(mk, password); // never publish a key that can't be opened again
			masterKeys.push(mk);
			keyId = mk.id;
		}

		info.masterKeys = masterKeys;
		info.activeMasterKeyId = { value: keyId, updatedTime: now };
		info.e2ee = { value: true, updatedTime: now };
		await putText('info.json', JSON.stringify(info, null, '\t'));
		setServerEncryption(true);
	});
}

export interface EncryptResult {
	encrypted: number;
	/** Items in shared notebooks, which are left as they are. */
	shared: number;
}

/** Encrypts whatever on the server is still readable. The keys must be unlocked. */
export async function encryptExisting(onProgress: (done: number, total: number) => void = () => {}): Promise<EncryptResult> {
	return locked(async () => {
		if (!(await readInfo()).e2ee?.value) throw new Error('Encryption is not switched on.');
		setServerEncryption(true);
		const names = await itemNames();
		const result: EncryptResult = { encrypted: 0, shared: 0 };
		let done = 0;

		await mapLimit(names, 4, async (name) => {
			const raw = await getText(name);
			if (raw !== null && !isEncrypted(raw)) {
				const item = unserialize(raw);
				if (isEncryptable(item.type_) && !Number(item.is_shared)) {
					if (item.share_id) result.shared++;
					else {
						if (item.type_ === ModelType.Resource) {
							// The file first: a record must not claim an encrypted file that isn't there yet.
							const file = await getBlob(`.resource/${item.id}`);
							if (file && !isCipherText(await file.slice(0, 45).text())) await writeBlob(`.resource/${item.id}`, file);
						}
						await writeItem(name, raw);
						result.encrypted++;
					}
				}
			}
			onProgress(++done, names.length);
		});
		return result;
	});
}

export async function disableEncryption(): Promise<void> {
	if (!isUnlocked()) throw new Error('Enter the encryption password first.');
	await locked(async () => {
		const info = await readInfo();
		info.e2ee = { value: false, updatedTime: Date.now() };
		await putText('info.json', JSON.stringify(info, null, '\t'));
		setServerEncryption(false);
	});
}

export interface DecryptResult {
	decrypted: number;
	/** Items no unlocked key opens, which stay encrypted. */
	unreadable: number;
}

/** Uploads whatever on the server is still encrypted in readable form. The keys must be unlocked. */
export async function decryptExisting(onProgress: (done: number, total: number) => void = () => {}): Promise<DecryptResult> {
	return locked(async () => {
		if ((await readInfo()).e2ee?.value) throw new Error('Encryption is still switched on.');
		if (!isUnlocked()) throw new Error('Enter the encryption password first.');
		setServerEncryption(false);
		const names = await itemNames();
		const result: DecryptResult = { decrypted: 0, unreadable: 0 };
		let done = 0;

		await mapLimit(names, 4, async (name) => {
			const stored = await readStored(name);
			if (stored?.encrypted) {
				if (isEncrypted(stored.text)) result.unreadable++;
				else {
					const item = unserialize(stored.text);
					let fileOk = true;
					if (item.type_ === ModelType.Resource) {
						// The file first, as when encrypting: an interrupted run is simply repeated.
						const file = await getBlob(`.resource/${item.id}`);
						if (file && isCipherText(await file.slice(0, 45).text())) {
							const plain = await readBlob(`.resource/${item.id}`);
							if (plain) await putBlob(`.resource/${item.id}`, plain);
							else fileOk = false;
						}
					}
					if (fileOk) {
						await writePlain(name, stored.text);
						result.decrypted++;
					} else result.unreadable++;
				}
			}
			onProgress(++done, names.length);
		});
		return result;
	});
}
