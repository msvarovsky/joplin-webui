import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
const client = vi.hoisted(() => ({
	acquireSyncLock: vi.fn(),
	releaseSyncLock: vi.fn(),
	getText: vi.fn(),
	putText: vi.fn(),
	deleteItem: vi.fn(),
}));
vi.mock('./client', () => client);

import { ConflictError, deleteNotePermanently, renameFolder, saveNote } from './edit';
import { ModelType } from './types';

const id = 'a'.repeat(32);
const t0 = Date.UTC(2026, 0, 1);
const serverNote = (updated: number, title = 'Old', body = 'old body') =>
	`${title}\n\n${body}\n\nid: ${id}\nparent_id: ${'b'.repeat(32)}\nupdated_time: ${new Date(updated).toISOString()}\nuser_updated_time: ${new Date(updated).toISOString()}\nspecial: keep\ntype_: 1`;
const db = { items: { put: vi.fn() } } as never;

beforeEach(() => {
	calls.length = 0;
	vi.clearAllMocks();
	client.acquireSyncLock.mockImplementation(async () => void calls.push('lock'));
	client.releaseSyncLock.mockImplementation(async () => void calls.push('unlock'));
	client.getText.mockImplementation(async () => (calls.push('get'), serverNote(t0)));
	client.putText.mockImplementation(async () => void calls.push('put'));
});

describe('saveNote', () => {
	it('locks, reads, writes, unlocks - in that order - and stores the saved note locally', async () => {
		const saved = await saveNote(db, id, { title: 'New', body: 'new body' }, { baseUpdatedTime: t0 });
		expect(calls).toEqual(['lock', 'get', 'put', 'unlock']);
		expect(client.putText).toHaveBeenCalledWith(`${id}.md`, expect.stringContaining('special: keep'));
		expect(saved.title).toBe('New');
		expect(saved.body).toBe('new body');
		expect(saved.updated_time).toBeGreaterThan(t0);
		expect((db as { items: { put: ReturnType<typeof vi.fn> } }).items.put).toHaveBeenCalledWith(saved);
	});

	it('reports a conflict without writing when the note changed on the server, and still unlocks', async () => {
		client.getText.mockImplementation(async () => serverNote(t0 + 5000, 'Theirs', 'their body'));
		const err = await saveNote(db, id, { title: 'Mine', body: 'my body' }, { baseUpdatedTime: t0 }).catch((e) => e);
		expect(err).toBeInstanceOf(ConflictError);
		expect(err.remote.title).toBe('Theirs');
		expect(client.putText).not.toHaveBeenCalled();
		expect(calls).toEqual(['lock', 'unlock']);
	});

	it('overwrites on request, with a timestamp newer than the remote one even if our clock is behind', async () => {
		const future = Date.now() + 3_600_000;
		client.getText.mockImplementation(async () => serverNote(future));
		const saved = await saveNote(db, id, { title: 'Mine', body: 'b' }, { baseUpdatedTime: t0, overwrite: true });
		expect(client.putText).toHaveBeenCalledOnce();
		expect(saved.updated_time).toBe(future + 1);
	});

	it('explains an exclusive lock held by another app, and writes nothing', async () => {
		client.acquireSyncLock.mockRejectedValue(Object.assign(new Error('Cannot acquire lock...'), { code: 'hasExclusiveLock', status: 409 }));
		await expect(saveNote(db, id, { title: 'x', body: 'y' }, { baseUpdatedTime: t0 })).rejects.toThrow(/upgrade/);
		expect(client.getText).not.toHaveBeenCalled();
		expect(client.putText).not.toHaveBeenCalled();
	});

	it('refuses deleted and encrypted notes, releasing the lock each time', async () => {
		client.getText.mockResolvedValueOnce(null);
		await expect(saveNote(db, id, { title: 'x', body: 'y' }, { baseUpdatedTime: t0 })).rejects.toThrow(/no longer exists/);
		client.getText.mockResolvedValueOnce(`id: ${id}\nencryption_cipher_text: JED01000022\nencryption_applied: 1\ntype_: 1`);
		await expect(saveNote(db, id, { title: 'x', body: 'y' }, { baseUpdatedTime: t0 })).rejects.toThrow(/encrypted/);
		expect(client.putText).not.toHaveBeenCalled();
		expect(client.releaseSyncLock).toHaveBeenCalledTimes(2);
	});

	it('releases the lock when the upload fails, and does not touch the local copy', async () => {
		client.putText.mockRejectedValue(new Error('403 read-only'));
		await expect(saveNote(db, id, { title: 'x', body: 'y' }, { baseUpdatedTime: t0 })).rejects.toThrow('403 read-only');
		expect(calls).toEqual(['lock', 'get', 'unlock']);
		expect((db as { items: { put: ReturnType<typeof vi.fn> } }).items.put).not.toHaveBeenCalled();
	});
});

describe('renameFolder', () => {
	const serverFolder = (updated: number, title = 'Old', extra = 'icon: keep') =>
		`${title}\n\nid: ${id}\nupdated_time: ${new Date(updated).toISOString()}\nuser_updated_time: ${new Date(updated).toISOString()}\nparent_id: \n${extra}\ndeleted_time: 0\ntype_: 2`;
	const local = { id, type_: 2, title: 'Old', updated_time: t0 };
	const withLocal = (item: unknown) => ({ items: { put: vi.fn(), get: vi.fn(async () => item) } }) as never;

	it('rewrites only the title and update times, keeping every other property', async () => {
		client.getText.mockImplementation(async () => serverFolder(t0));
		const saved = await renameFolder(withLocal(local), id, '  /New name ');
		const written = client.putText.mock.calls[0][1] as string;
		expect(written.startsWith('New name\n\nid:')).toBe(true);
		expect(written).toContain('icon: keep');
		expect(written).toContain('type_: 2');
		expect(saved.title).toBe('New name');
		expect(saved.updated_time).toBeGreaterThan(t0);
	});

	it('refuses, without writing, when the notebook changed on the server', async () => {
		client.getText.mockImplementation(async () => serverFolder(t0 + 5000, 'Theirs'));
		await expect(renameFolder(withLocal(local), id, 'Mine')).rejects.toThrow(/changed on the server/);
		expect(client.putText).not.toHaveBeenCalled();
	});

	it('rejects an empty or reserved name before touching the server', async () => {
		await expect(renameFolder(withLocal(local), id, '  ')).rejects.toThrow(/Enter a notebook name/);
		await expect(renameFolder(withLocal(local), id, 'Conflicts')).rejects.toThrow(/reserved/);
		expect(client.acquireSyncLock).not.toHaveBeenCalled();
	});

	it('does nothing when the name is unchanged', async () => {
		await renameFolder(withLocal(local), id, 'Old');
		expect(client.acquireSyncLock).not.toHaveBeenCalled();
	});
});

describe('deleteNotePermanently', () => {
	const link = { id: 'c'.repeat(32), type_: ModelType.NoteTag, note_id: id, tag_id: 'd'.repeat(32) };
	// deleted_time is plain milliseconds, unlike the other times
	const trashed = () => serverNote(t0).replace('type_: 1', `deleted_time: ${t0}\ntype_: 1`);
	const makeDb = () => ({ items: { where: () => ({ equals: () => ({ toArray: async () => [link] }) }), bulkDelete: vi.fn() } });

	it('deletes the tag links, then the note, on the server and locally', async () => {
		const local = makeDb();
		client.getText.mockResolvedValue(trashed());
		client.deleteItem.mockImplementation(async (name: string) => void calls.push(`delete ${name}`));
		await deleteNotePermanently(local as never, id);
		expect(calls).toEqual(['lock', `delete ${link.id}.md`, `delete ${id}.md`, 'unlock']);
		expect(local.items.bulkDelete).toHaveBeenCalledWith([link.id, id]);
	});

	it('refuses a note that is no longer in the Trash, deleting nothing', async () => {
		const local = makeDb();
		await expect(deleteNotePermanently(local as never, id)).rejects.toThrow(/no longer in the Trash/);
		expect(client.deleteItem).not.toHaveBeenCalled();
		expect(local.items.bulkDelete).not.toHaveBeenCalled();
		expect(client.releaseSyncLock).toHaveBeenCalledOnce();
	});

	it('just tidies up locally when the note is already gone from the server', async () => {
		const local = makeDb();
		client.getText.mockResolvedValue(null);
		await deleteNotePermanently(local as never, id);
		expect(client.deleteItem).toHaveBeenCalledTimes(1); // only the tag link
		expect(local.items.bulkDelete).toHaveBeenCalledWith([link.id, id]);
	});
});
