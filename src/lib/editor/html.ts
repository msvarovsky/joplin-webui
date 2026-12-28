// The rendered note (as produced by render/markdown.ts, then edited by hand in a contenteditable) -> Markdown.
// Only the elements the renderer and the browser's editing commands produce are understood; anything else
// is flattened to its text.

const missingPrefix = '[missing attachment] ';

function escapeText(s: string): string {
	return s
		.replace(/[\\*`[\]~]/g, '\\$&')
		.replace(/(^|[^A-Za-z0-9])_|_(?![A-Za-z0-9])/g, (m) => m.replace('_', '\\_'))
		.replace(/ /g, ' ');
}

/** Escapes a line that would otherwise start a block ("# ", "- ", "1. ", "> "). */
function escapeLineStart(s: string): string {
	return s.replace(/^(\s*)(#{1,6} |[-+>] |\d+[.)] )/, '$1\\$2');
}

const wrap = (inner: string, mark: string) => {
	const m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
	return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : inner;
};

function inline(node: Node): string {
	if (node.nodeType === Node.TEXT_NODE) return escapeText((node.textContent ?? '').replace(/\r?\n/g, ' '));
	if (!(node instanceof HTMLElement)) return '';
	const kids = () => Array.from(node.childNodes).map(inline).join('');
	switch (node.tagName) {
		case 'BR': return '\n';
		case 'STRONG': case 'B': return wrap(kids(), '**');
		case 'EM': case 'I': return wrap(kids(), '*');
		case 'DEL': case 'S': case 'STRIKE': return wrap(kids(), '~~');
		case 'CODE': {
			const text = node.textContent ?? '';
			const fence = '`'.repeat(Math.max(0, ...Array.from(text.matchAll(/`+/g), (x) => x[0].length)) + 1);
			return text ? `${fence}${/^`|`$/.test(text) ? ` ${text} ` : text}${fence}` : '';
		}
		case 'A': {
			const text = kids();
			const joplinId = node.dataset.joplinId;
			const href = joplinId ? `:/${joplinId}` : (node.getAttribute('href') ?? '');
			if (!href || href === '#') return text;
			if (!joplinId && node.textContent === href) return node.textContent; // an auto-linked address
			return `[${text}](${href.replace(/[()\s]/g, encodeURIComponent)})`;
		}
		case 'IMG': {
			const id = (node as HTMLImageElement).dataset.resourceId;
			const alt = (node.getAttribute('alt') ?? '').replace(missingPrefix, '').replace(/[[\]]/g, '');
			const src = id ? `:/${id}` : (node.getAttribute('src') ?? '');
			return src ? `![${alt}](${src.replace(/[()\s]/g, encodeURIComponent)})` : '';
		}
		case 'INPUT': case 'AUDIO': return ''; // the player is added next to its link, which is what gets saved
		case 'UL': case 'OL': case 'PRE': case 'TABLE': case 'BLOCKQUOTE': return block(node);
		default: return kids();
	}
}

const blockTags = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'PRE', 'BLOCKQUOTE', 'TABLE', 'HR']);

/** Converts the children of `parent`: runs of inline content become paragraphs, block elements their Markdown. */
function blocks(parent: Node): string[] {
	const out: string[] = [];
	let run = '';
	const flush = () => {
		const t = run.replace(/^\n+|\n+$/g, '');
		if (t.trim()) out.push(t.split('\n').map(escapeLineStart).join('\n'));
		run = '';
	};
	for (const n of Array.from(parent.childNodes)) {
		if (n instanceof HTMLElement && blockTags.has(n.tagName)) {
			flush();
			const b = block(n);
			if (b) out.push(b);
		} else run += inline(n);
	}
	flush();
	return out;
}

const indent = (s: string, pad: string, first: string) => s.split('\n').map((l, i) => (i === 0 ? first + l : l ? pad + l : l)).join('\n');

function list(el: HTMLElement): string {
	const ordered = el.tagName === 'OL';
	let n = Number(el.getAttribute('start') ?? 1) || 1;
	const items: string[] = [];
	for (const li of Array.from(el.children)) {
		if (!(li instanceof HTMLElement) || li.tagName !== 'LI') continue;
		const box = li.querySelector(':scope > input[type=checkbox], :scope > p > input[type=checkbox]') as HTMLInputElement | null;
		const mark = ordered ? `${n++}. ` : '- ';
		const body = blocks(li).join('\n').replace(/[ \t]+$/gm, '').replace(box ? /^\s+/ : /^$/, '');
		const task = box ? (box.checked || box.hasAttribute('checked') ? '[x] ' : '[ ] ') : '';
		items.push(indent(body || '', ' '.repeat(mark.length), mark + task));
	}
	return items.join('\n');
}

function table(el: HTMLElement): string {
	const rows = Array.from(el.querySelectorAll('tr')).map((tr) =>
		Array.from(tr.children).map((c) => Array.from(c.childNodes).map(inline).join('').replace(/\n/g, ' ').replace(/\|/g, '\\|').trim()),
	);
	if (!rows.length) return '';
	const cols = Math.max(...rows.map((r) => r.length));
	const line = (r: string[]) => `| ${Array.from({ length: cols }, (_, i) => r[i] ?? '').join(' | ')} |`;
	return [line(rows[0]), line(Array(cols).fill('---')), ...rows.slice(1).map(line)].join('\n');
}

function block(el: HTMLElement): string {
	const tag = el.tagName;
	if (/^H[1-6]$/.test(tag)) {
		const t = Array.from(el.childNodes).map(inline).join('').replace(/\n/g, ' ').trim();
		return t ? `${'#'.repeat(Number(tag[1]))} ${t}` : '';
	}
	switch (tag) {
		case 'UL': case 'OL': return list(el);
		case 'LI': return blocks(el).join('\n');
		case 'HR': return '---';
		case 'TABLE': return table(el);
		case 'BLOCKQUOTE': return blocks(el).join('\n\n').split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');
		case 'PRE': {
			const copy = el.cloneNode(true) as HTMLElement;
			copy.querySelectorAll('br').forEach((br) => br.replaceWith('\n')); // the editor puts <br> between lines
			const code = (copy.textContent ?? '').replace(/\n$/, '');
			const lang = /language-(\S+)/.exec(el.querySelector('code')?.className ?? '')?.[1] ?? '';
			const fence = '`'.repeat(Math.max(2, ...Array.from(code.matchAll(/^`{3,}/gm), (x) => x[0].length)) + 1);
			return `${fence}${lang}\n${code}\n${fence}`;
		}
		default: return blocks(el).join('\n\n'); // P, DIV
	}
}

export function htmlToMarkdown(root: HTMLElement): string {
	return blocks(root).join('\n\n');
}
