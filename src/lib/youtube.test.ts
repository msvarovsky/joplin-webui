import { describe, expect, it } from 'vitest';
import { addThumbnails, findYoutubeId, putImageAboveLink, youtubeId } from './youtube';

describe('putImageAboveLink', () => {
	const img = '![t](:/abc)';
	const u = 'https://youtu.be/dQw4w9WgXcQ';
	it('handles a bare link', () => expect(putImageAboveLink(`hi\n\n${u}\n\nbye`, u, 0, img)).toBe(`hi\n\n[${img}](${u})\n\n(${u})\n\nbye`));
	it('handles a Markdown link', () => expect(putImageAboveLink(`[Song](${u})`, u, 0, img)).toBe(`[${img}](${u})\n\n([Song](${u}))`));
	it('handles an autolink', () => expect(putImageAboveLink(`<${u}>`, u, 0, img)).toBe(`[${img}](${u})\n\n(<${u}>)`));
	it('breaks out of a sentence', () => expect(putImageAboveLink(`see ${u} now`, u, 0, img)).toBe(`see \n\n[${img}](${u})\n\n(${u}) now`));
	it('keeps a list item together', () => expect(putImageAboveLink(`- ${u}`, u, 0, img)).toBe(`- [${img}](${u})\n  (${u})`));
	it('picks the right repeat', () => expect(putImageAboveLink(`${u}\n\n${u}`, u, 1, img)).toBe(`${u}\n\n[${img}](${u})\n\n(${u})`));
	it('returns null when missing', () => expect(putImageAboveLink('nothing', u, 0, img)).toBeNull());
});

describe('youtubeId', () => {
	it.each([
		['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3', 'dQw4w9WgXcQ'],
		['https://youtu.be/dQw4w9WgXcQ?si=x', 'dQw4w9WgXcQ'],
		['https://m.youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
		['https://www.youtube.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
	])('%s', (href, id) => expect(youtubeId(href)).toBe(id));

	it('ignores other links', () => {
		expect(youtubeId('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
		expect(youtubeId('https://www.youtube.com/@channel')).toBeNull();
		expect(youtubeId('nope')).toBeNull();
	});
});

describe('findYoutubeId', () => {
	it('finds a link in Markdown and prose', () => {
		expect(findYoutubeId('see [this](https://youtu.be/dQw4w9WgXcQ) one')).toBe('dQw4w9WgXcQ');
		expect(findYoutubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ.')).toBe('dQw4w9WgXcQ');
	});
	it('returns null without one', () => expect(findYoutubeId('https://example.com text')).toBeNull());
});

describe('addThumbnails', () => {
	const u = 'https://youtu.be/dQw4w9WgXcQ';
	const make = async () => '![t](:/' + 'a'.repeat(32) + ')';
	const img = '![t](:/' + 'a'.repeat(32) + ')';
	it('adds a thumbnail for a new link', async () => expect(await addThumbnails('hi', `hi

${u}`, make)).toBe(`hi

[${img}](${u})

(${u})`));
	it('leaves existing links alone', async () => expect(await addThumbnails(`${u}`, `${u}

more`, make)).toBe(`${u}

more`));
	it('does not repeat itself', async () => {
		const done = `[${img}](${u})

(${u})`;
		expect(await addThumbnails('', done, make)).toBe(done);
	});
	it('handles several links', async () => {
		const out = await addThumbnails('', `${u}

https://youtu.be/aaaaaaaaaaa`, make);
		expect(out.match(/!\[t\]/g)).toHaveLength(2);
	});
	it('keeps the link if the download fails', async () => expect(await addThumbnails('', u, async () => { throw new Error('x'); })).toBe(u));
});
