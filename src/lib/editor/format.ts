// Markdown formatting for the note editor's toolbar. Every function takes the text and the selection
// (start/end offsets) and returns a single replacement, so the caller can apply it as one undoable change.

export interface Edit {
	/** Replace text[from, to) with `insert`... */
	from: number;
	to: number;
	insert: string;
	/** ...then select [selStart, selEnd) of the new text. */
	selStart: number;
	selEnd: number;
}

export type Inline = 'bold' | 'italic' | 'strike' | 'code';
export type Block = 'h1' | 'h2' | 'h3' | 'bullet' | 'number' | 'todo' | 'quote';

export const applyEdit = (text: string, e: Edit) => text.slice(0, e.from) + e.insert + text.slice(e.to);

const MARK: Record<Inline, string> = { bold: '**', italic: '*', strike: '~~', code: '`' };

const lineStart = (text: string, pos: number) => (pos <= 0 ? 0 : text.lastIndexOf('\n', pos - 1) + 1);
const lineEnd = (text: string, pos: number) => {
	const i = text.indexOf('\n', pos);
	return i < 0 ? text.length : i;
};
const caretAt = (pos: number, from = pos, to = pos, insert = ''): Edit => ({ from, to, insert, selStart: pos, selEnd: pos });

// ---------- inline: bold, italic, strike, code ----------

interface Token { kind: Inline; from: number; to: number }
interface Span { open: Token; close: Token | null }

/** The formatting markers on one line, in order. Escaped characters, code spans and a leading list bullet are not markers. */
function tokens(text: string, ls: number, le: number): Token[] {
	const out: Token[] = [];
	let i = ls + (/^\s*[-*+]\s+/.exec(text.slice(ls, le))?.[0].length ?? 0);
	let code = false;
	let boldOn = false;
	let italicOn = false;
	const add = (kind: Inline, from: number, to: number) => {
		out.push({ kind, from, to });
		if (kind === 'bold') boldOn = !boldOn;
		else if (kind === 'italic') italicOn = !italicOn;
	};
	while (i < le) {
		const c = text[i];
		if (c === '\\') {
			i += 2;
			continue;
		}
		if (c === '`') {
			let n = 0;
			while (i + n < le && text[i + n] === '`') n++;
			if (n === 1) {
				out.push({ kind: 'code', from: i, to: i + 1 });
				code = !code;
			}
			i += n;
			continue;
		}
		if (code) {
			i++;
		} else if (c === '*') {
			let n = 0;
			while (i + n < le && text[i + n] === '*') n++;
			if (n === 1) add('italic', i, i + 1);
			else if (n === 2) add('bold', i, i + 2);
			else if (n === 3) {
				// "***" opens or closes both. The inner one is closed first: italic is inside bold when italic is already on.
				if (italicOn) {
					add('italic', i, i + 1);
					add('bold', i + 1, i + 3);
				} else {
					add('bold', i, i + 2);
					add('italic', i + 2, i + 3);
				}
			} else if (n === 4) {
				add('bold', i, i + 2); // an empty pair
				add('bold', i + 2, i + 4);
			}
			i += n;
		} else if (c === '~' && i + 1 < le && text[i + 1] === '~') {
			out.push({ kind: 'strike', from: i, to: i + 2 });
			i += 2;
		} else {
			i++;
		}
	}
	return out;
}

/** Pairs up the markers of one kind: 1st with 2nd, 3rd with 4th... A last unpaired one is a span that is still open. */
function spansOf(toks: Token[], kind: Inline): Span[] {
	const list = toks.filter((t) => t.kind === kind);
	const out: Span[] = [];
	for (let i = 0; i < list.length; i += 2) out.push({ open: list[i], close: list[i + 1] ?? null });
	return out;
}

/** Wraps every non-blank line of a multi-line selection on its own (formatting can't run across paragraphs). */
function wrapLines(text: string, start: number, end: number, m: string): Edit {
	const insert = text
		.slice(start, end)
		.split('\n')
		.map((l) => (l.trim() ? l.replace(/^(\s*)(.*?)(\s*)$/, `$1${m}$2${m}$3`) : l))
		.join('\n');
	return { from: start, to: end, insert, selStart: start, selEnd: start + insert.length };
}

/**
 * Turns bold/italic/strike/inline code on or off.
 * - Selection: wraps it; if it is already inside such a span, takes just that part out of it.
 * - No selection: puts the markers in with the caret between them, ready for the next thing you type.
 *   Pressing again with the caret just before the closing marker steps out of it; with the markers
 *   still empty it removes them; in the middle of a formatted phrase it removes the formatting from it.
 */
export function toggleInline(text: string, start: number, end: number, kind: Inline): Edit | null {
	if (codeBlockAt(text, start)) return null;
	const m = MARK[kind];
	const ls = lineStart(text, start);
	const le = lineEnd(text, start);
	if (end > le) return wrapLines(text, start, end, m);
	const toks = tokens(text, ls, le);
	const spans = spansOf(toks, kind);
	// Is [from, to) nothing but other markers (e.g. the "*" between the "**" and the text in "***text***")?
	const onlyMarkers = (from: number, to: number) => {
		for (let i = from; i < to; i++) if (!toks.some((t) => t.from <= i && i < t.to)) return false;
		return true;
	};

	if (start !== end) {
		const sel = text.slice(start, end);
		if (!sel.trim()) return toggleInline(text, end, end, kind);
		const a = start + (sel.length - sel.trimStart().length);
		const b = end - (sel.length - sel.trimEnd().length);
		const inner = text.slice(a, b);

		const whole = spans.find((s) => s.close && s.open.from === a && s.close.to === b);
		if (whole) {
			return { from: a, to: b, insert: text.slice(whole.open.to, whole.close!.from), selStart: a, selEnd: a + (whole.close!.from - whole.open.to) };
		}
		const within = spans.find((s) => s.open.to <= a && b <= (s.close?.from ?? Infinity));
		if (within) {
			// Take [a, b) out of the span: close it before and reopen it after (or drop a marker that is right there).
			const dropOpen = onlyMarkers(within.open.to, a);
			const dropClose = !!within.close && onlyMarkers(b, within.close.from);
			const left = dropOpen ? text.slice(within.open.to, a) : m;
			const right = dropClose ? text.slice(b, within.close!.from) : m;
			const from = dropOpen ? within.open.from : a;
			const to = dropClose ? within.close!.to : b;
			const selStart = from + left.length;
			return { from, to, insert: left + inner + right, selStart, selEnd: selStart + inner.length };
		}
		return { from: a, to: b, insert: m + inner + m, selStart: a + m.length, selEnd: a + m.length + inner.length };
	}

	const at = spans.find((s) => s.open.to <= start && (!s.close || start <= s.close.from));
	if (!at) return caretAt(start + m.length, start, start, m + m);
	if (!at.close) return caretAt(start + m.length, start, start, m); // still open: close it here
	if (at.open.to === start && at.close.from === start) return caretAt(at.open.from, at.open.from, at.close.to); // empty pair
	if (at.close.from === start) return caretAt(at.close.to); // caret before the closing marker: step out
	const inside = text.slice(at.open.to, at.close.from);
	return caretAt(start - (at.open.to - at.open.from), at.open.from, at.close.to, inside); // unformat the phrase
}

// ---------- blocks: headings, lists, quote ----------

const parts = (line: string) => {
	const m = /^(\s*)((?:>\s?)*)(.*)$/.exec(line)!;
	return { indent: m[1], quote: m[2], rest: m[3] };
};
const headingLevel = (rest: string) => /^(#{1,6})\s/.exec(rest)?.[1].length ?? 0;
const listKind = (rest: string): 'todo' | 'bullet' | 'number' | null =>
	/^[-*+] \[[ xX]\] /.test(rest) ? 'todo' : /^[-*+] /.test(rest) ? 'bullet' : /^\d+[.)] /.test(rest) ? 'number' : null;
const stripHeading = (rest: string) => rest.replace(/^#{1,6}\s+/, '');
const stripList = (rest: string) => rest.replace(/^(?:[-*+] \[[ xX]\] |[-*+] |\d+[.)] )/, '');

function lineRange(text: string, start: number, end: number) {
	const ls = lineStart(text, start);
	const last = end > start && text[end - 1] === '\n' ? end - 1 : end;
	return { ls, le: lineEnd(text, last) };
}

/** Headings, bullet/numbered/to-do lists and quotes apply to every selected line, and toggle off when they are all already so. */
export function toggleBlock(text: string, start: number, end: number, kind: Block): Edit | null {
	if (codeBlockAt(text, start)) return null;
	const { ls, le } = lineRange(text, start, end);
	const old = text.slice(ls, le).split('\n');
	const ps = old.map(parts);
	let targets = ps.map((p, i) => (p.rest.trim() ? i : -1)).filter((i) => i >= 0);
	if (!targets.length) targets = ps.map((_, i) => i); // only blank lines: still let the user start a list on one

	const level = kind === 'h1' ? 1 : kind === 'h2' ? 2 : kind === 'h3' ? 3 : 0;
	const allOn =
		kind === 'quote' ? targets.every((i) => ps[i].quote !== '')
		: level ? targets.every((i) => headingLevel(ps[i].rest) === level)
		: targets.every((i) => listKind(ps[i].rest) === kind);

	const lines = [...old];
	let n = 0;
	for (const i of targets) {
		const { indent, quote, rest } = ps[i];
		let q = quote;
		let r = rest;
		if (kind === 'quote') {
			q = allOn ? quote.replace(/^>\s?/, '') : `> ${quote}`;
		} else if (level) {
			r = allOn ? stripHeading(rest) : `${'#'.repeat(level)} ${stripList(stripHeading(rest))}`;
		} else if (allOn) {
			r = stripList(rest);
		} else {
			const marker = kind === 'todo' ? '- [ ] ' : kind === 'bullet' ? '- ' : `${++n}. `;
			r = marker + stripList(stripHeading(rest));
		}
		lines[i] = indent + q + r;
	}

	const insert = lines.join('\n');
	if (start === end) {
		const pos = Math.max(ls, start + (insert.length - (le - ls)));
		return caretAt(pos, ls, le, insert);
	}
	return { from: ls, to: le, insert, selStart: ls, selEnd: ls + insert.length };
}

/**
 * Jira-style shortcuts: typed at the start of a line, followed by a space, they turn the line into that block.
 * On-screen keyboards may type a no-break space.
 */
const LINE_SHORTCUTS = [
	[/^h1\.$/i, 'h1'], [/^h2\.$/i, 'h2'], [/^h3\.$/i, 'h3'], [/^h4\.$/i, 'h4'], [/^h5\.$/i, 'h5'], [/^h6\.$/i, 'h6'],
	[/^[*-]$/, 'bullet'], [/^#$/, 'number'], [/^\[\]$/, 'todo'],
	[/^(?:bq\.|\{quote\})$/i, 'quote'], [/^(?:\{code\}|\{noformat\}|```)$/i, 'codeBlock'], [/^----$/, 'rule'],
	[/^\|\|(?:.*\|\|)?$/, 'table'], // "||" alone, or with the column names: "||one||two||"
] as const;

export const lineShortcut = (typed: string) =>
	/[ \u00a0]$/.test(typed) ? (LINE_SHORTCUTS.find(([re]) => re.test(typed.slice(0, -1)))?.[1] ?? null) : null;

/** The column names typed as "||one||two||". */
export const tableHeaders = (typed: string) => typed.slice(0, -1).split('||').slice(1, -1).map((h) => h.trim());

export interface InlineShortcut {
	/** How many characters before the caret it replaces, the space included. */
	length: number;
	kind: 'strong' | 'em' | 's' | 'code' | 'a' | 'img';
	text: string;
	url: string;
	markdown: string;
}

// Jira's marks count only at the start of a word, so that "2*3*" or "a well-known- " stay as they are.
const INLINE_SHORTCUTS = [
	[/\{\{([^{}\n]+)\}\}[ \u00a0]$/, 'code'],
	[/`([^`\n]+)`[ \u00a0]$/, 'code'],
	[/~~([^~\n]+)~~[ \u00a0]$/, 's'],
	[/(?<![^\s(])\*([^\s*](?:[^*\n]*[^\s*])?)\*[ \u00a0]$/, 'strong'],
	[/(?<![^\s(])_([^\s_](?:[^_\n]*[^\s_])?)_[ \u00a0]$/, 'em'],
	[/(?<![^\s(])-([^\s-](?:[^\n]*?[^\s-])?)-[ \u00a0]$/, 's'],
	[/(?<![^\s(])!(https?:\/\/[^\s!]+)![ \u00a0]$/, 'img'],
	[/(?<![^\s(])\[(?:([^\]|\n]+)\|)?(https?:\/\/[^\s\]|]+)\][ \u00a0]$/, 'a'],
] as const;

export function inlineShortcut(before: string): InlineShortcut | null {
	for (const [re, kind] of INLINE_SHORTCUTS) {
		const m = re.exec(before);
		if (!m) continue;
		const url = kind === 'a' ? m[2] : kind === 'img' ? m[1] : '';
		const text = kind === 'a' ? (m[1] ?? url) : kind === 'img' ? '' : m[1];
		const mark = { strong: '**', em: '_', s: '~~', code: '`', a: '', img: '' }[kind];
		const markdown = kind === 'a' ? `[${text}](${url})` : kind === 'img' ? `![](${url})` : mark + text + mark;
		return { length: m[0].length, kind, text, url, markdown };
	}
	return null;
}

/** The edit to make in the Markdown source once the space after a shortcut is in; null when there is nothing to change. */
export function shortcutEdit(text: string, start: number, end: number): Edit | null {
	if (start !== end || codeBlockAt(text, start)) return null;
	const ls = lineStart(text, start);
	const { indent, quote, rest } = parts(text.slice(ls, start));
	const from = ls + indent.length + quote.length;
	// "- " is already a list in Markdown, so "[] " typed after it still makes a to-do.
	const bare = rest.replace(/^[-*+] (?=\[\] )/, '');
	const action = lineShortcut(bare);
	if (action === 'table') {
		const headers = tableHeaders(bare);
		const e = insertTable(text.slice(0, from) + text.slice(start), from, from, headers.length ? headers : undefined);
		return { ...e, to: e.to + (start - from) };
	}
	if (action === 'codeBlock') return caretAt(from + 4, from, start, '```\n\n```');
	if (action) {
		const marker =
			action === 'bullet' ? '- ' : action === 'number' ? '1. ' : action === 'todo' ? '- [ ] ' : action === 'quote' ? '> '
			: action === 'rule' ? '---\n' : `${'#'.repeat(Number(action[1]))} `;
		// A rule right under a line of text would turn that line into a heading.
		const gap = action === 'rule' && from > 0 && !text.slice(0, from).endsWith('\n\n') ? '\n' : '';
		return marker === rest ? null : caretAt(from + gap.length + marker.length, from, start, gap + marker);
	}
	const found = inlineShortcut(rest);
	if (!found) return null;
	const insert = `${found.markdown} `;
	// Markdown's own "~~", "`" and "_" are already right.
	if (insert === rest.slice(-found.length).replace('\u00a0', ' ')) return null;
	return caretAt(start - found.length + insert.length, start - found.length, start, insert);
}

/**
 * Enter at the end of a list item or quote line starts the next item; Enter on an empty item ends the list.
 * Returns null when the key should just do what it normally does.
 */
export function continueList(text: string, start: number, end: number): Edit | null {
	if (start !== end || codeBlockAt(text, start)) return null;
	const ls = lineStart(text, start);
	const le = lineEnd(text, start);
	if (start !== le) return null;
	const { indent, quote, rest } = parts(text.slice(ls, le));
	const kind = listKind(rest);
	if (!kind && !quote) return null;

	const prefix = kind ? /^(?:[-*+] \[[ xX]\] |[-*+] |\d+[.)] )/.exec(rest)![0] : '';
	if (!rest.slice(prefix.length).trim()) {
		// Nothing typed in this item: leave the list (or the quote) instead of starting another.
		const kept = kind && quote ? indent + quote : '';
		return caretAt(ls + kept.length, ls, le, kept);
	}
	const next = kind === 'number' ? `${parseInt(prefix, 10) + 1}. ` : kind === 'todo' ? '- [ ] ' : kind === 'bullet' ? prefix : '';
	const insert = `\n${indent}${quote}${next}`;
	return caretAt(start + insert.length, start, start, insert);
}

// ---------- code blocks, links, tables ----------

/** The ``` fenced block containing `pos`, if any. */
export function codeBlockAt(text: string, pos: number): { from: number; to: number; inner: string } | null {
	let offset = 0;
	let open = -1;
	let openEnd = 0;
	for (const line of text.split('\n')) {
		const end = offset + line.length;
		if (/^\s*```/.test(line)) {
			if (open < 0) {
				open = offset;
				openEnd = end;
			} else {
				if (pos >= open && pos <= end) return { from: open, to: end, inner: text.slice(Math.min(openEnd + 1, offset), Math.max(offset - 1, openEnd + 1)) };
				open = -1;
			}
		}
		offset = end + 1;
	}
	return null;
}

/** Puts the caret on an empty line right after the code block it is in, adding one if needed. Null outside a block. */
export function exitCodeBlock(text: string, pos: number): Edit | null {
	const block = codeBlockAt(text, pos);
	if (!block) return null;
	const next = block.to + 1;
	const empty = next <= text.length && next === lineEnd(text, next);
	return caretAt(next, block.to, block.to, empty ? '' : '\n');
}

export function toggleCodeBlock(text: string, start: number, end: number): Edit {
	const block = codeBlockAt(text, start);
	if (block) return { from: block.from, to: block.to, insert: block.inner, selStart: block.from, selEnd: block.from + block.inner.length };

	if (start === end) {
		const pre = start === lineStart(text, start) ? '' : '\n';
		const post = start === lineEnd(text, start) ? '' : '\n';
		return caretAt(start + pre.length + 4, start, start, `${pre}\`\`\`\n\n\`\`\`${post}`);
	}
	const { ls, le } = lineRange(text, start, end);
	const lines = text.slice(ls, le);
	return { from: ls, to: le, insert: `\`\`\`\n${lines}\n\`\`\``, selStart: ls + 4, selEnd: ls + 4 + lines.length };
}

/** A link: the selection becomes its text (or, if it is a web address, its target); the part to fill in is left selected. */
export function insertLink(text: string, start: number, end: number): Edit {
	const sel = text.slice(start, end);
	if (!sel || /^https?:\/\/\S+$/.test(sel)) {
		const label = 'link text';
		const url = sel || 'https://';
		return { from: start, to: end, insert: `[${label}](${url})`, selStart: start + 1, selEnd: start + 1 + label.length };
	}
	const url = 'https://';
	const selStart = start + sel.length + 3;
	return { from: start, to: end, insert: `[${sel}](${url})`, selStart, selEnd: selStart + url.length };
}

/** A small empty table after the selection, set apart from the paragraphs around it. */
export function insertTable(text: string, start: number, end: number, headers = ['Column 1', 'Column 2', 'Column 3']): Edit {
	const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
	const empty = row(headers.map(() => ''));
	const table = [row(headers), row(headers.map(() => '---')), empty, empty].join('\n');
	const before = text.slice(0, end);
	const after = text.slice(end);
	const pre = !before ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
	const post = !after ? '' : after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
	const selStart = end + pre.length + 2;
	return { from: end, to: end, insert: pre + table + post, selStart, selEnd: selStart + headers[0].length };
}

/** Replaces the selection with `insert`, leaving the caret after it. */
export const insertText = (start: number, end: number, insert: string): Edit => caretAt(start + insert.length, start, end, insert);

// ---------- what is on at the caret (for the toolbar's pressed buttons) ----------

export interface FormatState {
	bold: boolean;
	italic: boolean;
	strike: boolean;
	code: boolean;
	heading: 0 | 1 | 2 | 3;
	list: 'bullet' | 'number' | 'todo' | null;
	quote: boolean;
	codeBlock: boolean;
}

export function formatState(text: string, start: number, end: number): FormatState {
	const codeBlock = !!codeBlockAt(text, start);
	const ls = lineStart(text, start);
	const le = lineEnd(text, start);
	const toks = codeBlock || end > le ? [] : tokens(text, ls, le);
	const on = (kind: Inline) => spansOf(toks, kind).some((s) => (s.open.to <= start && end <= (s.close?.from ?? Infinity)) || (s.open.from === start && s.close?.to === end));
	const { quote, rest } = parts(text.slice(ls, le));
	const h = headingLevel(rest);
	return {
		bold: on('bold'),
		italic: on('italic'),
		strike: on('strike'),
		code: on('code'),
		heading: h >= 1 && h <= 3 ? (h as 1 | 2 | 3) : 0,
		list: listKind(rest),
		quote: quote !== '',
		codeBlock,
	};
}
