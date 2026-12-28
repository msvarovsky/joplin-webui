// Tag naming rules, mirroring Tag.save()/Tag.loadByTitle() in the Joplin source:
// titles are trimmed and NFC-normalised, and unique ignoring case.
import type { JoplinItem } from './types';

/** Returns the title to store, or throws a message fit to show the user. */
export function cleanTagTitle(input: string): string {
	const title = input.replace(/[\r\n\0]+/g, ' ').trim().normalize('NFC');
	if (!title) throw new Error('Enter a tag name.');
	// The Joplin apps take several tags as a comma-separated list, so a comma in a name would be split apart there.
	if (title.includes(',')) throw new Error("Tag names can't contain commas.");
	return title;
}

const key = (title: string) => title.trim().normalize('NFC').toLowerCase();

/** A stable hue (0-359) for a tag, derived from its title so the same tag always gets the same colour. */
export function tagHue(title: string): number {
	let h = 2166136261; // FNV-1a
	for (const ch of key(title)) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
	return (h >>> 0) % 360;
}

/**
 * Hues for things seen side by side (the notebooks), by id: each starts from its name's hue and is moved as far
 * as needed to stay clear of the others. Older ones are placed first, so a new one doesn't recolour them.
 */
export function spreadHues(items: Pick<JoplinItem, 'id' | 'title' | 'created_time'>[]): Record<string, number> {
	// Fixed, not by how many there are, so that adding one leaves the others alone. Past about ten, the clearest hue left is used.
	const gap = 36;
	const taken: number[] = [];
	const clearance = (h: number) => Math.min(360, ...taken.map((t) => Math.min(Math.abs(h - t), 360 - Math.abs(h - t))));
	const hues: Record<string, number> = {};
	for (const item of [...items].sort((a, b) => (a.created_time ?? 0) - (b.created_time ?? 0) || a.id.localeCompare(b.id))) {
		const own = tagHue(item.title ?? '');
		let best = own;
		// The nearest hue to its own that is clear enough; failing that, the clearest one there is.
		for (let d = 0; d <= 180 && clearance(best) < gap; d++) {
			for (const h of [(own + d) % 360, (own - d + 360) % 360]) if (clearance(h) > clearance(best)) best = h;
		}
		taken.push(best);
		hues[item.id] = best;
	}
	return hues;
}

export function findTagByTitle(tags: JoplinItem[], title: string): JoplinItem | undefined {
	const k = key(title);
	return tags.find((t) => key(t.title ?? '') === k);
}
