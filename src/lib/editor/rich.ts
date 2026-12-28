// Formatting commands for the editable preview (a contenteditable showing the rendered note).
// They use the browser's own editing commands, so undo and the caret behave natively.
import type { FormatState } from './format.ts';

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

function insertTable() {
	const cell = (t: string, tag: string) => `<${tag}>${t || '<br>'}</${tag}>`;
	const row = (tag: string, t: string) => `<tr>${[1, 2, 3].map((i) => cell(t && `${t} ${i}`, tag)).join('')}</tr>`;
	exec('insertHTML', `<table><thead>${row('th', 'Column')}</thead><tbody>${row('td', '')}${row('td', '')}</tbody></table><p><br></p>`);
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
