// Choosing a notebook for a new note.
import type { JoplinItem } from './types';

export interface FolderChoice {
	id: string;
	/** "Work / Projects" */
	path: string;
}

/** Every notebook with its full path, sorted by path. `pathOf` resolves a notebook id to its ancestors' titles. */
export function folderChoices(folders: JoplinItem[], pathOf: (id: string) => string[]): FolderChoice[] {
	return folders
		.map((f) => ({ id: f.id, path: pathOf(f.id).join(' / ') }))
		.sort((a, b) => compareNotebookNames(a.path, b.path));
}

const key = 'joplin.lastFolder';

export function lastUsedFolder(): string {
	try {
		return localStorage.getItem(key) ?? '';
	} catch {
		return '';
	}
}

export function rememberFolder(id: string) {
	try {
		localStorage.setItem(key, id);
	} catch {
		/* storage unavailable */
	}
}

/** The notebook currently being viewed, else the one used last, else the first. Empty if there are none. */
export function defaultFolder(choices: FolderChoice[], viewing: string, last: string): string {
	for (const id of [viewing, last]) if (id && choices.some((c) => c.id === id)) return id;
	return choices[0]?.id ?? '';
}

/** Returns the title to store, or throws a message fit to show the user. */
export function cleanFolderTitle(input: string): string {
	// Joplin strips leading slashes (a title like "/a" would read as a path) and reserves "Conflicts".
	const title = input.replace(/[\r\n\0]+/g, ' ').trim().replace(/^[/\\]+/, '').trim().normalize('NFC');
	if (!title) throw new Error('Enter a notebook name.');
	if (title.toLowerCase() === 'conflicts') throw new Error('Notebooks cannot be named “Conflicts”, which is a reserved title.');
	return title;
}

// What Unicode draws as a picture by default, or was asked to (U+FE0F): not plain signs such as "©" or "1".
const emojiStart = /^(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|\p{Regional_Indicator}{2}|\p{Emoji_Modifier_Base}\p{Emoji_Modifier}|[#*0-9]\uFE0F\u20E3)/u;

/** A notebook name that starts with an emoji: the emoji serves as its icon and is left out of the name beside it. */
export function splitEmoji(title: string): { emoji: string; name: string } {
	const first = new Intl.Segmenter().segment(title)[Symbol.iterator]().next().value?.segment ?? '';
	if (!emojiStart.test(first)) return { emoji: '', name: title };
	// A name that is nothing but the emoji keeps it, so the row isn't left blank.
	return { emoji: first, name: title.slice(first.length).trim() || title };
}

/** Alphabetical order of notebook names (or "Work / Projects" paths), as if none began with an emoji. */
export function compareNotebookNames(a: string, b: string): number {
	const plain = (path: string) => path.split(' / ').map((part) => splitEmoji(part).name).join(' / ');
	return plain(a).localeCompare(plain(b), undefined, { sensitivity: 'base' });
}
