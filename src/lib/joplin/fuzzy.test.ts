import { describe, expect, it } from 'vitest';
import { defaultFuzzyOptions, fuzzyLimits, normalize, isFullMatch as fullMatch, sanitizeFuzzyOptions, searchableBody, scoreNote as score, tagsText, withinEdits, type FuzzyOptions, type Searchable } from './fuzzy';

/** Every field fuzzy: the tests below are about the near-miss rules, which are off in the (all exact) defaults. */
const fuzzyAll: FuzzyOptions = { ...defaultFuzzyOptions, title: 'fuzzy', body: 'fuzzy', tags: 'fuzzy' };
const scoreNote = (n: Searchable, text: string, o: FuzzyOptions = fuzzyAll) => score(n, text, o);
const isFullMatch = (n: Searchable, text: string, o: FuzzyOptions = fuzzyAll) => fullMatch(n, text, o);

const note = (title: string, body = '') => ({ title, body });
const matches = (n: ReturnType<typeof note>, text: string) => scoreNote(n, text) > 0;

describe('normalize', () => {
	it('lowercases and strips diacritics', () => {
		expect(normalize('Žlutý KŮŇ')).toBe('zluty kun');
	});
});

describe('withinEdits', () => {
	it('accepts identical words and single edits', () => {
		expect(withinEdits('milk', 'milk', 1)).toBe(true);
		expect(withinEdits('milk', 'mlk', 1)).toBe(true); // deletion
		expect(withinEdits('milk', 'milks', 1)).toBe(true); // insertion
		expect(withinEdits('milk', 'mulk', 1)).toBe(true); // substitution
		expect(withinEdits('milk', 'mlik', 1)).toBe(true); // swap
	});
	it('rejects two or more edits when only one is allowed', () => {
		expect(withinEdits('milk', 'mlkx y', 1)).toBe(false);
		expect(withinEdits('milk', 'silky', 1)).toBe(false);
		expect(withinEdits('milk', 'mi', 1)).toBe(false);
		expect(withinEdits('abcd', 'badc', 1)).toBe(false);
	});
	it('allows more edits when asked to, and none at 0', () => {
		expect(withinEdits('abcd', 'badc', 2)).toBe(true);
		expect(withinEdits('milk', 'silky', 2)).toBe(true);
		expect(withinEdits('milk', 'abcdef', 2)).toBe(false);
		expect(withinEdits('milk', 'mulk', 0)).toBe(false);
		expect(withinEdits('milk', 'milk', 0)).toBe(true);
	});
});

describe('sanitizeFuzzyOptions', () => {
	it('falls back to the defaults for missing or junk values', () => {
		expect(sanitizeFuzzyOptions(null)).toEqual(defaultFuzzyOptions);
		expect(sanitizeFuzzyOptions({ maxEdits: 'x', subsequence: 'yes' })).toEqual(defaultFuzzyOptions);
	});
	it('never lets every field be switched off, and ignores unknown modes', () => {
		const o = sanitizeFuzzyOptions({ title: 'off', body: 'off', tags: 'off' });
		expect([o.title, o.body, o.tags]).toEqual(['fuzzy', 'fuzzy', 'off']);
		expect(sanitizeFuzzyOptions({ title: 'off', body: 'off', tags: 'exact' })).toMatchObject({ title: 'off', body: 'off', tags: 'exact' });
		expect(sanitizeFuzzyOptions({ title: 'off', body: 'exact' })).toMatchObject({ title: 'off', body: 'exact' });
		expect(sanitizeFuzzyOptions({ title: 'wild' }).title).toBe('fuzzy');
	});
	it('clamps numbers into their allowed range', () => {
		const o = sanitizeFuzzyOptions({ maxEdits: 9, minTypoLength: -3, minSubsequenceLength: 1000, bodyLimit: 1 });
		expect(o.maxEdits).toBe(fuzzyLimits.maxEdits.max);
		expect(o.minTypoLength).toBe(fuzzyLimits.minTypoLength.min);
		expect(o.minSubsequenceLength).toBe(fuzzyLimits.minSubsequenceLength.max);
		expect(o.bodyLimit).toBe(fuzzyLimits.bodyLimit.min);
	});
	it('keeps valid values', () => {
		const o: FuzzyOptions = { title: 'fuzzy', body: 'exact', tags: 'off', maxEdits: 2, minTypoLength: 6, subsequence: false, minSubsequenceLength: 5, bodyLimit: 10000 };
		expect(sanitizeFuzzyOptions(o)).toEqual(o);
	});
});

describe('scoreNote options', () => {
	const opts = (o: Partial<FuzzyOptions>): FuzzyOptions => ({ ...fuzzyAll, ...o });
	it('allows two typos when maxEdits is 2, none when it is 0', () => {
		expect(scoreNote(note('Groceries'), 'grcoreies')).toBe(0);
		expect(scoreNote(note('Groceries'), 'grcoreies', opts({ maxEdits: 2 }))).toBeGreaterThan(0);
		expect(scoreNote(note('Groceries'), 'grocreies', opts({ maxEdits: 0 }))).toBe(0);
	});
	it('honours the shortest term allowed a typo', () => {
		expect(scoreNote(note('cats'), 'cuts')).toBeGreaterThan(0);
		expect(scoreNote(note('cats'), 'cuts', opts({ minTypoLength: 5 }))).toBe(0);
		expect(scoreNote(note('cat'), 'cut', opts({ minTypoLength: 3 }))).toBeGreaterThan(0);
	});
	it('can switch subsequence matching off or raise its minimum', () => {
		expect(scoreNote(note('Joplin WebUI'), 'jpwb', opts({ subsequence: false }))).toBe(0);
		expect(scoreNote(note('Joplin WebUI'), 'jpwb', opts({ minSubsequenceLength: 5 }))).toBe(0);
		expect(scoreNote(note('Joplin WebUI'), 'jn', opts({ minSubsequenceLength: 2 }))).toBeGreaterThan(0);
	});
	it('searches only the fields that are not off', () => {
		const n = note('Groceries', 'Buy zebra milk');
		expect(scoreNote(n, 'zebra', opts({ body: 'off' }))).toBe(0);
		expect(scoreNote(n, 'zebra', opts({ title: 'off' }))).toBeGreaterThan(0);
		expect(scoreNote(n, 'grocer', opts({ title: 'off' }))).toBe(0);
	});
	it('only finds near misses in fields set to fuzzy', () => {
		const n = note('Groceries', 'Buy zebra milk');
		expect(scoreNote(n, 'grocreies', opts({ title: 'exact' }))).toBe(0);
		expect(scoreNote(n, 'grocreies', opts({ title: 'fuzzy' }))).toBeGreaterThan(0);
		expect(scoreNote(n, 'zebar', opts({ body: 'exact' }))).toBe(0);
		expect(scoreNote(n, 'zebar', opts({ body: 'fuzzy' }))).toBeGreaterThan(0);
		expect(scoreNote(note('Joplin WebUI'), 'jpwb', opts({ title: 'exact' }))).toBe(0);
	});
	it('still finds exact text in a fuzzy field, as a full match', () => {
		const n = note('Zebra');
		expect(scoreNote(n, 'zebra', opts({ title: 'fuzzy' }))).toBeGreaterThan(0);
		expect(isFullMatch(n, 'zebra', opts({ title: 'fuzzy' }))).toBe(true);
		expect(isFullMatch(n, 'zebra', opts({ title: 'off' }))).toBe(false);
	});
	it('honours the body limit for typos but not for exact text', () => {
		const body = 'x '.repeat(100) + 'needle';
		expect(scoreNote(note('t', body), 'needel', opts({ bodyLimit: 500 }))).toBeGreaterThan(0);
		const far = 'x '.repeat(1000) + 'needle';
		expect(scoreNote(note('t', far), 'needel', opts({ bodyLimit: 500 }))).toBe(0);
		expect(scoreNote(note('t', far), 'needle', opts({ bodyLimit: 500 }))).toBeGreaterThan(0);
	});
});

describe('scoreNote', () => {
	it('requires every term to match, case-insensitively, in title or body', () => {
		const n = note('Shopping', 'Buy Zebra milk');
		expect(matches(n, 'zebra shopping')).toBe(true);
		expect(matches(n, 'zebra horse')).toBe(false);
	});
	it('scores nothing for empty text', () => {
		expect(scoreNote(note('a'), '   ')).toBe(0);
	});
	it('ignores diacritics in both directions', () => {
		expect(matches(note('Žlutý kůň'), 'zluty kun')).toBe(true);
		expect(matches(note('Zluty kun'), 'žlutý')).toBe(true);
	});
	it('matches an abbreviation of the title', () => {
		expect(matches(note('Joplin WebUI'), 'jpwb')).toBe(true);
		expect(matches(note('Joplin WebUI'), 'jpxb')).toBe(false);
	});
	it('needs an abbreviation to start at a word and stay close together', () => {
		expect(matches(note('Joplin WebUI'), 'opwb')).toBe(false); // starts mid-word
		const long = note('Easy Weeknight Chicken Parmesan with Garlic Butter Sauce');
		expect(matches(long, 'pasta')).toBe(false); // the letters exist in order, but spread over the whole title
		expect(matches(note('Pan Salad Tuna Almond'), 'pasta')).toBe(true); // the same letters, close together
	});
	it('does not use abbreviation matching for short terms or the body', () => {
		expect(matches(note('Joplin'), 'jn')).toBe(false);
		expect(matches(note('Notes', 'Joplin WebUI'), 'jpwb')).toBe(false);
	});
	it('tolerates one typo in a word of 3+ characters', () => {
		expect(matches(note('Groceries'), 'grocreies')).toBe(true); // swap
		expect(matches(note('Notes', 'remember the recipt'), 'receipt')).toBe(true);
		expect(matches(note('Notes', 'remember the recipt'), 'rcpt')).toBe(false);
	});
	it('does not apply typo tolerance to short terms', () => {
		expect(matches(note('cat'), 'ct')).toBe(false);
	});
	it('only looks for typos in the start of long bodies, but finds exact text anywhere', () => {
		const body = 'x '.repeat(3000) + 'needle';
		expect(matches(note('t', body), 'needle')).toBe(true);
		expect(matches(note('t', body), 'needel')).toBe(false);
	});
	it('ranks title above body, word start above mid-word, exact above fuzzy', () => {
		const title = scoreNote(note('Zebra'), 'zebra');
		const body = scoreNote(note('Other', 'a zebra'), 'zebra');
		const mid = scoreNote(note('Other', 'a gazebra'), 'zebra');
		const subseq = scoreNote(note('Zoe bar a'), 'zebra');
		const typo = scoreNote(note('Zebar'), 'zebra');
		expect(title).toBeGreaterThan(body);
		expect(body).toBeGreaterThan(mid);
		expect(mid).toBeGreaterThan(0);
		expect(title).toBeGreaterThan(typo);
		expect(typo).toBeGreaterThan(subseq);
	});
});

describe('tags', () => {
	const n = { title: 'Weeknight dinners', body: 'Plan the week', tags: 'vegetarian\nquick' };
	const opts = (o: Partial<FuzzyOptions>): FuzzyOptions => ({ ...fuzzyAll, ...o });
	it('finds a note by one of its tags, and rates it between a title hit and a body hit', () => {
		expect(scoreNote(n, 'vegetarian')).toBeGreaterThan(0);
		expect(scoreNote({ ...n, tags: '' }, 'vegetarian')).toBe(0);
		const tag = scoreNote({ title: 'x', body: '', tags: 'soup' }, 'soup');
		expect(tag).toBeGreaterThan(scoreNote({ title: 'x', body: 'soup' }, 'soup'));
		expect(tag).toBeLessThan(scoreNote({ title: 'soup', body: '' }, 'soup'));
	});
	it('lets different words match in different fields', () => {
		expect(scoreNote(n, 'quick dinners week')).toBeGreaterThan(0);
	});
	it('is not searched when off', () => {
		expect(scoreNote(n, 'vegetarian', opts({ tags: 'off' }))).toBe(0);
	});
	it('allows a typo in a tag only when tags are fuzzy', () => {
		expect(scoreNote(n, 'vegitarian', opts({ tags: 'fuzzy' }))).toBeGreaterThan(0);
		expect(scoreNote(n, 'vegitarian', opts({ tags: 'exact' }))).toBe(0);
		expect(isFullMatch(n, 'vegitarian')).toBe(false);
	});
	it('counts an exact tag hit as a full match, unless tags are off', () => {
		expect(isFullMatch(n, 'vegetarian')).toBe(true);
		expect(isFullMatch(n, 'vegetarian', opts({ tags: 'off' }))).toBe(false);
	});
	it('turns the tags of a note into search text', () => {
		expect(tagsText([{ title: 'a' }, { title: 'b' }, {}])).toBe('a\nb\n');
	});
});

describe('isFullMatch', () => {
	it('is true when every term appears as text, ignoring case and accents', () => {
		expect(isFullMatch(note('Shopping', 'Buy Zebra milk'), 'zebra SHOP')).toBe(true);
		expect(isFullMatch(note('Žlutý kůň'), 'zluty')).toBe(true);
	});
	it('is false when any term only matches loosely or not at all', () => {
		expect(isFullMatch(note('Groceries'), 'grocreies')).toBe(false);
		expect(isFullMatch(note('Joplin WebUI'), 'jpwb')).toBe(false);
		expect(isFullMatch(note('Zebra'), 'zebra horse')).toBe(false);
		expect(isFullMatch(note('Zebra'), '  ')).toBe(false);
	});
});

describe('attachment references', () => {
	const ref = ':/ed1bc40c6c364d5c5f7aea58479cc24c';
	const body = `[![youtube-iQdGJ9TRb74](${ref})](https://m.youtube.com/shorts/iQdGJ9TRb74)`;
	it('are not searched, so digits inside an ID do not match', () => {
		expect(searchableBody(body)).not.toContain('ed1bc40c');
		expect(scoreNote(note('Video', body), '58')).toBe(0);
		expect(isFullMatch(note('Video', body), '58')).toBe(false);
		expect(scoreNote(note('Video', body), 'aea58479')).toBe(0);
	});
	it('leave the rest of the body searchable, and a number in the text still matches', () => {
		expect(scoreNote(note('Video', body), 'youtube')).toBeGreaterThan(0);
		expect(scoreNote(note('Video', `${body}\nServes 58 people`), '58')).toBeGreaterThan(0);
	});
	it('only count the real syntax: a bare 32-character string without :/ is plain text', () => {
		expect(scoreNote(note('x', 'id ed1bc40c6c364d5c5f7aea58479cc24c'), '58')).toBeGreaterThan(0);
	});
});

describe('defaults', () => {
	it('search the title and body fuzzily, and leave the tags out', () => {
		expect([defaultFuzzyOptions.title, defaultFuzzyOptions.body, defaultFuzzyOptions.tags]).toEqual(['fuzzy', 'fuzzy', 'off']);
		expect(score(note('Groceries'), 'grocreies', defaultFuzzyOptions)).toBeGreaterThan(0); // a typo in the title
		expect(score(note('Joplin WebUI'), 'jpwb', defaultFuzzyOptions)).toBeGreaterThan(0); // initials
		expect(score(note('Notes', 'remember the recipt'), 'receipt', defaultFuzzyOptions)).toBeGreaterThan(0); // a typo in the body
		expect(score({ title: 'x', body: '', tags: 'soup' }, 'soup', defaultFuzzyOptions)).toBe(0);
	});
});
