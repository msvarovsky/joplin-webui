import { describe, expect, it } from 'vitest';
import { buildFolderTree, descendantIds } from './tree';
import type { JoplinItem } from './types';

const f = (id: string, title: string, parent_id = ''): JoplinItem => ({ id, title, parent_id, type_: 2 });

describe('buildFolderTree', () => {
	const tree = buildFolderTree([f('c', 'Child', 'a'), f('b', 'beta'), f('a', 'Alpha'), f('o', 'Orphan', 'missing'), f('g', 'Grand', 'c')]);

	it('nests by parent_id, sorts case-insensitively, keeps orphans at root', () => {
		expect(tree.map((n) => n.folder.title)).toEqual(['Alpha', 'beta', 'Orphan']);
		expect(tree[0].children[0].folder.title).toBe('Child');
		expect(tree[0].children[0].children[0].folder.title).toBe('Grand');
	});

	it('collects descendants', () => {
		expect(descendantIds(tree, 'a').sort()).toEqual(['a', 'c', 'g']);
		expect(descendantIds(tree, 'nope')).toEqual([]);
	});

	it('survives a self-parent cycle', () => {
		expect(buildFolderTree([f('x', 'X', 'x')]).length).toBe(1);
	});
});
