// Finding YouTube videos in a note, and the thumbnail we can attach for them.

const idPattern = /^[\w-]{11}$/;

/** The video id in a YouTube link (watch, youtu.be, shorts, embed, live), or null. */
export function youtubeId(href: string): string | null {
	let u: URL;
	try {
		u = new URL(href);
	} catch {
		return null;
	}
	const host = u.hostname.replace(/^(www|m|music)\./, '');
	let id: string | undefined;
	if (host === 'youtu.be') id = u.pathname.split('/')[1];
	else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
		const [kind, second] = u.pathname.split('/').filter(Boolean);
		id = kind === 'watch' ? (u.searchParams.get('v') ?? undefined) : ['shorts', 'embed', 'live', 'v'].includes(kind) ? second : undefined;
	}
	return id && idPattern.test(id) ? id : null;
}

/** The id of the first YouTube video linked in a note's Markdown, or null. */
export function findYoutubeId(body: string): string | null {
	for (const m of body.matchAll(/https?:\/\/[^\s)<>\]"']+/gi)) {
		const id = youtubeId(m[0].replace(/[.,;:!?]+$/, ''));
		if (id) return id;
	}
	return null;
}

/**
 * Puts `image` (Markdown), itself linking to the video, above the link that starts at `idx` in `body`
 * and wraps the link, whatever its form (`[text](href)`, `<href>` or bare), in round brackets.
 */
export function putImageAboveLinkAt(body: string, idx: number, hrefLength: number, image: string): string {
	let start = idx;
	let end = idx + hrefLength;

	if (body.slice(start - 2, start) === '](') {
		let depth = 0;
		let open = -1;
		for (let i = start - 3; i >= 0; i--) {
			if (body[i] === ']') depth++;
			else if (body[i] === '[' && depth-- === 0) {
				open = i;
				break;
			}
		}
		const close = body.indexOf(')', end);
		if (open >= 0 && close >= 0) {
			start = open;
			end = close + 1;
		}
	} else if (body[start - 1] === '<' && body[end] === '>') {
		start--;
		end++;
	}

	const before = body.slice(0, start);
	const lineBefore = before.slice(before.lastIndexOf('\n') + 1);
	const marker = /^\s*(?:[-*+]|\d+[.)])\s+$/.test(lineBefore) ? lineBefore.length : 0;
	const lead = marker || !lineBefore.trim() ? '' : '\n\n';
	const sep = marker ? `\n${' '.repeat(marker)}` : '\n\n';
	const linked = `[${image}](${body.slice(idx, idx + hrefLength)})`; // clicking the thumbnail opens the video
	return `${before}${lead}${linked}${sep}(${body.slice(start, end)})${body.slice(end)}`;
}

/** Like putImageAboveLinkAt, for the `occurrence`-th (0-based) appearance of `href`. Null if it isn't there. */
export function putImageAboveLink(body: string, href: string, occurrence: number, image: string): string | null {
	let idx = -1;
	for (let i = 0; i <= occurrence; i++) {
		idx = body.indexOf(href, idx + 1);
		if (idx < 0) return null;
	}
	return putImageAboveLinkAt(body, idx, href.length, image);
}

function youtubeLinks(body: string): { href: string; id: string; index: number }[] {
	const out: { href: string; id: string; index: number }[] = [];
	for (const m of body.matchAll(/https?:\/\/[^\s)<>\]"']+/gi)) {
		const href = m[0].replace(/[.,;:!?]+$/, '');
		const id = youtubeId(href);
		if (id) out.push({ href, id, index: m.index });
	}
	return out;
}

/** True if the link at `index` already sits under an attached image (so it was done before). */
function hasImageAbove(body: string, index: number): boolean {
	if (body.slice(index - 3, index) === ')](') return true; // this is the thumbnail's own link
	const lines = body.slice(0, index).split('\n');
	lines.pop(); // the part of the link's own line before it
	const prev = lines.reverse().find((l) => l.trim());
	return !!prev && /!\[[^\]]*\]\(:\/[0-9a-f]{32}\)/.test(prev);
}

/**
 * For every YouTube link that `newBody` has more of than `oldBody` did, puts the video's thumbnail
 * above it and wraps the link in round brackets. `makeImage` returns the image's Markdown; a link
 * whose thumbnail can't be made is left as it was.
 */
export async function addThumbnails(oldBody: string, newBody: string, makeImage: (id: string) => Promise<string>): Promise<string> {
	const had = new Map<string, number>();
	for (const l of youtubeLinks(oldBody)) had.set(l.href, (had.get(l.href) ?? 0) + 1);

	const seen = new Map<string, number>();
	const added = youtubeLinks(newBody).filter((l) => {
		const n = seen.get(l.href) ?? 0;
		seen.set(l.href, n + 1);
		return n >= (had.get(l.href) ?? 0);
	});

	let body = newBody;
	for (const l of added.reverse()) { // last first, so earlier positions stay valid
		if (hasImageAbove(body, l.index)) continue;
		try {
			body = putImageAboveLinkAt(body, l.index, l.href.length, await makeImage(l.id));
		} catch {
			/* no thumbnail: keep the link as typed */
		}
	}
	return body;
}

export const isYoutubeId = (id: string) => idPattern.test(id);

/** Downloads the 320x180 "mq" thumbnail through this app's own host (YouTube's image host sends no CORS headers). */
export async function fetchThumbnail(id: string): Promise<File> {
	const res = await fetch(`/__youtube-thumb/${id}`);
	if (!res.ok) throw new Error(res.status === 404 ? "YouTube has no thumbnail for that video." : `Couldn't download the thumbnail (${res.status}).`);
	const blob = await res.blob();
	return new File([blob], `youtube-${id}.jpg`, { type: 'image/jpeg' });
}
