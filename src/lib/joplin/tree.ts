import { compareNotebookNames } from './folders';
import type { JoplinItem } from './types';

export interface FolderNode {
	folder: JoplinItem;
	children: FolderNode[];
}

const byTitle = (a: JoplinItem, b: JoplinItem) => compareNotebookNames(a.title ?? '', b.title ?? '');

/** Builds the notebook hierarchy from `parent_id`. Orphans (missing parent) are shown at the root. */
export function buildFolderTree(folders: JoplinItem[]): FolderNode[] {
	const nodes = new Map<string, FolderNode>(folders.map((f) => [f.id, { folder: f, children: [] }]));
	const roots: FolderNode[] = [];
	for (const f of folders) {
		const node = nodes.get(f.id)!;
		const parent = f.parent_id && f.parent_id !== f.id ? nodes.get(f.parent_id) : undefined;
		(parent ? parent.children : roots).push(node);
	}
	const sort = (list: FolderNode[]) => {
		list.sort((a, b) => byTitle(a.folder, b.folder));
		list.forEach((n) => sort(n.children));
	};
	sort(roots);
	return roots;
}

/** Ids of a folder and all its descendants. */
export function descendantIds(roots: FolderNode[], id: string): string[] {
	const find = (list: FolderNode[]): FolderNode | undefined => {
		for (const n of list) {
			if (n.folder.id === id) return n;
			const r = find(n.children);
			if (r) return r;
		}
	};
	const out: string[] = [];
	const walk = (n: FolderNode) => {
		out.push(n.folder.id);
		n.children.forEach(walk);
	};
	const start = find(roots);
	if (start) walk(start);
	return out;
}
