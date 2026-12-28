import { describe, expect, it } from 'vitest';
import { isEncrypted, patchFolderTitle, patchNote, patchParentId, serializeResource, unserialize } from './serializer';

const id = 'a'.repeat(32);

describe('patchParentId', () => {
	const raw = `Title\n\nbody\n\nid: ${id}\nparent_id: ${'b'.repeat(32)}\nupdated_time: 2024-01-02T03:04:05.006Z\nuser_updated_time: 2024-01-02T03:04:05.006Z\nunknown_prop: keep me\ntype_: 1`;

	it('changes only the parent and updated_time', () => {
		const out = patchParentId(raw, 'c'.repeat(32), Date.parse('2025-05-06T07:08:09.010Z'));
		expect(out).toBe(
			raw.replace('b'.repeat(32), 'c'.repeat(32)).replace('updated_time: 2024-01-02T03:04:05.006Z\nuser', 'updated_time: 2025-05-06T07:08:09.010Z\nuser'),
		);
		expect(unserialize(out).parent_id).toBe('c'.repeat(32));
	});

	it('refuses something that is not a note', () => {
		expect(() => patchParentId(`Nb\n\nid: ${id}\nparent_id: \ntype_: 2`, 'c'.repeat(32), 1)).toThrow();
	});
});

describe('unserialize', () => {
	it('parses a note with a multi-line body', () => {
		const n = unserialize(`My title\n\nline1\n\nline2\n\nid: ${id}\nparent_id: ${'b'.repeat(32)}\ncreated_time: 2024-01-02T03:04:05.006Z\nis_todo: 0\ntype_: 1`);
		expect(n.title).toBe('My title');
		expect(n.body).toBe('line1\n\nline2');
		expect(n.parent_id).toBe('b'.repeat(32));
		expect(n.created_time).toBe(Date.parse('2024-01-02T03:04:05.006Z'));
		expect(n.is_todo).toBe(0);
		expect(n.type_).toBe(1);
	});

	it('parses a folder (no body)', () => {
		const f = unserialize(`Notebook\n\nid: ${id}\nparent_id: \ntype_: 2`);
		expect(f.title).toBe('Notebook');
		expect(f.body).toBeUndefined();
		expect(f.parent_id).toBe('');
	});

	it('parses an empty-body note', () => {
		const n = unserialize(`T\n\nid: ${id}\ntype_: 1`);
		expect(n.body).toBe('');
	});

	it('parses note_tag', () => {
		const nt = unserialize(`id: ${id}\nnote_id: ${'c'.repeat(32)}\ntag_id: ${'d'.repeat(32)}\ntype_: 6`);
		expect(nt.note_id).toBe('c'.repeat(32));
		expect(nt.title).toBeUndefined();
	});

	it('treats unset times (empty or "0") as 0, not a 2000-01-01 date', () => {
		const n = unserialize(`T\n\nid: ${id}\ndeleted_time: 0\ntodo_due: 0\nuser_updated_time: \ntype_: 1`);
		expect(n.deleted_time).toBe(0);
		expect(n.user_updated_time).toBe(0);
	});

	it('rejects bad ids and missing type_', () => {
		expect(() => unserialize('T\n\nid: ../x\ntype_: 2')).toThrow();
		expect(() => unserialize(`T\n\nid: ${id}`)).toThrow();
	});

	it('detects encrypted payloads', () => {
		expect(isEncrypted('JED01000022...')).toBe(true);
		expect(isEncrypted('Title\n\nid: x')).toBe(false);
		expect(isEncrypted(`id: ${id}\nencryption_cipher_text: JED01000022\nencryption_applied: 1\ntype_: 1`)).toBe(true);
		expect(isEncrypted(`Title\n\nencryption_applied: 1\n\nid: ${id}\nencryption_applied: 0\ntype_: 1`)).toBe(false);
	});
});

describe('serializeResource', () => {
	it('writes an attachment record that reads back as one', () => {
		const id = 'a'.repeat(32);
		const raw = serializeResource(id, 'My Photo.PNG', 'image/png', 1234, Date.UTC(2026, 0, 2));
		expect(raw.startsWith('My Photo.PNG\n\nid: ' + id + '\n')).toBe(true);
		expect(raw.endsWith('type_: 4')).toBe(true);
		const item = unserialize(raw);
		expect(item).toMatchObject({ id, type_: 4, title: 'My Photo.PNG', mime: 'image/png', file_extension: 'png', size: 1234, blob_updated_time: Date.UTC(2026, 0, 2) });
	});
});

describe('patchNote', () => {
	const props = [
		`id: ${id}`, `parent_id: ${'b'.repeat(32)}`, 'created_time: 2024-01-02T03:04:05.006Z', 'updated_time: 2024-01-02T03:04:05.006Z',
		'author: Me', 'is_todo: 1', 'todo_completed: 0', 'user_created_time: 2024-01-02T03:04:05.006Z', 'user_updated_time: 2024-01-02T03:04:05.006Z',
		'markup_language: 1', 'share_id: ', 'some_future_field: keep me', 'type_: 1',
	];
	const raw = `Old title\n\nold body\n\n${props.join('\n')}`;
	const now = Date.UTC(2026, 9, 29, 12, 0, 0, 123);

	it('changes title/body and the two update times, and nothing else', () => {
		const out = patchNote(raw, { title: 'New title', body: 'new body\nline 2' }, now);
		const after = out.split('\n\n').pop()!.split('\n');
		expect(after).toEqual(props.map((l) => (l.startsWith('updated_time') ? 'updated_time: 2026-10-29T12:00:00.123Z' : l.startsWith('user_updated_time') ? 'user_updated_time: 2026-10-29T12:00:00.123Z' : l)));
		const n = unserialize(out);
		expect(n.title).toBe('New title');
		expect(n.body).toBe('new body\nline 2');
		expect(n.parent_id).toBe('b'.repeat(32));
		expect(n.created_time).toBe(Date.parse('2024-01-02T03:04:05.006Z'));
		expect(n.updated_time).toBe(now);
		expect(n.user_updated_time).toBe(now);
		expect(n.some_future_field).toBe('keep me');
	});

	it('is a no-op for title/body apart from the timestamps', () => {
		const out = patchNote(raw, { title: 'Old title', body: 'old body' }, now);
		expect(out.replace(/updated_time: \S+/g, '')).toBe(raw.replace(/updated_time: \S+/g, ''));
	});

	it('round-trips awkward bodies: blank lines, trailing newlines, property-looking lines', () => {
		for (const body of ['', 'a\n\nb', 'trailing\n', 'trailing\n\n', '\n\nleading', 'key: value\ntype_: 2', '  indented  ', 'crlf\r\nline', '```\ncode\n```']) {
			const n = unserialize(patchNote(raw, { title: 'T', body }, now));
			expect(n.body).toBe(body);
			expect(n.type_).toBe(1);
			expect(n.id).toBe(id);
		}
	});

	it('keeps titles on one line, strips null bytes, and allows empty titles', () => {
		expect(unserialize(patchNote(raw, { title: ' a\nb\r\nc ', body: 'x' }, now)).title).toBe('a b c');
		expect(unserialize(patchNote(raw, { title: 'a\0b', body: 'x\0y' }, now)).body).toBe('xy');
		const n = unserialize(patchNote(raw, { title: '', body: 'x' }, now));
		expect([n.title, n.body]).toEqual(['', 'x']);
	});

	it('ignores trailing whitespace on the input and refuses non-notes', () => {
		expect(unserialize(patchNote(`${raw}\n\n`, { title: 'T', body: 'B' }, now)).body).toBe('B');
		expect(() => patchNote(`Folder\n\nid: ${id}\ntype_: 2`, { title: 'T', body: 'B' }, now)).toThrow();
		expect(() => patchNote('garbage', { title: 'T', body: 'B' }, now)).toThrow();
	});
});

describe('patchFolderTitle', () => {
	const raw = 'Old\n\nid: ' + 'a'.repeat(32) + '\nupdated_time: 2026-01-01T00:00:00.000Z\nuser_updated_time: 2026-01-01T00:00:00.000Z\nicon: x\ntype_: 2';
	it('changes the title and update times only', () => {
		const out = patchFolderTitle(raw, 'New\n', Date.UTC(2026, 5, 1));
		expect(out.startsWith('New\n\nid: ')).toBe(true);
		expect(out).toContain('updated_time: 2026-06-01T00:00:00.000Z');
		expect(out).toContain('icon: x');
		expect(unserialize(out).title).toBe('New');
	});
	it('refuses anything that is not a notebook', () => {
		expect(() => patchFolderTitle(raw.replace('type_: 2', 'type_: 5'), 'x', 0)).toThrow(/notebook/);
	});
});