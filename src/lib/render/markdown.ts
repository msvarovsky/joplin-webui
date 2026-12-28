// Markdown -> sanitized HTML. Joplin resource links (":/<id>") are rewritten to
// data attributes; the note view resolves them to blob URLs after rendering.
import MarkdownIt from 'markdown-it';
import DOMPurify from 'dompurify';

const md = new MarkdownIt({ html: false, linkify: true, breaks: true });

const joplinLink = /^:\/([0-9a-fA-F]{32})(?:#.*)?$/;

// Allow ":/id" through markdown-it's link validator.
const defaultValidate = md.validateLink.bind(md);
md.validateLink = (url) => joplinLink.test(url) || defaultValidate(url);

md.renderer.rules.image = (tokens, idx, options, env, self) => {
	const t = tokens[idx];
	const src = String(t.attrGet('src') ?? '');
	const alt = md.utils.escapeHtml(t.content);
	const m = src.match(joplinLink);
	if (m) return `<img data-resource-id="${m[1]}" alt="${alt}">`;
	return `<img src="${md.utils.escapeHtml(src)}" alt="${alt}" loading="lazy" referrerpolicy="no-referrer">`;
};

const defaultLinkOpen = md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
	const t = tokens[idx];
	const href = String(t.attrGet('href') ?? '');
	const m = href.match(joplinLink);
	if (m) {
		t.attrSet('href', '#');
		t.attrSet('data-joplin-id', m[1]);
	} else {
		t.attrSet('target', '_blank');
		t.attrSet('rel', 'noopener noreferrer');
	}
	return defaultLinkOpen(tokens, idx, options, env, self);
};

// "- [ ] todo" / "- [x] done" -> read-only checkboxes.
md.core.ruler.after('inline', 'task-lists', (state) => {
	const t = state.tokens;
	for (let i = 2; i < t.length; i++) {
		if (t[i].type !== 'inline' || t[i - 1].type !== 'paragraph_open' || t[i - 2].type !== 'list_item_open') continue;
		const first = t[i].children?.[0];
		const m = first?.type === 'text' ? first.content.match(/^\[([ xX])\]\s+/) : null;
		if (!first || !m) continue;
		first.content = first.content.slice(m[0].length);
		const box = new state.Token('html_inline', '', 0);
		box.content = `<input type="checkbox" class="task" disabled${m[1] === ' ' ? '' : ' checked'}> `;
		t[i].children!.unshift(box);
		t[i - 2].attrJoin('class', 'task-item');
	}
});

export function renderMarkdown(source: string): string {
	return DOMPurify.sanitize(md.render(source), {
		ADD_ATTR: ['data-resource-id', 'data-joplin-id', 'target'],
		ADD_TAGS: ['input'],
	});
}
