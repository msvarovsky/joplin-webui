import type { JoplinDb } from './db';
import { defaultFuzzyOptions, isFullMatch, scoreNote, searchableBody, tagsText, type FuzzyOptions } from './fuzzy';
import { ModelType, type JoplinItem } from './types';

export interface NoteQuery {
	folderIds?: string[];
	/** Only notes carrying every one of these tags. */
	tagIds?: string[];
	notTagIds?: string[];
	text?: string;
	/** Match the text loosely (diacritics, typos, partial titles) and rank by relevance. Off: every term must appear as plain text. */
	fuzzy?: boolean | FuzzyOptions;
	sort?: NoteSort;
	/** List the notes in the Trash instead of the live ones. */
	trashed?: boolean;
}

export type SortField = 'updated' | 'created' | 'title';

export interface NoteSort {
	field: SortField;
	/** Flip the natural direction: newest first / A to Z is the default for each field. */
	reverse: boolean;
}

export const sortFields: { value: SortField; label: string }[] = [
	{ value: 'updated', label: 'Updated' },
	{ value: 'created', label: 'Created' },
	{ value: 'title', label: 'Title' },
];

export const defaultSort: NoteSort = { field: 'updated', reverse: false };

const updatedKey = (n: JoplinItem) => n.user_updated_time || n.updated_time || 0;
const createdKey = (n: JoplinItem) => n.user_created_time || n.created_time || 0;

/** Titles ascending, times descending (newest first), as in the Joplin apps. Ties fall back to most recently updated. */
export function sortNotes(notes: JoplinItem[], sort: NoteSort = defaultSort): JoplinItem[] {
	const dir = sort.reverse ? -1 : 1;
	const primary = (a: JoplinItem, b: JoplinItem) => {
		if (sort.field === 'title') return (a.title ?? '').localeCompare(b.title ?? '', undefined, { sensitivity: 'base', numeric: true });
		if (sort.field === 'created') return createdKey(b) - createdKey(a);
		return updatedKey(b) - updatedKey(a);
	};
	return [...notes].sort((a, b) => dir * primary(a, b) || updatedKey(b) - updatedKey(a) || a.id.localeCompare(b.id));
}

const sortStorageKey = 'joplin.noteSort';

export function loadSort(): NoteSort {
	try {
		const s = JSON.parse(localStorage.getItem(sortStorageKey) ?? 'null');
		if (s && sortFields.some((f) => f.value === s.field)) return { field: s.field, reverse: !!s.reverse };
	} catch {
		/* storage unavailable or corrupt */
	}
	return { ...defaultSort };
}

export function saveSort(sort: NoteSort) {
	try {
		localStorage.setItem(sortStorageKey, JSON.stringify(sort));
	} catch {
		/* storage unavailable */
	}
}

/** Plain search: every term appears in the title or body, ignoring case. */
export function matchesText(n: JoplinItem, text: string, fuzzy: boolean | FuzzyOptions = false): boolean {
	if (fuzzy) return scoreNote(n, text, fuzzy === true ? defaultFuzzyOptions : fuzzy) > 0;
	const terms = text.toLowerCase().split(/\s+/).filter(Boolean);
	const hay = `${n.title ?? ''}\n${searchableBody(n.body)}`.toLowerCase();
	return terms.every((t) => hay.includes(t));
}

export async function listNotes(db: JoplinDb, q: NoteQuery): Promise<JoplinItem[]> {
	let notes = await db.items.where('type_').equals(ModelType.Note).toArray();
	notes = notes.filter((n) => !!n.deleted_time === !!q.trashed);

	if (q.folderIds) {
		const set = new Set(q.folderIds);
		notes = notes.filter((n) => n.parent_id && set.has(n.parent_id));
	}
	// Any one of the wanted tags is enough; any one of the unwanted tags hides the note.
	const tagged = async (tagIds: string[]) => {
		const links = await db.items.where('tag_id').anyOf(tagIds).toArray();
		return new Set(links.filter((l) => l.type_ === ModelType.NoteTag).map((l) => l.note_id));
	};
	if (q.tagIds?.length) {
		const ids = await tagged(q.tagIds);
		notes = notes.filter((n) => ids.has(n.id));
	}
	if (q.notTagIds?.length) {
		const ids = await tagged(q.notTagIds);
		notes = notes.filter((n) => !ids.has(n.id));
	}
	const sorted = (list: JoplinItem[]) => sortNotes(list, q.sort);
	if (!q.text?.trim()) return sorted(notes);
	if (!q.fuzzy) return sorted(notes.filter((n) => matchesText(n, q.text!)));

	// Full matches before partial ones, then best score first; ties keep the chosen sort order (Array.sort is stable).
	const options = q.fuzzy === true ? defaultFuzzyOptions : q.fuzzy;
	const tags = options.tags === 'off' ? new Map<string, string>() : await tagTextByNote(db);
	const searchable = (n: JoplinItem) => ({ title: n.title, body: n.body, tags: tags.get(n.id) });
	const scored = notes.map((n) => ({ n, s: scoreNote(searchable(n), q.text!, options) })).filter((x) => x.s > 0);
	const rank = new Map(scored.map((x) => [x.n.id, (isFullMatch(searchable(x.n), q.text!, options) ? 1e6 : 0) + x.s]));
	return sorted(scored.map((x) => x.n)).sort((a, b) => rank.get(b.id)! - rank.get(a.id)!);
}

/** Every note's tag titles, one per line, for searching. */
async function tagTextByNote(db: JoplinDb): Promise<Map<string, string>> {
	const items = db.items;
	const [links, tags] = await Promise.all([items.where('type_').equals(ModelType.NoteTag).toArray(), items.where('type_').equals(ModelType.Tag).toArray()]);
	const titles = new Map(tags.map((t) => [t.id, t.title ?? '']));
	const byNote = new Map<string, Set<string>>();
	for (const l of links) {
		const title = l.tag_id ? titles.get(l.tag_id) : undefined;
		if (l.note_id && title) byNote.set(l.note_id, (byNote.get(l.note_id) ?? new Set()).add(title));
	}
	return new Map([...byNote].map(([id, set]) => [id, [...set].join('\n')]));
}

export async function tagsForNote(db: JoplinDb, noteId: string): Promise<JoplinItem[]> {
	const links = (await db.items.where('note_id').equals(noteId).toArray()).filter((l) => l.type_ === ModelType.NoteTag);
	// Joplin apps can end up with more than one link between the same note and tag (e.g. two devices
	// tagging before they sync). It's still one tag, and a duplicate key would crash the page.
	const tagIds = [...new Set(links.map((l) => l.tag_id!).filter(Boolean))];
	const tags = await db.items.bulkGet(tagIds);
	return tags.filter((t): t is JoplinItem => !!t);
}

export async function allOfType(db: JoplinDb, type: ModelType): Promise<JoplinItem[]> {
	return db.items.where('type_').equals(type).toArray();
}

/** Everything that would go with a notebook: its notes and all sub-notebooks, at any depth (Trash items excluded). */
export async function folderContents(db: JoplinDb, folderId: string): Promise<{ folderIds: string[]; noteIds: string[] }> {
	const folders = (await allOfType(db, ModelType.Folder)).filter((f) => !f.deleted_time);
	const children = new Map<string, string[]>();
	for (const f of folders) children.set(f.parent_id ?? '', [...(children.get(f.parent_id ?? '') ?? []), f.id]);

	// Depth-first, deepest last in the list, so reversing gives "children before parents".
	const folderIds: string[] = [];
	const seen = new Set<string>([folderId]);
	const walk = (id: string) => {
		for (const c of children.get(id) ?? []) {
			if (seen.has(c)) continue; // a malformed cycle must not loop forever
			seen.add(c);
			folderIds.push(c);
			walk(c);
		}
	};
	walk(folderId);

	const wanted = new Set([folderId, ...folderIds]);
	const noteIds: string[] = [];
	await db.items.where('type_').equals(ModelType.Note).each((n) => {
		if (!n.deleted_time && n.parent_id && wanted.has(n.parent_id)) noteIds.push(n.id);
	});
	return { folderIds, noteIds };
}
