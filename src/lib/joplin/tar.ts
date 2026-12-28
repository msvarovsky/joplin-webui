// Minimal reading and writing of uncompressed (ustar) tar archives: regular files only, names under 100 bytes.
export interface TarEntry {
	name: string;
	data: Blob;
}

const encoder = new TextEncoder();

function header(name: string, size: number, mtime: number): Uint8Array<ArrayBuffer> {
	const block = new Uint8Array(512);
	const write = (at: number, text: string) => block.set(encoder.encode(text), at);
	const octal = (at: number, width: number, value: number) => write(at, value.toString(8).padStart(width - 1, '0'));

	write(0, name);
	octal(100, 8, 0o644); // mode
	octal(108, 8, 0); // uid
	octal(116, 8, 0); // gid
	octal(124, 12, size);
	octal(136, 12, mtime);
	write(156, '0'); // regular file
	write(257, 'ustar\u000000');

	// The checksum is taken with its own field filled with spaces.
	write(148, '        ');
	const sum = block.reduce((a, b) => a + b, 0);
	write(148, `${sum.toString(8).padStart(6, '0')}\0 `);
	return block;
}

export function tar(entries: TarEntry[], now: Date): Blob {
	const mtime = Math.floor(now.getTime() / 1000);
	const parts: BlobPart[] = [];
	for (const { name, data } of entries) {
		parts.push(header(name, data.size, mtime), data, new Uint8Array((512 - (data.size % 512)) % 512));
	}
	parts.push(new Uint8Array(1024)); // two empty blocks end the archive
	return new Blob(parts, { type: 'application/x-tar' });
}

/** The regular files in a tar. Their data are slices of `archive`, so nothing is read until it is used. */
export async function untar(archive: Blob): Promise<TarEntry[]> {
	const decoder = new TextDecoder();
	const entries: TarEntry[] = [];
	for (let at = 0; at + 512 <= archive.size; ) {
		const block = new Uint8Array(await archive.slice(at, at + 512).arrayBuffer());
		if (block.every((b) => b === 0)) return entries;
		const field = (from: number, length: number) => decoder.decode(block.subarray(from, from + length)).split('\0')[0].trim();

		const sum = block.reduce((a, b, i) => a + (i >= 148 && i < 156 ? 32 : b), 0);
		const size = parseInt(field(124, 12) || '0', 8);
		if (parseInt(field(148, 8), 8) !== sum || !(size >= 0)) throw new Error('This is not a JEX file.');
		if (at + 512 + size > archive.size) break;

		const type = field(156, 1);
		if (type === '' || type === '0') entries.push({ name: field(0, 100).replace(/^\.\//, ''), data: archive.slice(at + 512, at + 512 + size) });
		at += 512 + Math.ceil(size / 512) * 512;
	}
	throw new Error('This file is cut short or is not a JEX file.');
}
