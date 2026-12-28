import { describe, expect, it } from 'vitest';
import { tagHue } from './tags';

describe('tagHue', () => {
	it('is a stable hue in 0-359', () => {
		const h = tagHue('work');
		expect(h).toBe(tagHue('work'));
		expect(h).toBeGreaterThanOrEqual(0);
		expect(h).toBeLessThan(360);
	});

	it('ignores case and surrounding whitespace, like tag titles do', () => {
		expect(tagHue('  Work ')).toBe(tagHue('work'));
	});

	it('gives different tags different hues', () => {
		const hues = new Set(['work', 'home', 'ideas', 'todo', 'travel', 'recipes'].map(tagHue));
		expect(hues.size).toBeGreaterThan(4);
	});
});
