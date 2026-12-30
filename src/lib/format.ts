/** "just now", "5 min ago", "3 h ago", "2 d ago", else a short date. */
export function relativeTime(ms: number, now = Date.now()): string {
	if (!ms) return '';
	const s = Math.max(0, Math.round((now - ms) / 1000));
	if (s < 45) return 'just now';
	if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
	if (s < 86400) return `${Math.round(s / 3600)} h ago`;
	if (s < 7 * 86400) return `${Math.round(s / 86400)} d ago`;
	const d = new Date(ms);
	const sameYear = d.getFullYear() === new Date(now).getFullYear();
	return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** The line under a table's header, such as `|---|:--:|`. */
const tableRule = /^(?=.*\|)\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** Turns Markdown tables into their cell texts: the rule goes, and so do the pipes around the cells. */
function flattenTables(markdown: string): string {
	const lines = markdown.split('\n');
	for (let i = 1; i < lines.length; i++) {
		if (!lines[i - 1].includes('|') || !tableRule.test(lines[i])) continue;
		let end = i;
		while (end + 1 < lines.length && lines[end + 1].includes('|')) end++;
		for (let row = i - 1; row <= end; row++) lines[row] = row === i ? '' : lines[row].replace(/(?<!\\)\|/g, ' ').replace(/\\\|/g, '|');
		i = end;
	}
	return lines.join('\n');
}

/** Plain-text preview of Markdown for note list rows. */
export function snippet(markdown: string, max = 110): string {
	const text = flattenTables(markdown.replace(/```[\s\S]*?```/g, ' '))
		.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
		.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/^\s{0,3}#{1,6}\s+/gm, '')
		.replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/gm, '')
		.replace(/^\s*>\s?/gm, '')
		.replace(/(\*\*|__|\*|_|~~|`)/g, '')
		.replace(/\s+/g, ' ')
		.trim();
	return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

/** 1536 -> "1.5 KB". The server counts in powers of 1024. */
export function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes < 0) return '';
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	let n = bytes;
	let i = 0;
	while (n >= 1024 && i < units.length - 1) {
		n /= 1024;
		i++;
	}
	return `${i === 0 ? n : n.toFixed(n >= 10 ? 0 : 1)} ${units[i]}`;
}

const mb = 1024 * 1024;

/** Server limits are bytes (null = "use the server default"); the UI edits them in MB. */
export const bytesToMb = (bytes: number | null | undefined): string => (bytes === null || bytes === undefined ? '' : String(Math.round((bytes / mb) * 1000) / 1000));
export function mbToBytes(text: string): number | null {
	const t = text.trim();
	if (!t) return null;
	const n = Number(t);
	if (!Number.isFinite(n) || n < 0) throw new Error('Sizes must be a positive number of MB, or empty for the default.');
	return Math.round(n * mb);
}

/** How long something took: "0.4 s", "12 s", "2 min 5 s". */
export function duration(ms: number): string {
	if (ms < 9950) return `${(ms / 1000).toFixed(1)} s`;
	const s = Math.round(ms / 1000);
	return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}
