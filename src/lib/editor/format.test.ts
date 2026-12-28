import { describe, expect, it } from 'vitest';
import { applyEdit, codeBlockAt, continueList, formatState, insertLink, insertTable, toggleBlock, toggleCodeBlock, toggleInline, type Edit } from './format';

/** Marks the selection with |..| (or a single | for a caret), applies the edit and returns the result in the same notation. */
function run(marked: string, f: (text: string, s: number, e: number) => Edit | null): string {
	const first = marked.indexOf('|');
	const second = marked.indexOf('|', first + 1);
	const s = first;
	const e = second < 0 ? first : second - 1;
	const text = second < 0 ? marked.replace('|', '') : marked.replace('|', '').replace('|', '');
	const edit = f(text, s, e);
	if (!edit) return marked;
	const out = applyEdit(text, edit);
	return edit.selStart === edit.selEnd
		? out.slice(0, edit.selStart) + '|' + out.slice(edit.selStart)
		: out.slice(0, edit.selStart) + '|' + out.slice(edit.selStart, edit.selEnd) + '|' + out.slice(edit.selEnd);
}
const inline = (kind: Parameters<typeof toggleInline>[3]) => (t: string, s: number, e: number) => toggleInline(t, s, e, kind);
const block = (kind: Parameters<typeof toggleBlock>[3]) => (t: string, s: number, e: number) => toggleBlock(t, s, e, kind);

describe('toggleInline with a selection', () => {
	it('wraps the selected text', () => {
		expect(run('say |hello| there', inline('bold'))).toBe('say **|hello|** there');
		expect(run('say |hello| there', inline('italic'))).toBe('say *|hello|* there');
		expect(run('say |hello| there', inline('strike'))).toBe('say ~~|hello|~~ there');
		expect(run('say |hello| there', inline('code'))).toBe('say `|hello|` there');
	});

	it('keeps spaces outside the markers', () => {
		expect(run('a| hello |b', inline('bold'))).toBe('a **|hello|** b');
	});

	it('toggles off when pressed again', () => {
		expect(run('say **|hello|** there', inline('bold'))).toBe('say |hello| there');
	});

	it('removes markers that are part of the selection', () => {
		expect(run('say |**hello**| there', inline('bold'))).toBe('say |hello| there');
	});

	it('tells bold from italic', () => {
		expect(run('**|hi|**', inline('italic'))).toBe('***|hi|***');
		expect(run('***|hi|***', inline('italic'))).toBe('**|hi|**');
		expect(run('***|hi|***', inline('bold'))).toBe('*|hi|*');
		expect(run('*|hi|*', inline('bold'))).toBe('***|hi|***');
	});

	it('takes only the selected part out of a bold phrase', () => {
		expect(run('**ab|cd|ef**', inline('bold'))).toBe('**ab**|cd|**ef**');
		expect(run('**|ab|cd**', inline('bold'))).toBe('|ab|**cd**');
		expect(run('**ab|cd|**', inline('bold'))).toBe('**ab**|cd|');
	});

	it('wraps each line of a multi-line selection', () => {
		expect(run('|one\n\ntwo|', inline('bold'))).toBe('|**one**\n\n**two**|');
	});

	it('does nothing inside a code block', () => {
		const t = '```\n|code|\n```';
		expect(run(t, inline('bold'))).toBe(t);
	});

	it('ignores a list bullet when looking for markers', () => {
		expect(run('* |item|', inline('italic'))).toBe('* *|item|*');
	});
});

describe('toggleInline with the caret only', () => {
	it('puts the markers in with the caret between', () => {
		expect(run('hello |', inline('bold'))).toBe('hello **|**');
		expect(run('|', inline('italic'))).toBe('*|*');
	});

	it('removes empty markers when pressed again', () => {
		expect(run('hello **|**', inline('bold'))).toBe('hello |');
	});

	it('steps out of the formatting when the caret is at its end', () => {
		expect(run('**hello|** more', inline('bold'))).toBe('**hello**| more');
	});

	it('removes the formatting from a phrase when the caret is inside it', () => {
		expect(run('a **he|llo** b', inline('bold'))).toBe('a he|llo b');
	});

	it('closes a span that was never closed', () => {
		expect(run('**hello|', inline('bold'))).toBe('**hello**|');
	});
});

describe('toggleBlock', () => {
	it('makes headings and toggles them off', () => {
		expect(run('|Title', block('h1'))).toBe('# |Title');
		expect(run('# |Title', block('h1'))).toBe('|Title');
		expect(run('# |Title', block('h2'))).toBe('## |Title');
	});

	it('makes bullet, numbered and to-do lists on every selected line', () => {
		expect(run('|a\nb|', block('bullet'))).toBe('|- a\n- b|');
		expect(run('|a\nb|', block('number'))).toBe('|1. a\n2. b|');
		expect(run('|a\nb|', block('todo'))).toBe('|- [ ] a\n- [ ] b|');
	});

	it('toggles a list off when every line already is one, and converts between kinds', () => {
		expect(run('|- a\n- b|', block('bullet'))).toBe('|a\nb|');
		expect(run('|- a\n- b|', block('number'))).toBe('|1. a\n2. b|');
		expect(run('|- a\nb|', block('bullet'))).toBe('|- a\n- b|');
	});

	it('quotes and unquotes', () => {
		expect(run('|hi', block('quote'))).toBe('> |hi');
		expect(run('> |hi', block('quote'))).toBe('|hi');
	});

	it('keeps indentation of nested items', () => {
		expect(run('  |a', block('bullet'))).toBe('  - |a');
	});

	it('lets you start a list on an empty line', () => {
		expect(run('|', block('bullet'))).toBe('- |');
	});
});

describe('continueList', () => {
	const go = (m: string) => run(m, continueList);
	it('starts the next bullet, number and to-do', () => {
		expect(go('- one|')).toBe('- one\n- |');
		expect(go('3. three|')).toBe('3. three\n4. |');
		expect(go('- [x] done|')).toBe('- [x] done\n- [ ] |');
	});
	it('continues a quote and keeps nesting', () => {
		expect(go('> hi|')).toBe('> hi\n> |');
		expect(go('  - nested|')).toBe('  - nested\n  - |');
	});
	it('ends the list on an empty item', () => {
		expect(go('- one\n- |')).toBe('- one\n|');
	});
	it('leaves ordinary lines and mid-line carets alone', () => {
		expect(go('plain|')).toBe('plain|');
		expect(go('- on|e')).toBe('- on|e');
		expect(go('**bold**|')).toBe('**bold**|');
	});
});

describe('code blocks, links and tables', () => {
	it('adds a fenced block with the caret inside, and takes it away again', () => {
		expect(run('|', (t, s, e) => toggleCodeBlock(t, s, e))).toBe('```\n|\n```');
		expect(run('```\nco|de\n```', (t, s, e) => toggleCodeBlock(t, s, e))).toBe('|code|');
	});

	it('fences the selected lines', () => {
		expect(run('|a\nb|', (t, s, e) => toggleCodeBlock(t, s, e))).toBe('```\n|a\nb|\n```');
	});

	it('finds the block around a position', () => {
		expect(codeBlockAt('x\n```\ny\n```\nz', 7)?.inner).toBe('y');
		expect(codeBlockAt('x\n```\ny\n```\nz', 0)).toBeNull();
	});

	it('makes links from the selection, a web address, or nothing', () => {
		expect(run('see |docs| now', (t, s, e) => insertLink(t, s, e))).toBe('see [docs](|https://|) now');
		expect(run('|https://a.example/x|', (t, s, e) => insertLink(t, s, e))).toBe('[|link text|](https://a.example/x)');
		expect(run('|', (t, s, e) => insertLink(t, s, e))).toBe('[|link text|](https://)');
	});

	it('inserts a table set apart from the paragraphs around it', () => {
		const out = applyEdit('before\nafter', insertTable('before\nafter', 6, 6));
		expect(out).toBe('before\n\n| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n\nafter');
	});
});

describe('formatState', () => {
	it('reports what is on at the caret', () => {
		const t = '# Head\n\nsome **bold *and italic*** text\n- [ ] task';
		expect(formatState(t, 2, 2).heading).toBe(1);
		const inBold = t.indexOf('bold') + 1;
		expect(formatState(t, inBold, inBold)).toMatchObject({ bold: true, italic: false });
		const inBoth = t.indexOf('italic') + 1;
		expect(formatState(t, inBoth, inBoth)).toMatchObject({ bold: true, italic: true });
		const plain = t.indexOf('text') + 1;
		expect(formatState(t, plain, plain)).toMatchObject({ bold: false, italic: false });
		const task = t.indexOf('task');
		expect(formatState(t, task, task).list).toBe('todo');
	});

	it('is quiet inside a code block', () => {
		const t = '```\n**x**\n```';
		expect(formatState(t, 6, 6)).toMatchObject({ bold: false, codeBlock: true });
	});
});
