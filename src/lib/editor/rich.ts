// Formatting commands for the editable preview (a contenteditable showing the rendered note).
// They use the browser's own editing commands, so undo and the caret behave natively.
import { inlineShortcut, lineShortcut, tableHeaders, type FormatState } from './format.ts';

const exec = (cmd: string, value?: string) => document.execCommand(cmd, false, value);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function anchorEl(root: HTMLElement): Element | null {
	const s = getSelection();
	if (!s?.anchorNode || !root.contains(s.anchorNode)) return null;
	return s.anchorNode instanceof Element ? s.anchorNode : s.anchorNode.parentElement;
}

export function richState(root: HTMLElement): FormatState {
	const at = anchorEl(root);
	const inside = (sel: string) => !!at && !!at.closest(sel) && root.contains(at.closest(sel));
	const h = at?.closest('h1,h2,h3');
	const li = at?.closest('li');
	// Headings and table headers are bold by their style, which queryCommandState reports as bold formatting.
	const boldByStyle = !!at?.closest('h1,h2,h3,h4,h5,h6,th');
	return {
		bold: inside('strong,b') || (!!at && !boldByStyle && document.queryCommandState('bold')),
		italic: inside('em,i') || (!!at && document.queryCommandState('italic')),
		strike: inside('del,s,strike'),
		code: inside('code') && !inside('pre'),
		heading: h && root.contains(h) ? (Number(h.tagName[1]) as 1 | 2 | 3) : 0,
		list: !li || !root.contains(li) ? null : li.classList.contains('task-item') ? 'todo' : li.parentElement?.tagName === 'OL' ? 'number' : 'bullet',
		quote: inside('blockquote'),
		codeBlock: inside('pre'),
	};
}

function toggleBlockTag(root: HTMLElement, tag: string) {
	const at = anchorEl(root);
	exec('formatBlock', at?.closest(tag) && root.contains(at.closest(tag)) ? 'p' : tag);
}

function toggleTodo(root: HTMLElement) {
	const li = () => anchorEl(root)?.closest('li') ?? null;
	let item = li();
	if (item?.classList.contains('task-item')) {
		// back to a plain list item
		for (const x of Array.from(item.parentElement?.children ?? [])) {
			x.classList.remove('task-item');
			x.querySelector(':scope > input.task')?.remove();
		}
		return;
	}
	if (!item) exec('insertUnorderedList');
	item = li();
	if (!item) return;
	for (const x of Array.from(item.parentElement?.children ?? [])) {
		if (x.tagName !== 'LI' || x.classList.contains('task-item')) continue;
		x.classList.add('task-item');
		const box = document.createElement('input');
		box.type = 'checkbox';
		box.className = 'task';
		x.prepend(box, ' ');
	}
}

function toggleCode(root: HTMLElement) {
	const at = anchorEl(root);
	const code = at?.closest('code');
	if (code && root.contains(code) && !code.closest('pre')) {
		code.replaceWith(...Array.from(code.childNodes));
		return;
	}
	const text = getSelection()?.toString() ?? '';
	exec('insertHTML', `<code>${esc(text || 'code')}</code>`);
}

function insertTable(headers = ['Column 1', 'Column 2', 'Column 3']) {
	const row = (tag: string, cells: string[]) => `<tr>${cells.map((t) => `<${tag}>${esc(t) || '<br>'}</${tag}>`).join('')}</tr>`;
	const empty = row('td', headers.map(() => ''));
	exec('insertHTML', `<table><thead>${row('th', headers)}</thead><tbody>${empty}${empty}</tbody></table><p><br></p>`);
}

/** Runs a toolbar action in the editable preview. `askUrl` supplies a link address (null = cancelled). */
export function formatRich(root: HTMLElement, action: string, askUrl: () => string | null) {
	root.focus({ preventScroll: true });
	switch (action) {
		case 'bold': exec('bold'); break;
		case 'italic': exec('italic'); break;
		case 'strike': exec('strikeThrough'); break;
		case 'code': toggleCode(root); break;
		case 'h1': case 'h2': case 'h3': toggleBlockTag(root, action); break;
		case 'bullet': exec('insertUnorderedList'); break;
		case 'number': exec('insertOrderedList'); break;
		case 'todo': toggleTodo(root); break;
		case 'quote': {
			const at = anchorEl(root)?.closest('blockquote');
			if (at && root.contains(at)) exec('outdent');
			else exec('formatBlock', 'blockquote');
			break;
		}
		case 'codeBlock': toggleBlockTag(root, 'pre'); break;
		case 'link': {
			const at = anchorEl(root)?.closest('a');
			if (at && root.contains(at)) {
				exec('unlink');
				break;
			}
			const url = askUrl();
			if (!url) break;
			const text = getSelection()?.toString() ?? '';
			if (text) exec('createLink', url);
			else exec('insertHTML', `<a href="${esc(url)}">${esc(url)}</a>`);
			break;
		}
		case 'table': insertTable(); break;
	}
	// Chromium leaves an empty block behind after some commands; the editor listens for `input`, which these fire.
}

const LINE_BREAKS = 'br, p, div, h1, h2, h3, h4, h5, h6, ul, ol, pre, table, blockquote, hr';

/** Call after typing. Returns true when that completed a shortcut (see format.ts), which is then applied. */
export function typedShortcut(root: HTMLElement): boolean {
	const s = getSelection();
	const node = s?.anchorNode;
	if (!s?.isCollapsed || !node || !root.contains(node)) return false;
	const offset = s.anchorOffset;
	const at = node instanceof Element ? node : node.parentElement!;
	const special = at.closest('pre, code, td, th');
	if (special && root.contains(special)) return false;
	const found = at.closest('p, div, h1, h2, h3, h4, h5, h6, blockquote');
	const block = found && found !== root && root.contains(found) ? found : root;

	// The line starts after the last line break or block before the caret (a line can span several text nodes).
	const breaks = Array.from(block.querySelectorAll(LINE_BREAKS));
	const line = document.createRange();
	line.setStart(block, 0);
	line.setEnd(node, offset);
	const before = breaks.filter((el) => !el.contains(node) && line.intersectsNode(el)).at(-1);
	if (before) line.setStartAfter(before);
	const typed = line.toString().replace(/^\n/, ''); // the renderer puts a newline after each <br>
	const erase = (n: number) => {
		for (let i = 0; i < n; i++) exec('delete');
	};
	const item = at.closest('li');
	const inItem = !!item && root.contains(item);

	const inline = inlineShortcut(typed);
	if (inline) {
		for (let i = 0; i < inline.length; i++) s.modify('extend', 'backward', 'character');
		const { kind, text, url } = inline;
		const html =
			kind === 'img' ? `<img src="${esc(url)}" alt="">`
			: kind === 'a' ? `<a href="${esc(url)}">${esc(text)}</a>`
			: `<${kind}>${esc(text)}</${kind}>`;
		exec('insertHTML', `${html}&nbsp;`);
		return true;
	}
	const action = lineShortcut(typed);
	// In a list item only "[] " makes sense: it turns a bullet into a to-do.
	if (!action || (inItem && (action !== 'todo' || item.classList.contains('task-item')))) return false;

	// A paragraph with soft line breaks is split, so that only this line becomes the heading.
	const select = (el: Element) => {
		const r = document.createRange();
		r.selectNode(el);
		s.removeAllRanges();
		s.addRange(r);
	};
	if (block !== root && !inItem) {
		const after = breaks.find((el) => el.tagName === 'BR' && !el.contains(node) && !line.intersectsNode(el) && el !== before && !!(el.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING));
		if (after?.nextSibling?.textContent?.trim()) {
			select(after);
			exec('insertParagraph');
			s.collapse(node, offset);
		}
		if (before?.tagName === 'BR') {
			select(before);
			exec('insertParagraph');
			for (let i = 0; i < typed.length; i++) s.modify('move', 'forward', 'character');
		}
	}
	if (action === 'table') {
		const headers = tableHeaders(typed);
		erase(typed.length);
		insertTable(headers.length ? headers : undefined);
	} else if (action === 'rule') {
		erase(typed.length);
		exec('insertHorizontalRule');
	} else if (action === 'bullet' || action === 'number' || action === 'todo') {
		// A list takes the caret to the start of its item, so the shortcut goes first.
		erase(typed.length);
		if (action === 'todo') toggleTodo(root);
		else exec(action === 'bullet' ? 'insertUnorderedList' : 'insertOrderedList');
	} else {
		exec('formatBlock', action === 'quote' ? 'blockquote' : action === 'codeBlock' ? 'pre' : action);
		erase(typed.length);
	}
	return true;
}

/** Moves the caret from a code block to an empty paragraph below it. Returns false when it isn't in one. */
export function exitCodeBlock(root: HTMLElement): boolean {
	const pre = anchorEl(root)?.closest('pre');
	if (!pre || !root.contains(pre)) return false;
	let next = pre.nextElementSibling;
	if (next?.tagName !== 'P' || next.textContent?.trim() || next.querySelector('img, input')) {
		next = document.createElement('p');
		next.append(document.createElement('br'));
		pre.after(next);
	}
	getSelection()!.collapse(next, 0);
	next.scrollIntoView({ block: 'nearest' });
	return true;
}

/** Tab / Shift+Tab inside a table moves between cells. Returns true when it handled the key. */
export function tabInTable(root: HTMLElement, back: boolean): boolean {
	const cell = anchorEl(root)?.closest('td,th');
	if (!cell || !root.contains(cell)) return false;
	const cells = Array.from(cell.closest('table')!.querySelectorAll('td,th'));
	const next = cells[cells.indexOf(cell) + (back ? -1 : 1)];
	if (!next) return true;
	const r = document.createRange();
	r.selectNodeContents(next);
	const s = getSelection()!;
	s.removeAllRanges();
	s.addRange(r);
	return true;
}
