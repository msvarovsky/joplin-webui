import type { JoplinItem } from './types';

/**
 * off: not searched. exact: only for the search text as typed (ignoring case and accents).
 * fuzzy: that, plus near misses (typos; for titles also letters in order), which count as partial matches.
 */
export type FieldMode = 'off' | 'exact' | 'fuzzy';
export const fieldModes: FieldMode[] = ['off', 'exact', 'fuzzy'];

export interface FuzzyOptions {
	/** How the title, the body and the tags are searched. */
	title: FieldMode;
	body: FieldMode;
	tags: FieldMode;
	/** Most letters a word may be off by (insert, delete, change, swap neighbours). 0 switches typo matching off. */
	maxEdits: number;
	/** Shortest search term that is allowed a typo. */
	minTypoLength: number;
	/** Let a term match as an abbreviation of a title: letters in order, starting at a word and close together ("jpwb" for "Joplin WebUI"). */
	subsequence: boolean;
	/** Shortest search term allowed to match as an abbreviation. */
	minSubsequenceLength: number;
	/** How many characters from the start of a note body are checked for typos. Exact text is found anywhere. */
	bodyLimit: number;
}

export const defaultFuzzyOptions: FuzzyOptions = { title: 'fuzzy', body: 'fuzzy', tags: 'off', maxEdits: 1, minTypoLength: 3, subsequence: true, minSubsequenceLength: 3, bodyLimit: 4000 };

/** Ranges the settings page offers; also what stored values are clamped to. */
export const fuzzyLimits = {
	maxEdits: { min: 0, max: 2 },
	minTypoLength: { min: 2, max: 12 },
	minSubsequenceLength: { min: 2, max: 12 },
	bodyLimit: { min: 500, max: 50000 },
};

/** Turn anything (e.g. parsed from storage) into valid options, falling back to the defaults. */
export function sanitizeFuzzyOptions(raw: unknown): FuzzyOptions {
	const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const num = (k: keyof typeof fuzzyLimits) => {
		const v = Math.round(Number(r[k]));
		const { min, max } = fuzzyLimits[k];
		return r[k] === undefined || !Number.isFinite(v) ? defaultFuzzyOptions[k] : Math.min(max, Math.max(min, v));
	};
	const flag = (k: 'subsequence') => (typeof r[k] === 'boolean' ? (r[k] as boolean) : defaultFuzzyOptions[k]);
	const mode = (k: 'title' | 'body' | 'tags') => (fieldModes.includes(r[k] as FieldMode) ? (r[k] as FieldMode) : defaultFuzzyOptions[k]);
	const fields = { title: mode('title'), body: mode('body'), tags: mode('tags') };
	// With every field off nothing could ever match, so go back to searching them all.
	if (Object.values(fields).every((m) => m === 'off')) Object.assign(fields, { title: defaultFuzzyOptions.title, body: defaultFuzzyOptions.body, tags: defaultFuzzyOptions.tags });
	return {
		...fields,
		maxEdits: num('maxEdits'),
		minTypoLength: num('minTypoLength'),
		subsequence: flag('subsequence'),
		minSubsequenceLength: num('minSubsequenceLength'),
		bodyLimit: num('bodyLimit'),
	};
}

/** Joplin's reference to an attached image or file: `:/` and a 32-character ID, as in `![](:/ed1bc40c…)`. */
const attachmentRef = /:\/[0-9a-f]{32}/gi;

/** A note body as it is searched: without attachment references, whose IDs would match digits and letters by accident. */
export const searchableBody = (body: string | null | undefined): string => (body ?? '').replace(attachmentRef, ' ');

/** Lowercase and strip diacritics, so "zluty" finds "Žlutý". */
export function normalize(s: string): string {
	return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

const wordsOf = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const isWordChar = (c: string) => /[\p{L}\p{N}]/u.test(c);

/** True when `a` and `b` are at most `max` edits apart (insert, delete, change a letter, or swap two neighbours). */
export function withinEdits(a: string, b: string, max: number): boolean {
	if (a === b) return true;
	if (max <= 0 || Math.abs(a.length - b.length) > max) return false;
	let prev2: number[] = [];
	let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		const row = [i];
		for (let j = 1; j <= b.length; j++) {
			let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
			row.push(d);
		}
		prev2 = prev;
		prev = row;
	}
	return prev[b.length] <= max;
}

/** How far apart (as a multiple of the search's length) the letters of an abbreviation may be spread. */
const abbreviationSpread = 3;

/**
 * An abbreviation match: the term's letters appear in order in `hay`, the first one starts a word, and they
 * all fall within `abbreviationSpread` times the term's length. "jpwb" matches "Joplin WebUI", but "pasta"
 * does not match a long title that merely happens to contain those letters somewhere in order.
 */
function isAbbreviation(term: string, hay: string): boolean {
	const window = term.length * abbreviationSpread;
	for (let start = hay.indexOf(term[0]); start !== -1; start = hay.indexOf(term[0], start + 1)) {
		if (start > 0 && isWordChar(hay[start - 1])) continue;
		let t = 1;
		let i = start + 1;
		for (; i < hay.length && i - start < window && t < term.length; i++) if (hay[i] === term[t]) t++;
		if (t === term.length) return true;
	}
	return false;
}

/** Substring score: a hit at the start of a word beats one in the middle of it. */
function substringScore(hay: string, term: string, base: number): number {
	let best = 0;
	for (let i = hay.indexOf(term); i !== -1; i = hay.indexOf(term, i + 1)) {
		if (i === 0 || !isWordChar(hay[i - 1])) return base + base / 2;
		best = base;
	}
	return best;
}

function termScore(term: string, title: string, body: string, tags: string, o: FuzzyOptions): number {
	const exact = Math.max(o.title !== 'off' ? substringScore(title, term, 100) : 0, o.tags !== 'off' ? substringScore(tags, term, 70) : 0, o.body !== 'off' ? substringScore(body, term, 40) : 0);
	if (exact) return exact;

	if (o.title === 'fuzzy' && o.subsequence && term.length >= o.minSubsequenceLength && isAbbreviation(term, title)) return 15;

	if (o.maxEdits > 0 && term.length >= o.minTypoLength) {
		const near = (words: string[]) => words.some((w) => withinEdits(term, w, o.maxEdits));
		if (o.title === 'fuzzy' && near(wordsOf(title))) return 20;
		if (o.tags === 'fuzzy' && near(wordsOf(tags))) return 18;
		if (o.body === 'fuzzy' && near(wordsOf(body.slice(0, o.bodyLimit)))) return 8;
	}
	return 0;
}

/**
 * How well a note matches the search text; 0 means it does not match. Every whitespace-separated
 * term has to match somewhere (title or body), as exact text, as an abbreviation of the title, or
 * as a word with a typo (as far as the options allow). Exact title hits score highest.
 */
export function scoreNote(n: Searchable, text: string, options: FuzzyOptions = defaultFuzzyOptions): number {
	const terms = normalize(text).split(/\s+/).filter(Boolean);
	if (!terms.length) return 0;
	const title = normalize(n.title ?? '');
	const body = normalize(searchableBody(n.body));
	const tags = normalize(n.tags ?? '');
	let total = 0;
	for (const term of terms) {
		const s = termScore(term, title, body, tags, options);
		if (!s) return 0;
		total += s;
	}
	return total;
}

/** True when every search term appears as typed (ignoring case and accents) in a field that is searched: a full match, not a partial one. */
export function isFullMatch(n: Searchable, text: string, o: FuzzyOptions = defaultFuzzyOptions): boolean {
	const terms = normalize(text).split(/\s+/).filter(Boolean);
	if (!terms.length) return false;
	const title = o.title !== 'off' ? normalize(n.title ?? '') : '';
	const body = o.body !== 'off' ? normalize(searchableBody(n.body)) : '';
	const tags = o.tags !== 'off' ? normalize(n.tags ?? '') : '';
	return terms.every((t) => title.includes(t) || tags.includes(t) || body.includes(t));
}

/** What gets searched for a note: its title and body, plus its tags' titles (one per line) when they are searched. */
export type Searchable = Pick<JoplinItem, 'title' | 'body'> & { tags?: string };

/** The tags of one note as the text that is searched. */
export const tagsText = (tags: Pick<JoplinItem, 'title'>[]): string => tags.map((t) => t.title ?? '').join('\n');
