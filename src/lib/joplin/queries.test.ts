import { describe, expect, it } from 'vitest';
import { defaultFuzzyOptions } from './fuzzy';
import { matchesText, sortNotes } from './queries';

describe('sortNotes', () => {
	const a = { id: 'a', type_: 1, title: 'banana', updated_time: 10, created_time: 300 };
	const b = { id: 'b', type_: 1, title: 'Apple 10', updated_time: 30, created_time: 100 };
	const c = { id: 'c', type_: 1, title: 'Apple 2', updated_time: 20, created_time: 200 };
	const ids = (s: ReturnType<typeof sortNotes>) => s.map((n) => n.id).join('');

	it('defaults to most recently updated first', () => {
		expect(ids(sortNotes([a, b, c]))).toBe('bca');
		expect(ids(sortNotes([a, b, c], { field: 'updated', reverse: true }))).toBe('acb');
	});
	it('sorts by created time, newest first', () => {
		expect(ids(sortNotes([a, b, c], { field: 'created', reverse: false }))).toBe('acb');
	});
	it('sorts titles case-insensitively with numbers in order', () => {
		expect(ids(sortNotes([a, b, c], { field: 'title', reverse: false }))).toBe('cba');
		expect(ids(sortNotes([a, b, c], { field: 'title', reverse: true }))).toBe('abc');
	});
	it('prefers the user-set times and does not mutate its input', () => {
		const input = [{ ...a, user_updated_time: 99 }, b];
		expect(ids(sortNotes(input))).toBe('ab');
		expect(input[0].id).toBe('a');
	});
});

describe('matchesText', () => {
	const n = { id: '1', type_: 1, title: 'Shopping', body: 'Buy Zebra milk' };
	it('matches all terms case-insensitively across title and body', () => {
		expect(matchesText(n, 'zebra shopping')).toBe(true);
		expect(matchesText(n, 'zebra horse')).toBe(false);
	});
	it('does not look inside attachment references', () => {
		const withImage = { ...n, body: '![](:/ed1bc40c6c364d5c5f7aea58479cc24c) Buy milk' };
		expect(matchesText(withImage, '58')).toBe(false);
		expect(matchesText(withImage, 'milk')).toBe(true);
	});
	it('is plain substring matching unless fuzzy is asked for', () => {
		expect(matchesText(n, 'zebar')).toBe(false);
		expect(matchesText(n, 'zebar', { ...defaultFuzzyOptions, title: 'fuzzy', body: 'fuzzy' })).toBe(true);
		expect(matchesText({ ...n, title: 'Žlutý' }, 'zluty')).toBe(false);
		expect(matchesText({ ...n, title: 'Žlutý' }, 'zluty', true)).toBe(true);
	});
});
