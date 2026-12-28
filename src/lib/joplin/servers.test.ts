import { describe, expect, it } from 'vitest';
import { normalizeServer } from './servers';

describe('normalizeServer', () => {
	it('adds a scheme, drops trailing slashes and keeps ports and paths', () => {
		expect(normalizeServer('192.168.1.14:3020')).toBe('http://192.168.1.14:3020');
		expect(normalizeServer(' http://192.168.1.14:3020/ ')).toBe('http://192.168.1.14:3020');
		expect(normalizeServer('https://joplin.example.com/sub/')).toBe('https://joplin.example.com/sub');
	});
	it('rejects empty and non-http input', () => {
		expect(normalizeServer('')).toBeNull();
		expect(normalizeServer('ftp://x')).toBeNull();
		expect(normalizeServer('http://')).toBeNull();
	});
});
