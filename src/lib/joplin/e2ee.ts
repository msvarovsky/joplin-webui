// Joplin's end-to-end encryption format (packages/lib/services/e2ee/EncryptionService.ts).
//
//   "JED01" | metadata length (6 hex) | method (2 hex) | master key id (32 hex) | chunks
//   chunk = length (6 hex) | JSON
//
// Current Joplin apps use PBKDF2-SHA512 + AES-256-GCM, JSON {salt, iv, ct}. Older data was written
// with the SJCL library, which is only supported for reading. Everything here is plain JavaScript on
// purpose: the browser's Web Crypto isn't available when the app is opened over plain HTTP.
import { gcm } from '@noble/ciphers/aes.js';
import { pbkdf2, pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import sjcl from 'sjcl';

const Method = { KeyV1: 8, FileV1: 9, StringV1: 10, StringKeyV1: 11 } as const;
const sjclMethods = [1, 2, 3, 4, 5, 7];
/** These two ran the text through escape() before encrypting it. */
const escapedMethods = [5, 7];

const stringChunk = 65536; // UTF-16 code units
const fileChunk = 131072; // bytes

export interface MasterKey {
	id: string;
	content: string;
	encryption_method: number;
	checksum?: string;
}

/** Master key id -> the decrypted key (a hex string, used as the password of every item). */
export type Keys = ReadonlyMap<string, string>;

export class MissingKeyError extends Error {
	constructor(public keyId: string) {
		super('This item was encrypted with a key that has not been unlocked.');
	}
}

const headerPattern = /^JED01([0-9a-f]{6})([0-9a-f]{2})([0-9a-f]{32})/i;

export const isCipherText = (text: string) => headerPattern.test(text);

function parse(cipherText: string) {
	const h = headerPattern.exec(cipherText);
	if (!h) throw new Error('Not Joplin encrypted data');
	const chunks: string[] = [];
	// "JED01" and the length field are followed by that many characters of metadata.
	for (let at = 11 + parseInt(h[1], 16); at < cipherText.length; ) {
		const length = parseInt(cipherText.slice(at, at + 6), 16);
		if (Number.isNaN(length) || at + 6 + length > cipherText.length) throw new Error('The encrypted data is damaged');
		if (length) chunks.push(cipherText.slice(at + 6, at + 6 + length));
		at += 6 + length;
	}
	return { method: parseInt(h[2], 16), keyId: h[3].toLowerCase(), chunks };
}

const toBase64 = (bytes: Uint8Array) => {
	let s = '';
	for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(s);
};
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// Not TextEncoder/TextDecoder: a chunk may end in the middle of a surrogate pair, which has to survive.
function toUtf16(s: string): Uint8Array {
	const out = new Uint8Array(s.length * 2);
	const view = new DataView(out.buffer);
	for (let i = 0; i < s.length; i++) view.setUint16(i * 2, s.charCodeAt(i), true);
	return out;
}
function fromUtf16(bytes: Uint8Array): string {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let s = '';
	for (let i = 0; i < bytes.length; i += 2) s += String.fromCharCode(view.getUint16(i, true));
	return s;
}

const derivation = (iterations: number) => ({ c: iterations, dkLen: 32 });

function openChunk(json: string, password: string, iterations = 3): Uint8Array {
	const { salt, iv, ct } = JSON.parse(json);
	const key = pbkdf2(sha512, utf8ToBytes(password), fromBase64(salt), derivation(iterations));
	return gcm(key, fromBase64(iv)).decrypt(fromBase64(ct));
}

function sealChunk(data: Uint8Array, password: string): string {
	const salt = randomBytes(32);
	const iv = randomBytes(12);
	const key = pbkdf2(sha512, utf8ToBytes(password), salt, derivation(3));
	return JSON.stringify({ salt: toBase64(salt), iv: toBase64(iv), ct: toBase64(gcm(key, iv).encrypt(data)) });
}

function openSjcl(method: number, json: string, password: string): string {
	const plain = sjcl.json.decrypt(password, json);
	return escapedMethods.includes(method) ? unescape(plain) : plain;
}

function keyFor(keys: Keys, id: string): string {
	const key = keys.get(id);
	if (!key) throw new MissingKeyError(id);
	return key;
}

export function decryptString(cipherText: string, keys: Keys): string {
	const { method, keyId, chunks } = parse(cipherText);
	const key = keyFor(keys, keyId);
	if (method === Method.StringV1) return chunks.map((c) => fromUtf16(openChunk(c, key))).join('');
	if (sjclMethods.includes(method)) return chunks.map((c) => openSjcl(method, c, key)).join('');
	throw new Error(`Unsupported encryption method ${method}`);
}

export function decryptBytes(cipherText: string, keys: Keys): Uint8Array<ArrayBuffer> {
	const { method, keyId, chunks } = parse(cipherText);
	const key = keyFor(keys, keyId);
	let parts: Uint8Array[];
	if (method === Method.FileV1) parts = chunks.map((c) => openChunk(c, key));
	// SJCL encrypted the file as base64 text.
	else if (sjclMethods.includes(method)) parts = [fromBase64(chunks.map((c) => openSjcl(method, c, key)).join(''))];
	else throw new Error(`Unsupported encryption method ${method}`);

	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.length;
	}
	return out;
}

const hex = (n: number, width: number) => n.toString(16).padStart(width, '0');

function assemble(method: number, keyId: string, chunks: string[]): string {
	return `JED01${hex(34, 6)}${hex(method, 2)}${keyId}` + chunks.map((c) => hex(c.length, 6) + c).join('');
}

export function encryptString(plain: string, keyId: string, keys: Keys): string {
	const key = keyFor(keys, keyId);
	const chunks: string[] = [];
	for (let at = 0; at < plain.length; at += stringChunk) chunks.push(sealChunk(toUtf16(plain.slice(at, at + stringChunk)), key));
	return assemble(Method.StringV1, keyId, chunks);
}

export function encryptBytes(data: Uint8Array, keyId: string, keys: Keys): string {
	const key = keyFor(keys, keyId);
	const chunks: string[] = [];
	for (let at = 0; at < data.length; at += fileChunk) chunks.push(sealChunk(data.subarray(at, at + fileChunk), key));
	return assemble(Method.FileV1, keyId, chunks);
}

/** A new master key, in the form info.json holds it: 256 random bytes, locked with the password. */
export async function createMasterKey(id: string, password: string, now: number) {
	const salt = randomBytes(32);
	const iv = randomBytes(12);
	const derived = await pbkdf2Async(sha512, utf8ToBytes(password), salt, derivation(220000));
	const ct = gcm(derived, iv).encrypt(randomBytes(256));
	return {
		checksum: '',
		encryption_method: Method.KeyV1 as number,
		content: JSON.stringify({ salt: toBase64(salt), iv: toBase64(iv), ct: toBase64(ct) }),
		created_time: now,
		updated_time: now,
		source_application: 'joplin-webui',
		hasBeenUsed: true,
		id,
	};
}

/** Opens a master key with the user's encryption password; throws if the password is wrong. */
export async function decryptMasterKey(mk: MasterKey, password: string): Promise<string> {
	const method = mk.encryption_method;
	let key: string;
	if (method === Method.KeyV1 || method === Method.StringKeyV1) {
		const { salt, iv, ct } = JSON.parse(mk.content);
		const derived = await pbkdf2Async(sha512, utf8ToBytes(password), fromBase64(salt), derivation(220000));
		const aad = method === Method.StringKeyV1 ? Uint8Array.of(method) : undefined;
		const plain = gcm(derived, fromBase64(iv), aad).decrypt(fromBase64(ct));
		key = method === Method.KeyV1 ? bytesToHex(plain) : fromUtf16(plain);
	} else if (sjclMethods.includes(method)) {
		key = openSjcl(method, mk.content, password);
		if (method === 2 && mk.checksum && bytesToHex(sha256(utf8ToBytes(key))) !== mk.checksum) throw new Error('Wrong password');
	} else throw new Error(`Unsupported encryption method ${method}`);

	hexToBytes(key); // a master key is always a hex string
	return key;
}
