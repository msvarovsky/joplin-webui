import { describe, expect, it } from 'vitest';
import { relativeTime, snippet } from './format';

describe('relativeTime', () => {
	const now = Date.UTC(2026, 5, 15, 12);
	it('uses coarse relative units', () => {
		expect(relativeTime(now - 10_000, now)).toBe('just now');
		expect(relativeTime(now - 5 * 60_000, now)).toBe('5 min ago');
		expect(relativeTime(now - 3 * 3600_000, now)).toBe('3 h ago');
		expect(relativeTime(now - 2 * 86400_000, now)).toBe('2 d ago');
	});
	it('falls back to a date and handles unset times', () => {
		expect(relativeTime(now - 30 * 86400_000, now)).toMatch(/\d/);
		expect(relativeTime(0, now)).toBe('');
	});
});

describe('snippet', () => {
	it('strips markdown syntax', () => {
		expect(snippet('# Title\n\nSome **bold** and [a link](http://x) ![img](:/abc)\n\n- item\n- [x] done')).toBe('Title Some bold and a link item done');
	});
	it('shows the cells of a table without its pipes and rule', () => {
		expect(snippet('## Route\n\n| Day | Km |\n|---|:--:|\n| Sat | 14 |\n\nA | B stays')).toBe('Route Day Km Sat 14 A | B stays');
	});
	it('drops code fences and truncates', () => {
		expect(snippet('```js\nsecret()\n```\nafter')).toBe('after');
		expect(snippet('a'.repeat(200), 20)).toBe(`${'a'.repeat(20)}…`);
	});
});
