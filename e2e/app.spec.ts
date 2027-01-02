import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

// Dev Joplin Server from deploy/docker-compose.dev.yml (the UI's host reaches it on localhost).
const server = 'http://localhost:22300';

type Page = import('@playwright/test').Page;

// Joplin Server allows 10 logins/minute/IP, so most tests reuse one session obtained via the API
// (injected into sessionStorage) and only a few go through the login form.
let cachedSession: Promise<string> | undefined;
function getSession(page: Page) {
	cachedSession ??= page.request
		.post('/api/sessions', { headers: { 'X-Joplin-Server': server }, data: { email: 'admin@localhost', password: 'admin' } })
		.then((r) => r.json())
		.then(({ id, user_id }) => JSON.stringify({ id, user_id, email: 'admin@localhost', server }));
	return cachedSession;
}

async function signedIn(page: Page) {
	const session = await getSession(page);
	await page.addInitScript((v) => {
		try {
			if (!sessionStorage.getItem('joplin.session')) sessionStorage.setItem('joplin.session', v);
		} catch { /* ignore */ }
	}, session);
	await page.goto('/');
	await expect(page.getByText('Notebooks')).toBeVisible();
}

/** Selects a server on the login page by adding it through the "New server" dialog. */
async function useServer(page: Page, url: string) {
	await page.getByRole('button', { name: 'New server', exact: true }).click();
	await page.getByLabel('URL').fill(url);
	await page.getByRole('button', { name: 'Add', exact: true }).click();
}

async function loginUi(page: Page) {
	await page.goto('/');
	await expect(page).toHaveURL(/\/login/);
	await useServer(page, server);
	await page.getByLabel('Email').fill('admin@localhost');
	await page.getByLabel('Password', { exact: true }).fill('admin');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByText('Notebooks')).toBeVisible();
}

test('rejects a wrong password', async ({ page }) => {
	await page.goto('/login');
	await useServer(page, server);
	await page.getByLabel('Email').fill('admin@localhost');
	await page.getByLabel('Password', { exact: true }).fill('nope');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('alert')).toBeVisible();
	await expect(page).toHaveURL(/\/login/);
});

test('browse, render, attachments, search, tags', async ({ page }) => {
	await signedIn(page);

	// Notebook hierarchy: Projects is nested under Work
	await expect(page.locator('.side').getByRole('button', { name: /^Work\b/ })).toBeVisible();
	await expect(page.getByRole('button', { name: /^Projects\b/ })).toBeVisible();
	await expect(page.getByRole('button', { name: /^Personal\b/ })).toBeVisible();
	await expect(page.locator('.note')).toHaveCount(3);

	// Rendered markdown
	await page.locator('.note', { hasText: 'Welcome' }).click();
	await expect(page.locator('.body h1')).toHaveText('Hello');
	await expect(page.locator('.body strong')).toHaveText('Joplin');
	await expect(page.locator('.body pre code')).toContainText('console.log(1)');
	await expect(page.locator('.tag')).toHaveText('important');

	// Attachment image resolved through .resource/<id> and the resource's mime type
	await page.locator('.note', { hasText: 'With image' }).click();
	const img = page.locator('.body img');
	await expect(img).toHaveAttribute('src', /^blob:/);
	await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);

	// A notebook lists only its own notes; those of its sub-notebooks appear under the sub-notebook
	await page.locator('.side').getByRole('button', { name: /^Work\b/ }).click();
	await expect(page.locator('.note')).toHaveCount(1);
	await expect(page.locator('.note')).toContainText('Welcome');
	await page.getByRole('button', { name: /^Projects\b/ }).click();
	await expect(page.locator('.note')).toHaveCount(1);
	await expect(page.locator('.note')).toContainText('With image');

	// Tag filter
	await page.getByRole('button', { name: /important/ }).click();
	await expect(page.locator('.note')).toHaveCount(1);

	// Search. A search narrows the chosen tags, so turn the tag off first.
	await sideTag(page, 'important').click();
	await page.getByRole('button', { name: /All notes/ }).click();
	await page.getByPlaceholder('Search notes…').fill('zebra');
	await page.getByPlaceholder('Search notes…').press('Enter');
	await expect(page.locator('.note')).toHaveCount(1);
	await expect(page.locator('.note')).toContainText('With image');
});

test('signs in through the form and lands on the notes', async ({ page }) => {
	await loginUi(page);
	await expect(page.locator('.note')).toHaveCount(3);
});

test('survives reload and signs out', async ({ page }) => {
	await signedIn(page);
	await page.reload();
	await expect(page.locator('.note')).toHaveCount(3);
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page).toHaveURL(/\/login/);
});

test('reports an unreachable server and a non-Joplin server', async ({ page }) => {
	await page.goto('/login');
	await page.getByLabel('Email').fill('a@b.c');
	await page.getByLabel('Password', { exact: true }).fill('x');

	await useServer(page, '127.0.0.1:9');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('alert')).toContainText('Cannot reach http://127.0.0.1:9');

	// The UI's own host answers /api/ping with HTML, not a Joplin Server
	await useServer(page, new URL(page.url()).origin);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('alert')).toBeVisible();
	await expect(page).toHaveURL(/\/login/);
});

test('remembers the last server on the login page', async ({ page }) => {
	await loginUi(page);
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page.getByLabel('Server', { exact: true })).toHaveValue(server);
});

test('password is unmasked only while the eye button is held', async ({ page }) => {
	await page.goto('/login');
	const pw = page.getByLabel('Password', { exact: true });
	const eye = page.getByRole('button', { name: 'Hold to show password' });
	await pw.fill('s3cret');
	await expect(pw).toHaveAttribute('type', 'password');

	await eye.hover();
	await page.mouse.down();
	await expect(pw).toHaveAttribute('type', 'text');
	await expect(pw).toHaveValue('s3cret');
	await page.mouse.up();
	await expect(pw).toHaveAttribute('type', 'password');

	// Releasing the button elsewhere, or moving off it, also re-masks
	await eye.hover();
	await page.mouse.down();
	await expect(pw).toHaveAttribute('type', 'text');
	await page.mouse.move(5, 5);
	await expect(pw).toHaveAttribute('type', 'password');
	await page.mouse.up();

	// Keyboard: visible while Space is held
	await eye.focus();
	await page.keyboard.down('Space');
	await expect(pw).toHaveAttribute('type', 'text');
	await page.keyboard.up('Space');
	await expect(pw).toHaveAttribute('type', 'password');

	// Holding the button must not submit the form
	await expect(page).toHaveURL(/\/login/);
});

test('renders task lists as read-only checkboxes', async ({ page }) => {
	await signedIn(page);
	await page.locator('.note', { hasText: 'Buy milk' }).click();
	const boxes = page.locator('.body input.task');
	await expect(boxes).toHaveCount(2);
	await expect(boxes.nth(0)).not.toBeChecked();
	await expect(boxes.nth(1)).toBeChecked();
	await expect(boxes.nth(0)).toBeDisabled();
});

test('search is live (no Enter needed) and shows previews and notebook names', async ({ page }) => {
	await signedIn(page);
	await expect(page.locator('.note', { hasText: 'Buy milk' }).locator('.nb')).toHaveText('Personal');
	await expect(page.locator('.note', { hasText: 'Welcome' }).locator('.snip')).toContainText('Hello This is Joplin on the web');
	await page.getByPlaceholder('Search notes…').pressSequentially('zebra');
	await expect(page.locator('.note')).toHaveCount(1);
	await expect(page.getByRole('heading', { level: 1, name: /Results for/ })).toBeVisible();
	await page.getByRole('banner').getByRole('button', { name: 'Clear search' }).click();
	await expect(page.locator('.note')).toHaveCount(3);
});

test('theme can be switched and is remembered', async ({ page }) => {
	await signedIn(page);
	const root = page.locator('html');
	const toggle = page.getByRole('button', { name: /^Theme:/ });
	await toggle.click(); // system -> light
	await expect(root).toHaveAttribute('data-theme', 'light');
	await toggle.click(); // -> dark
	await expect(root).toHaveAttribute('data-theme', 'dark');
	const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
	expect(bg).not.toBe('rgb(255, 255, 255)');
	await page.reload();
	await expect(root).toHaveAttribute('data-theme', 'dark');
});

test('the whole sync row starts a sync, whether you hit the text or the icon', async ({ page }) => {
	await signedIn(page);
	const row = page.getByRole('button', { name: /^Sync now/ });
	await expect(row).toContainText('Synced');
	await expect(row.locator('small')).toHaveText(/^took .+ s$/);
	await expect(row.locator('small')).toHaveCount(0, { timeout: 8000 });

	// One sync may need several delta requests (the change log is paged), so wait for "more than before".
	let syncs = 0;
	await page.route('**/api/items/root:/:/delta*', (route) => { syncs++; return route.continue(); });
	const syncedAfter = async (click: () => Promise<void>) => {
		const before = syncs;
		await click();
		await expect.poll(() => syncs).toBeGreaterThan(before);
		await expect(row).toBeEnabled();
	};

	await syncedAfter(() => row.locator('.status').click()); // on the text
	await expect(row.locator('small')).toHaveText(/^took .+ s$/); // shown again after each sync
	await syncedAfter(() => row.locator('.sync-icon').click()); // on the icon

	// A click on the empty part of the row counts too
	const box = (await row.boundingBox())!;
	await syncedAfter(() => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2));
});

test('desktop shows the sidebar permanently, without drawer buttons', async ({ page }) => {
	await signedIn(page);
	await expect(page.getByLabel('Navigation')).toBeInViewport();
	await expect(page.getByRole('button', { name: 'Open menu' })).toBeHidden();
	await expect(page.getByRole('button', { name: 'Close menu' })).toBeHidden();
});

test('downloads a backup that holds the notes and attachments', async ({ page }) => {
	await signedIn(page);
	await page.goto('/settings?tab=server');
	const started = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download backup' }).click();
	const download = await started;
	expect(download.suggestedFilename()).toMatch(/^joplin-backup-\d{4}-\d\d-\d\d-\d{4}\.jex$/);
	await expect(page.getByText(/^Backup created with/)).toBeVisible();
	await download.saveAs('test-results/backup.jex');

	// Walk the tar: a 512-byte header, then the data padded to a multiple of 512.
	const tar = await readFile('test-results/backup.jex');
	const files = new Map<string, Buffer>();
	for (let at = 0; tar[at]; ) {
		const field = (from: number, length: number) => tar.toString('utf8', at + from, at + from + length).replace(/\0.*$/s, '');
		const size = parseInt(field(124, 12), 8);
		files.set(field(0, 100), tar.subarray(at + 512, at + 512 + size));
		at += 512 + Math.ceil(size / 512) * 512;
	}
	expect(files.get(`${'0'.repeat(31)}a.md`)?.toString()).toContain('This is **Joplin** on the web.');
	expect(files.get(`resources/${'0'.repeat(30)}1e.png`)?.subarray(1, 4).toString()).toBe('PNG');
});

test.describe('phone layout', () => {
	test.use({ viewport: { width: 390, height: 800 } });

	test('shows one pane at a time and a menu drawer', async ({ page }) => {
		await signedIn(page);
		await expect(page.locator('.note').first()).toBeVisible();
		await expect(page.locator('.view')).toBeHidden();

		await page.locator('.note', { hasText: 'Welcome' }).click();
		await expect(page.locator('.body h1')).toHaveText('Hello');
		await expect(page.locator('.note').first()).toBeHidden(); // the list gives way to the note
		await page.getByRole('button', { name: /Notes$/ }).click(); // Back
		await expect(page.locator('.note').first()).toBeVisible();
		await expect(page.locator('.note')).toHaveCount(3);

		// The sidebar is off-canvas until the menu button is used
		const side = page.getByLabel('Navigation');
		await expect(side).not.toBeInViewport();
		await page.getByRole('button', { name: 'Open menu' }).click();
		await expect(side).toBeInViewport();
		await page.getByRole('button', { name: /^Personal\b/ }).click();
		await expect(side).not.toBeInViewport();
		await expect(page.locator('.note')).toHaveCount(1);
	});
});

// ---------------------------------------------------------------------------------------------
// Editing. Each test creates its own throwaway note on the dev server and always deletes it.
// ---------------------------------------------------------------------------------------------
const noteId = 'e0'.repeat(16);
const workFolder = '0'.repeat(31) + '1'; // seeded notebook "Work"

function noteRaw(title: string, body: string, updated: number) {
	const t = new Date(updated).toISOString();
	return `${title}\n\n${body}\n\nid: ${noteId}\nparent_id: ${workFolder}\ncreated_time: ${t}\nupdated_time: ${t}\nis_conflict: 0\nlatitude: 0.00000000\nlongitude: 0.00000000\naltitude: 0.0000\nauthor: \nsource_url: \nis_todo: 0\ntodo_due: 0\ntodo_completed: 0\nsource: joplin-desktop\nsource_application: net.cozic.joplin-desktop\napplication_data: \norder: 0\nuser_created_time: ${t}\nuser_updated_time: ${t}\nencryption_cipher_text: \nencryption_applied: 0\nmarkup_language: 1\nis_shared: 0\nshare_id: \nconflict_original_id: \nmaster_key_id: \nuser_data: \ndeleted_time: 0\ntype_: 1`;
}

const propsOf = (raw: string) => raw.slice(raw.lastIndexOf('\n\n') + 2).split('\n');
const prop = (raw: string, key: string) => propsOf(raw).find((l) => l.startsWith(`${key}:`))?.slice(key.length + 1).trim() ?? '';

async function serverApi(page: Page) {
	const { id } = JSON.parse(await getSession(page));
	const h = { 'X-Joplin-Server': server, 'X-API-AUTH': id };
	const item = (name: string) => `/api/items/root:/${name}:`;
	return {
		// The change log is paged (200 per page) and grows with every test run, so follow it to the end.
		delta: async () => {
			const out: { item_name: string; type: number }[] = [];
			for (let cursor = '', more = true; more; ) {
				const r = await (await page.request.get(`/api/items/root:/:/delta${cursor ? `?cursor=${cursor}` : ''}`, { headers: h })).json();
				out.push(...r.items);
				more = r.has_more;
				cursor = r.cursor;
			}
			return out;
		},
		raw: async (name = `${noteId}.md`) => (await page.request.get(`${item(name)}/content`, { headers: h })).text(),
		put: (name: string, text: string) => page.request.put(`${item(name)}/content`, { headers: { ...h, 'Content-Type': 'application/octet-stream' }, data: text }),
		del: (name: string) => page.request.delete(item(name), { headers: h }),
		locks: async () => (await (await page.request.get('/api/locks', { headers: h })).json()).items as unknown[],
		lock: (type: number, clientId: string) => page.request.post('/api/locks', { headers: h, data: { type, clientType: 3, clientId } }),
		unlock: (type: number, clientId: string) => page.request.delete(`/api/locks/${type}_3_${clientId}`, { headers: h }),
	};
}

type Api = Awaited<ReturnType<typeof serverApi>>;

/** Every stored item (notes, tags, links...) whose serialized text satisfies `match`. */
async function findItems(api: Api, match: (raw: string) => boolean) {
	// An item can be created and deleted on different pages: only its latest change counts.
	const latest = new Map<string, number>();
	for (const c of await api.delta()) latest.set(c.item_name, c.type);
	const names = [...latest].filter(([name, type]) => type !== 3 && /^[0-9a-f]{32}\.md$/.test(name)).map(([name]) => name);
	const out: { name: string; raw: string }[] = [];
	for (const name of names) {
		const raw = await api.raw(name);
		if (match(raw)) out.push({ name, raw });
	}
	return out;
}
const isTag = (raw: string, title: string) => raw.startsWith(`${title}\n\n`) && raw.endsWith('type_: 5');
/** Tags show before they are uploaded: wait for that before looking at the server or leaving the page. */
const tagsSaved = (page: Page) => expect(page.locator('.tags[aria-busy]')).toHaveAttribute('aria-busy', 'false');
const linksTo = (raw: string, noteId: string) => raw.includes(`note_id: ${noteId}`) && raw.endsWith('type_: 6');
const purge = async (api: Api, match: (raw: string) => boolean) => {
	for (const { name } of await findItems(api, match)) await api.del(name);
};

/** A tag's button in the sidebar, and the chips above the note list that say which tags filter it. */
const sideTag = (page: Page, name: string) => page.locator('.side').getByRole('button', { name, exact: true });
const tagFilters = (page: Page) => page.getByRole('group', { name: 'Filtered by tags' });

/** Creates the throwaway note, opens it in the UI, and removes it afterwards. */
async function withNote(page: Page, run: (api: Awaited<ReturnType<typeof serverApi>>, created: number) => Promise<void>, body = 'original body') {
	await getSession(page);
	const api = await serverApi(page);
	const created = Date.now() - 60_000;
	await api.put(`${noteId}.md`, noteRaw('Editable', body, created));
	try {
		await signedIn(page);
		await page.locator('.note', { hasText: 'Editable' }).click();
		await expect(page.locator('.body')).toContainText(body.split('\n')[0]);
		await run(api, created);
	} finally {
		await api.del(`${noteId}.md`);
	}
}

// Clicking the note body opens the editor (so does the Edit button in the header).
const edit = (page: Page) => page.locator('.body');
const save = (page: Page) => page.getByRole('button', { name: 'Save' });
/** Editing starts in the editable preview: go on to the Markdown source. */
async function editSource(page: Page) {
	await edit(page).click();
	await page.getByRole('tab', { name: 'Code' }).click();
}

test('edits a note and stores exactly the change on the server', async ({ page }) => {
	await withNote(page, async (api, created) => {
		const before = await api.raw();
		await editSource(page);
		await expect(save(page)).toBeDisabled(); // nothing changed yet

		await page.getByLabel('Title', { exact: true }).fill('Edited title');
		await page.getByLabel('Note body (Markdown)').fill('first line\n\n## A heading\n\n- point');
		await expect(page.getByText('Unsaved changes')).toBeVisible();
		await save(page).click();

		// Back in the reading view, rendered from the new content
		await expect(page.getByRole('heading', { level: 1, name: 'Edited title' })).toBeVisible();
		await expect(page.locator('.body h2')).toHaveText('A heading');
		await expect(save(page)).toHaveCount(0);

		// What the server stored
		const after = await api.raw();
		expect(after.startsWith('Edited title\n\nfirst line\n\n## A heading\n\n- point\n\nid: ')).toBe(true);
		const strip = (raw: string) => propsOf(raw).filter((l) => !/^(updated_time|user_updated_time):/.test(l));
		expect(strip(after)).toEqual(strip(before)); // every other property untouched (parent, created time, ...)
		expect(Date.parse(prop(after, 'updated_time'))).toBeGreaterThan(created);
		expect(prop(after, 'user_updated_time')).toBe(prop(after, 'updated_time'));
		expect(prop(after, 'parent_id')).toBe(workFolder);

		// The sync lock was released
		expect(await api.locks()).toEqual([]);

		// It survives a reload (fresh sync from the server)
		await page.reload();
		await page.locator('.note', { hasText: 'Edited title' }).click();
		await expect(page.locator('.body h2')).toHaveText('A heading');
	});
});

test('typing h2. and a space turns the line into a heading', async ({ page }) => {
	await withNote(page, async () => {
		await edit(page).click();
		const preview = page.getByRole('textbox', { name: 'Note body', exact: true });
		await preview.press('Control+End');
		await preview.press('Enter');
		await expect(page.getByRole('button', { name: 'Heading 2' })).toHaveAttribute('title', 'Heading 2 (h2. + space)');
		await preview.pressSequentially('h2. Heading two');
		await preview.press('Enter');
		await preview.pressSequentially('plain h1. text');
		await expect(preview.locator('h2')).toHaveText('Heading two');
		await expect(preview.locator('h1')).toHaveCount(0);

		await page.getByRole('tab', { name: 'Code' }).click();
		const source = page.getByLabel('Note body (Markdown)');
		await expect(source).toHaveValue('original body\n\n## Heading two\n\nplain h1. text');
		await source.press('Control+End');
		await source.press('Enter');
		await source.pressSequentially('h3. Heading three');
		await expect(source).toHaveValue(/\n### Heading three$/);
		await page.getByRole('button', { name: 'Cancel' }).click();
		await page.getByRole('button', { name: 'Discard changes' }).click();
	});
});

test('a heading shortcut after a soft line break changes only that line', async ({ page }) => {
	await withNote(page, async () => {
		await edit(page).click();
		const preview = page.getByRole('textbox', { name: 'Note body', exact: true });
		await preview.getByText('second').click();
		await preview.press('End');
		await preview.press('Shift+Enter');
		await preview.pressSequentially('h1. middle');
		await expect(preview.locator('h1')).toHaveText('middle');
		await page.getByRole('tab', { name: 'Code' }).click();
		await expect(page.getByLabel('Note body (Markdown)')).toHaveValue(/^first\s+second\n\n# middle\n\nthird$/);
		await page.getByRole('button', { name: 'Cancel' }).click();
		await page.getByRole('button', { name: 'Discard changes' }).click();
	}, 'first\nsecond\nthird');
});

test('Jira-style shortcuts format what is typed in the preview', async ({ page }) => {
	await withNote(page, async () => {
		const preview = page.getByRole('textbox', { name: 'Note body', exact: true });
		const source = page.getByLabel('Note body (Markdown)');
		for (const [typed, markdown] of [
			['* item', '- item'],
			['- item', '- item'],
			['# item', '1. item'],
			['[] task', '- [ ] task'],
			['* [] task', '- [ ] task'],
			['bq. quoted', '> quoted'],
			['{code} x = 1', '```\nx = 1\n```'],
			['a ~~gone~~ b', 'a ~~gone~~ b'],
			['a -gone- b', 'a ~~gone~~ b'],
			['a *big* b', 'a **big** b'],
			['a _soft_ b', 'a *soft* b'],
			['a [docs|https://example.com/a] b', 'a [docs](https://example.com/a) b'],
			['a !https://example.com/p.png! b', 'a ![](https://example.com/p.png) b'],
			['h5. deep', '##### deep'],
			['---- ', '---'],
			['a {{x}} b', 'a `x` b'],
			['|| head', '| Column 1 | Column 2 | Column 3 |'],
			['||one||two|| ', '| one | two |'],
		]) {
			await edit(page).click();
			await preview.press('Control+End');
			await preview.press('Enter');
			await preview.pressSequentially(typed);
			await page.getByRole('tab', { name: 'Code' }).click();
			const value = (await source.inputValue()).replace(/\u00a0/g, ' ');
			expect.soft(value, typed).toContain(`original body\n\n${markdown}`);
			await page.getByRole('button', { name: 'Cancel' }).click();
			await page.getByRole('button', { name: 'Discard changes' }).click();
		}
		await edit(page).click();
		await page.getByRole('tab', { name: 'Code' }).click();
		for (const [typed, markdown] of [['* a', '- a'], ['# a', '1. a'], ['## b', '## b'], ['[] a', '- [ ] a'], ['- [] a', '- [ ] a'], ['bq. a', '> a'], ['{code} a', '```\na\n```'], ['{{a}} b', '`a` b'], ['*a* b', '**a** b'], ['**a** b', '**a** b'], ['x -a- b', 'x ~~a~~ b'], ['a well-known- b', 'a well-known- b'], ['[d|https://e.com] b', '[d](https://e.com) b'], ['h4. a', '#### a'], ['||a||b|| ', '| a | b |\n| --- | --- |\n|  |  |\n|  |  |']]) {
			await source.fill('');
			await source.pressSequentially(typed);
			await expect.soft(source, typed).toHaveValue(markdown);
		}
		const chooser = page.waitForEvent('filechooser');
		await source.press('Alt+Shift+I');
		await chooser;
		await page.getByRole('button', { name: 'Cancel' }).click();
		await page.getByRole('button', { name: 'Discard changes' }).click();
	});
});

test('Ctrl+Enter leaves a code block for the line below it', async ({ page }) => {
	await withNote(page, async () => {
		await edit(page).click();
		const preview = page.getByRole('textbox', { name: 'Note body', exact: true });
		const source = page.getByLabel('Note body (Markdown)');
		await preview.press('Control+End');
		await preview.press('Enter');
		await preview.pressSequentially('{code} x = 1');
		await expect(page.getByText('to continue below')).toBeVisible();
		await preview.press('Control+Enter');
		await expect(page.getByText('to continue below')).toBeHidden();
		await preview.pressSequentially('after');
		await page.getByRole('tab', { name: 'Code' }).click();
		await expect(source).toHaveValue('original body\n\n```\nx = 1\n```\n\nafter');

		await source.fill('```\nx\n```\nrest');
		await source.press('Control+Home');
		await source.press('ArrowDown');
		await source.press('Control+Enter');
		await source.pressSequentially('after');
		await expect(source).toHaveValue('```\nx\n```\nafter\nrest');
		await page.getByRole('button', { name: 'Cancel' }).click();
		await page.getByRole('button', { name: 'Discard changes' }).click();
	});
});

test('clicking the title or the body starts editing in that field', async ({ page }) => {
	await withNote(page, async () => {
		await page.getByRole('button', { name: 'Edit note' }).click();
		await expect(page.getByRole('textbox', { name: 'Note body', exact: true })).toBeFocused();
		await page.getByRole('button', { name: 'Cancel' }).click();

		await page.locator('h1', { hasText: 'Editable' }).click();
		await expect(page.getByLabel('Title', { exact: true })).toBeFocused();
		await page.getByRole('button', { name: 'Cancel' }).click();

		await page.locator('.body').getByText('original body').click();
		await expect(page.getByRole('textbox', { name: 'Note body', exact: true })).toBeFocused();
		await page.getByRole('button', { name: 'Cancel' }).click();

		// Selecting text (to copy it) must not open the editor
		const box = (await page.locator('.body').getByText('original body').boundingBox())!;
		await page.mouse.move(box.x + 2, box.y + box.height / 2);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 5 });
		await page.mouse.up();
		await expect(save(page)).toHaveCount(0);
	});
});

test('the formatting toolbar writes the Markdown for you', async ({ page }) => {
	await withNote(page, async () => {
		await editSource(page);
		const body = page.getByLabel('Note body (Markdown)');
		const select = (from: number, to: number) => body.evaluate((el: HTMLTextAreaElement, [a, b]) => el.setSelectionRange(a, b), [from, to]);

		// A selection becomes bold, and the button shows it is on
		await body.fill('hello world');
		await select(6, 11);
		await page.getByRole('button', { name: 'Bold' }).click();
		await expect(body).toHaveValue('hello **world**');
		await expect(page.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
		await page.getByRole('button', { name: 'Bold' }).click();
		await expect(body).toHaveValue('hello world');

		// With nothing selected, the next thing typed is bold
		await select(11, 11);
		await page.keyboard.press('Control+b');
		await page.keyboard.type(' bolder');
		await expect(body).toHaveValue('hello world** bolder**');

		// Lists continue on Enter, and Enter on an empty item ends them
		await body.fill('');
		await page.getByRole('button', { name: 'Bulleted list' }).click();
		await page.keyboard.type('one');
		await page.keyboard.press('Enter');
		await page.keyboard.type('two');
		await page.keyboard.press('Enter');
		await page.keyboard.press('Enter');
		await expect(body).toHaveValue('- one\n- two\n');

		// And it is one undo step per button
		await page.keyboard.press('Control+z');
		await expect(body).not.toHaveValue('- one\n- two\n');
	});
});

test('asks before throwing away unsaved edits', async ({ page }) => {
	await withNote(page, async (api) => {
		await editSource(page);
		await page.getByLabel('Note body (Markdown)').fill('half-written');

		// Opening another note
		await page.locator('.note', { hasText: 'Welcome' }).click();
		const dialog = page.getByRole('dialog', { name: 'Save your changes?' });
		await expect(dialog).toBeVisible();
		await dialog.getByRole('button', { name: 'Keep editing' }).click();
		await expect(dialog).toBeHidden();
		await expect(page.getByLabel('Note body (Markdown)')).toHaveValue('half-written');

		await page.locator('.note', { hasText: 'Welcome' }).click();
		await dialog.getByRole('button', { name: 'Discard changes' }).click();
		await expect(page.locator('.body h1')).toHaveText('Hello'); // Welcome is open now

		// Saving from the dialog writes the note and goes on to the one that was clicked
		await page.locator('.note', { hasText: 'Editable' }).click();
		await editSource(page);
		await page.getByLabel('Title', { exact: true }).fill('Editable');
		await page.getByLabel('Note body (Markdown)').fill('original body, saved on leaving');
		await page.locator('.note', { hasText: 'Welcome' }).click();
		await dialog.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(page.locator('.body h1')).toHaveText('Hello');
		expect(await api.raw()).toContain('saved on leaving');

		// Cancel button
		await page.locator('.note', { hasText: 'Editable' }).click();
		await edit(page).click();
		await page.getByLabel('Title', { exact: true }).fill('nope');
		await page.getByRole('button', { name: 'Cancel' }).click();
		await dialog.getByRole('button', { name: 'Discard changes' }).click();
		await expect(page.getByRole('heading', { level: 1, name: 'Editable' })).toBeVisible();

		// Nothing was written
		expect(await api.raw()).toContain('Editable\n\noriginal body, saved on leaving');
	});
});

test('Cancel without changes leaves immediately; Esc and Ctrl+S work', async ({ page }) => {
	await withNote(page, async (api) => {
		await edit(page).click();
		await page.getByRole('button', { name: 'Cancel' }).click();
		await expect(page.getByRole('dialog')).toBeHidden();
		await expect(edit(page)).toBeVisible();

		await edit(page).click();
		await page.keyboard.press('Escape');
		await expect(edit(page)).toBeVisible();

		await editSource(page);
		await page.getByLabel('Note body (Markdown)').fill('saved with the keyboard');
		await page.keyboard.press('Control+s');
		await expect(page.locator('.body')).toContainText('saved with the keyboard');
		expect(await api.raw()).toContain('saved with the keyboard');
	});
});

test('the preview tab renders Markdown without saving', async ({ page }) => {
	await withNote(page, async (api) => {
		await editSource(page);
		await page.getByLabel('Note body (Markdown)').fill('# Big\n\n- [x] done\n- [ ] todo');
		await page.getByRole('tab', { name: 'Preview' }).click();
		await expect(page.locator('.preview h1')).toHaveText('Big');
		await expect(page.locator('.preview input.task')).toHaveCount(2);
		await page.getByRole('tab', { name: 'Code' }).click();
		await expect(page.getByLabel('Note body (Markdown)')).toHaveValue('# Big\n\n- [x] done\n- [ ] todo');
		expect(await api.raw()).toContain('original body');
	});
});

test('the preview can be edited directly and the toolbar works there', async ({ page }) => {
	await withNote(page, async () => {
		await editSource(page);
		await page.getByLabel('Note body (Markdown)').fill('hello world');
		await page.getByRole('tab', { name: 'Preview' }).click();
		await page.locator('.preview').click();
		await page.keyboard.press('Control+a');
		await page.getByRole('button', { name: 'Bold' }).click();
		await page.getByRole('button', { name: 'Bulleted list' }).click();
		await page.getByRole('tab', { name: 'Code' }).click();
		await expect(page.getByLabel('Note body (Markdown)')).toHaveValue('- **hello world**');
	});
});

test('a change made elsewhere is detected: use their version',async ({ page }) => {
	await withNote(page, async (api, created) => {
		await editSource(page);
		await page.getByLabel('Note body (Markdown)').fill('my version');

		await api.put(`${noteId}.md`, noteRaw('Their title', 'their version', created + 5000));
		await page.getByRole('button', { name: 'Sync now' }).click();
		await expect(page.getByText('updated on the server while you were editing')).toBeVisible();

		await save(page).click();
		const dialog = page.getByRole('dialog', { name: 'This note changed on the server' });
		await expect(dialog).toBeVisible();
		expect(await api.raw()).toContain('their version'); // nothing written yet

		await dialog.getByRole('button', { name: 'Use their version' }).click();
		await expect(page.getByRole('heading', { level: 1, name: 'Their title' })).toBeVisible();
		await expect(page.locator('.body')).toContainText('their version');
		expect(await api.raw()).toContain('their version');
	});
});

test('a change made elsewhere is detected: overwrite', async ({ page }) => {
	await withNote(page, async (api, created) => {
		await editSource(page);
		await page.getByLabel('Note body (Markdown)').fill('my version');
		await api.put(`${noteId}.md`, noteRaw('Their title', 'their version', created + 5000));

		await save(page).click();
		const dialog = page.getByRole('dialog', { name: 'This note changed on the server' });
		await dialog.getByRole('button', { name: 'Overwrite with mine' }).click();
		await expect(page.locator('.body')).toContainText('my version');

		const after = await api.raw();
		expect(after).toContain('my version');
		expect(after).not.toContain('their version');
		expect(Date.parse(prop(after, 'updated_time'))).toBeGreaterThan(created + 5000);
		expect(await api.locks()).toEqual([]);
	});
});

test('explains it when another app holds an exclusive lock, and writes nothing', async ({ page }) => {
	await withNote(page, async (api) => {
		const other = 'f'.repeat(32);
		expect((await api.lock(2, other)).ok()).toBe(true);
		try {
			await editSource(page);
			await page.getByLabel('Note body (Markdown)').fill('blocked edit');
			await save(page).click();
			await expect(page.getByRole('alert')).toContainText('Another Joplin app is working on this server');
			expect(await api.raw()).toContain('original body');
			// the draft is still there and can be saved once the lock is gone
			await expect(page.getByLabel('Note body (Markdown)')).toHaveValue('blocked edit');
		} finally {
			await api.unlock(2, other);
		}
		await save(page).click();
		await expect(page.locator('.body')).toContainText('blocked edit');
	});
});

test.describe('editing on a phone', () => {
	test.use({ viewport: { width: 360, height: 700 } });

	test('the toolbar fits the screen so Save is reachable', async ({ page }) => {
		await withNote(page, async (api) => {
			await expect(edit(page)).toBeInViewport();
			await editSource(page);
			await page.getByLabel('Note body (Markdown)').fill('typed on a phone');
			await expect(save(page)).toBeInViewport({ ratio: 1 });
			await expect(page.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
			await save(page).click();
			await expect(page.locator('.body')).toContainText('typed on a phone');
			expect(await api.raw()).toContain('typed on a phone');
		});
	});
});

const importantTagId = '0'.repeat(30) + '14'; // seeded tag "important"

test('creates a tag with no notes from the sidebar', async ({ page }) => {
	await getSession(page);
	const api = await serverApi(page);
	const title = 'Standalone Tag';
	try {
		await signedIn(page);
		await page.getByRole('button', { name: 'New tag' }).click();
		await page.getByLabel('New tag name').fill(title);
		await page.keyboard.press('Enter');

		// It opens the new, empty tag
		await expect(tagFilters(page)).toContainText(title);
		await expect(page.getByText('No notes use this tag yet')).toBeVisible();
		await expect(sideTag(page, title)).toBeVisible();

		// On the server it is a lone tag item: no notebook, no note linked to it
		const tags = await findItems(api, (raw) => isTag(raw, title));
		expect(tags).toHaveLength(1);
		expect(prop(tags[0].raw, 'parent_id')).toBe('');
		const tagId = prop(tags[0].raw, 'id');
		expect(tagId).toMatch(/^[0-9a-f]{32}$/);
		expect(await findItems(api, (raw) => raw.endsWith('type_: 6') && raw.includes(`tag_id: ${tagId}`))).toHaveLength(0);
		expect(await api.locks()).toEqual([]);

		await page.reload();
		await expect(sideTag(page, title)).toBeVisible();
	} finally {
		await purge(api, (raw) => isTag(raw, title));
	}
});

test('a new tag name is checked: duplicates (any case) are reused, commas refused', async ({ page }) => {
	await getSession(page);
	const api = await serverApi(page);
	await signedIn(page);
	const tagCount = async () => (await findItems(api, (raw) => raw.endsWith('type_: 5'))).length;
	const before = await tagCount();

	await page.getByRole('button', { name: 'New tag' }).click();
	await page.getByLabel('New tag name').fill('  IMPORTANT ');
	await page.keyboard.press('Enter');
	await expect(tagFilters(page)).toContainText('important'); // the existing one
	expect(await tagCount()).toBe(before);

	await page.getByRole('button', { name: 'New tag' }).click();
	await page.getByLabel('New tag name').fill('a,b');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('alert')).toContainText("can't contain commas");
	await page.keyboard.press('Escape');
	await expect(page.getByLabel('New tag name')).toBeHidden();
	expect(await tagCount()).toBe(before);
});

test('adds an existing tag to a note and removes it again', async ({ page }) => {
	await withNote(page, async (api) => {
		try {
			await page.getByRole('button', { name: 'Add tag' }).click();
			await page.getByRole('combobox', { name: 'Tag name' }).fill('impo');
			await page.getByRole('option', { name: 'important' }).click();
			await expect(page.locator('.tag', { hasText: 'important' })).toBeVisible();
			await tagsSaved(page);
			await expect(page.getByRole('combobox', { name: 'Tag name' })).toBeHidden();

			const links = await findItems(api, (raw) => linksTo(raw, noteId));
			expect(links).toHaveLength(1);
			expect(prop(links[0].raw, 'tag_id')).toBe(importantTagId);
			expect(await api.locks()).toEqual([]);

			// it's now a notebook-independent filter too
			await page.reload();
			await page.locator('.note', { hasText: 'Editable' }).click();
			await expect(page.locator('.tag', { hasText: 'important' })).toBeVisible();
			await tagsSaved(page);

			await page.getByRole('button', { name: 'Remove tag important' }).click();
			await expect(page.locator('.tag')).toHaveCount(0);
			await tagsSaved(page);
			expect(await findItems(api, (raw) => linksTo(raw, noteId))).toHaveLength(0);
			expect(await api.raw(`${importantTagId}.md`)).toContain('important'); // the tag itself stays
		} finally {
			await purge(api, (raw) => linksTo(raw, noteId));
		}
	});
});

test('creates a tag while tagging from the editor, with the keyboard', async ({ page }) => {
	await withNote(page, async (api) => {
		try {
			await edit(page).click();
			await page.getByRole('button', { name: 'Add tag' }).click();
			const box = page.getByRole('combobox', { name: 'Tag name' });
			await box.fill('Brand New');
			await expect(page.getByRole('option', { name: 'Create “Brand New”' })).toBeVisible();
			await box.press('Enter');

			await expect(page.locator('.tag', { hasText: 'Brand New' })).toBeVisible();
			await tagsSaved(page);
			await expect(save(page)).toBeDisabled(); // tags are separate from the note text: not a pending edit

			const tags = await findItems(api, (raw) => isTag(raw, 'Brand New'));
			expect(tags).toHaveLength(1);
			const links = await findItems(api, (raw) => linksTo(raw, noteId));
			expect(links).toHaveLength(1);
			expect(prop(links[0].raw, 'tag_id')).toBe(prop(tags[0].raw, 'id'));

			// Esc closes the picker without also cancelling the edit
			await page.getByRole('button', { name: 'Add tag' }).click();
			await page.keyboard.press('Escape');
			await expect(page.getByRole('combobox', { name: 'Tag name' })).toBeHidden();
			await expect(save(page)).toBeVisible();

			await page.getByRole('button', { name: 'Cancel' }).click();
			await expect(page.locator('.tag', { hasText: 'Brand New' })).toBeVisible();
			await tagsSaved(page);
		} finally {
			await purge(api, (raw) => linksTo(raw, noteId) || isTag(raw, 'Brand New'));
		}
	});
});

test('typing an existing tag name in another case picks that tag instead of creating one', async ({ page }) => {
	await withNote(page, async (api) => {
		try {
			const tagCount = async () => (await findItems(api, (raw) => raw.endsWith('type_: 5'))).length;
			const before = await tagCount();
			await page.getByRole('button', { name: 'Add tag' }).click();
			const box = page.getByRole('combobox', { name: 'Tag name' });
			await box.fill('IMPORTANT');
			await expect(page.getByRole('option', { name: 'important' })).toBeVisible();
			await expect(page.getByRole('option', { name: /Create/ })).toHaveCount(0);
			await box.press('Enter');
			await expect(page.locator('.tag', { hasText: 'important' })).toBeVisible();
			await tagsSaved(page);
			expect(await tagCount()).toBe(before);

			// Already attached: it's no longer offered
			await page.getByRole('button', { name: 'Add tag' }).click();
			await page.getByRole('combobox', { name: 'Tag name' }).fill('important');
			await expect(page.getByText('Already on this note.')).toBeVisible();
		} finally {
			await purge(api, (raw) => linksTo(raw, noteId));
		}
	});
});

const ownTagId = 'ab'.repeat(16);
const stamp = (ms: number) => new Date(ms).toISOString();
const tagRaw = (title: string, ms: number) =>
	`${title}\n\nid: ${ownTagId}\ncreated_time: ${stamp(ms)}\nupdated_time: ${stamp(ms)}\nuser_created_time: ${stamp(ms)}\nuser_updated_time: ${stamp(ms)}\nencryption_cipher_text: \nencryption_applied: 0\nis_shared: 0\nparent_id: \nuser_data: \ntype_: 5`;
const linkRaw = (id: string, forNote: string, ms: number) =>
	`id: ${id}\nnote_id: ${forNote}\ntag_id: ${ownTagId}\ncreated_time: ${stamp(ms)}\nupdated_time: ${stamp(ms)}\nuser_created_time: ${stamp(ms)}\nuser_updated_time: ${stamp(ms)}\nencryption_cipher_text: \nencryption_applied: 0\nis_shared: 0\ntype_: 6`;
const usesOwnTag = (raw: string) => raw.includes(`id: ${ownTagId}`) || raw.includes(`tag_id: ${ownTagId}`);

test.describe('tagging by touch', () => {
	test.use({ hasTouch: true });

	test('tapping a tag in the list over the note body does not start editing', async ({ page }) => {
		await withNote(page, async (api) => {
			try {
				await page.getByRole('button', { name: 'Add tag' }).click();
				const option = page.getByRole('option', { name: 'important' });
				await option.hover(); // also waits for the list to stop moving
				const o = (await option.boundingBox())!;
				const body = (await page.locator('.body').boundingBox())!;
				const point = { x: o.x + o.width / 2, y: o.y + o.height / 2 };
				expect(point.y).toBeGreaterThan(body.y); // the list really does cover the body
				const cdp = await page.context().newCDPSession(page);
				await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
				await page.waitForTimeout(200); // a finger stays down for a moment
				await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
				await expect(page.locator('.view .tag', { hasText: 'important' })).toBeVisible();
				await expect(page.getByRole('combobox', { name: 'Tag name' })).toBeHidden();
				await page.waitForTimeout(500); // the click comes after the release
				await expect(save(page)).toBeHidden();
				await tagsSaved(page);
			} finally {
				await purge(api, (raw) => linksTo(raw, noteId));
			}
		});
	});
});

test('a tag shows at once, and is taken back if the server refuses it', async ({ page }) => {
	await withNote(page, async (api) => {
		const other = 'f'.repeat(32);
		let release!: () => void;
		const held = new Promise<void>((r) => (release = r));
		await page.route('**/api/locks', async (route) => { await held; await route.continue(); });
		try {
			await page.getByRole('button', { name: 'Add tag' }).click();
			await page.getByRole('combobox', { name: 'Tag name' }).fill('Never Saved');
			await page.keyboard.press('Enter');
			await expect(page.locator('.view .tag', { hasText: 'Never Saved' })).toBeVisible(); // nothing has reached the server yet
			expect((await api.lock(2, other)).ok()).toBe(true);
			release();
			await expect(page.getByText(/Tag change not saved: Another Joplin app/)).toBeVisible();
			await expect(page.locator('.view .tag')).toHaveCount(0);
			await expect(sideTag(page, 'Never Saved')).toHaveCount(0);
			expect(await findItems(api, (raw) => isTag(raw, 'Never Saved') || linksTo(raw, noteId))).toHaveLength(0);
		} finally {
			await api.unlock(2, other);
		}
	});
});

test('renames a tag, keeping everything else about it', async ({ page }) => {
	await getSession(page);
	const api = await serverApi(page);
	const created = Date.now() - 60_000;
	await api.put(`${ownTagId}.md`, tagRaw('Old Name', created));
	try {
		await signedIn(page);
		await sideTag(page, 'Old Name').click();
		await page.getByRole('button', { name: 'Manage tags' }).click();
		const dialog = page.getByRole('dialog', { name: 'Manage tags' });
		await dialog.getByRole('button', { name: 'Rename tag Old Name' }).click();
		const name = dialog.getByLabel('New name for tag Old Name');
		await expect(name).toHaveValue('Old Name');

		// Another tag already has this name (ignoring case)
		await name.fill('IMPORTANT');
		await dialog.getByRole('button', { name: 'Save' }).click();
		await expect(dialog.getByRole('alert')).toContainText('already exists');
		expect(await api.raw(`${ownTagId}.md`)).toContain('Old Name');

		await name.fill('  New Name ');
		await name.press('Enter');
		await expect(name).toBeHidden();
		await dialog.getByRole('button', { name: 'Close' }).click();
		await expect(tagFilters(page)).toContainText('New Name');
		await expect(sideTag(page, 'New Name')).toBeVisible();
		await expect(sideTag(page, 'Old Name')).toHaveCount(0);

		const before = tagRaw('Old Name', created);
		const after = await api.raw(`${ownTagId}.md`);
		expect(after.startsWith('New Name\n\nid: ')).toBe(true);
		const strip = (raw: string) => propsOf(raw).filter((l) => !/^(updated_time|user_updated_time):/.test(l));
		expect(strip(after)).toEqual(strip(before));
		expect(Date.parse(prop(after, 'updated_time'))).toBeGreaterThan(created);
		expect(await api.locks()).toEqual([]);

		await page.reload();
		await expect(sideTag(page, 'New Name')).toBeVisible();
	} finally {
		await purge(api, usesOwnTag);
	}
});

test('deletes a tag and every link to it, but never the notes', async ({ page }) => {
	await withNote(page, async (api, created) => {
		await api.put(`${ownTagId}.md`, tagRaw('Doomed', created));
		await api.put(`${'c1'.repeat(16)}.md`, linkRaw('c1'.repeat(16), noteId, created));
		try {
			await page.reload(); // pick up the tag and link created above
			await page.getByRole('button', { name: 'Doomed', exact: true }).click();
			await expect(page.locator('.note')).toHaveCount(1);

			// A second link appears on the server after this page last synced (e.g. made on another device)
			await api.put(`${'c2'.repeat(16)}.md`, linkRaw('c2'.repeat(16), workFolder.replace(/1$/, '0b'), created));

			await page.getByRole('button', { name: 'Manage tags' }).click();
			const dialog = page.getByRole('dialog', { name: 'Manage tags' });
			await dialog.getByRole('button', { name: 'Delete tag Doomed' }).click();
			await expect(dialog).toContainText('Delete “Doomed” from 1 note? The notes stay.');
			await dialog.getByRole('button', { name: 'Cancel' }).click();
			expect(await api.raw(`${ownTagId}.md`)).toContain('Doomed'); // cancel changes nothing

			await dialog.getByRole('button', { name: 'Delete tag Doomed' }).click();
			await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
			await expect(dialog.getByRole('button', { name: 'Delete tag Doomed' })).toHaveCount(0);
			await dialog.getByRole('button', { name: 'Close' }).click();

			// Back on all notes, the tag is gone from the sidebar
			await expect(page.getByRole('heading', { level: 1, name: 'All notes' })).toBeVisible();
			await expect(page.getByRole('button', { name: 'Doomed', exact: true })).toHaveCount(0);

			// On the server: the tag and BOTH links are gone (including the one this page didn't know about); notes are not
			expect(await findItems(api, usesOwnTag)).toHaveLength(0);
			expect(await api.raw()).toContain('Editable');
			expect(await api.locks()).toEqual([]);

			await page.reload();
			await expect(page.getByRole('button', { name: 'Doomed', exact: true })).toHaveCount(0);
			await expect(page.locator('.note', { hasText: 'Editable' })).toBeVisible();
		} finally {
			await purge(api, usesOwnTag);
		}
	});
});

// ---------------------------------------------------------------------------------------------
// New notes
// ---------------------------------------------------------------------------------------------
const personalFolder = '0'.repeat(31) + '3';
const projectsFolder = '0'.repeat(31) + '2';
const isNoteTitled = (raw: string, title: string) => raw.startsWith(`${title}\n\n`) && raw.endsWith('type_: 1');
const newNote = (page: Page) => page.getByRole('button', { name: 'New note', exact: true });
const titleBox = (page: Page) => page.getByLabel('Title', { exact: true });
const bodyBox = (page: Page) => page.getByLabel('Note body (Markdown)');

test('creates a note in the notebook being viewed, and stores a well-formed note', async ({ page }) => {
	await getSession(page);
	const api = await serverApi(page);
	const title = 'E2E created note';
	const notesBefore = (await findItems(api, (raw) => raw.endsWith('type_: 1'))).length;
	try {
		await signedIn(page);
		await page.locator('.side').getByRole('button', { name: /^Work\b/ }).click();
		await newNote(page).click();

		await expect(page.getByLabel('Notebook', { exact: true })).toHaveValue(workFolder); // the one we were looking at
		await expect(titleBox(page)).toBeFocused();
		await expect(save(page)).toBeDisabled(); // an empty draft isn't a note
		expect(await findItems(api, (raw) => raw.endsWith('type_: 1'))).toHaveLength(notesBefore); // and nothing exists on the server yet

		await titleBox(page).fill(title);
		await page.getByRole('tab', { name: 'Code' }).click();
		await bodyBox(page).fill('# Hi there\n\nsome text');
		await save(page).click();

		// Shown in its notebook, in the reading view
		await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
		await expect(page.locator('.body h1')).toHaveText('Hi there');
		await expect(page.locator('.note', { hasText: title })).toBeVisible();
		const idInUrl = new URL(page.url()).searchParams.get('note')!;

		// What the server stored
		const stored = await findItems(api, (raw) => isNoteTitled(raw, title));
		expect(stored).toHaveLength(1);
		const raw = stored[0].raw;
		expect(raw.startsWith(`${title}\n\n# Hi there\n\nsome text\n\nid: `)).toBe(true);
		expect(prop(raw, 'id')).toBe(idInUrl);
		expect(prop(raw, 'id')).toMatch(/^[0-9a-f]{32}$/);
		expect(prop(raw, 'parent_id')).toBe(workFolder);
		expect(prop(raw, 'is_todo')).toBe('0');
		expect(prop(raw, 'markup_language')).toBe('1');
		expect(prop(raw, 'encryption_applied')).toBe('0');
		expect(prop(raw, 'deleted_time')).toBe('0');
		const t = Date.parse(prop(raw, 'created_time'));
		expect(Math.abs(Date.now() - t)).toBeLessThan(60_000);
		for (const k of ['updated_time', 'user_created_time', 'user_updated_time']) expect(prop(raw, k)).toBe(prop(raw, 'created_time'));
		expect(await api.locks()).toEqual([]);

		// It survives a reload (fresh download from the server) and now accepts tags
		await page.reload();
		await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Add tag' })).toBeVisible();
	} finally {
		await purge(api, (raw) => isNoteTitled(raw, title));
	}
});

test('the notebook can be chosen, and the choice is remembered for the next note', async ({ page }) => {
	await getSession(page);
	const api = await serverApi(page);
	const first = 'E2E note one';
	const second = 'E2E note two';
	try {
		await signedIn(page);
		await newNote(page).click(); // "All notes" view: no notebook is being viewed, so the first one is offered
		await expect(page.getByLabel('Notebook', { exact: true })).toHaveValue(personalFolder);

		await page.getByLabel('Notebook', { exact: true }).selectOption({ label: 'Work / Projects' });
		await titleBox(page).fill(first);
		await save(page).click();
		await expect(page.getByRole('heading', { level: 1, name: first })).toBeVisible();
		expect(prop((await findItems(api, (raw) => isNoteTitled(raw, first)))[0].raw, 'parent_id')).toBe(projectsFolder);
		await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible(); // the list followed the note to its notebook

		await page.getByRole('button', { name: /^All notes/ }).click();
		await newNote(page).click();
		await expect(page.getByLabel('Notebook', { exact: true })).toHaveValue(projectsFolder); // last used
		await titleBox(page).fill(second);
		await save(page).click();
		await expect(page.getByRole('heading', { level: 1, name: second })).toBeVisible();
		expect(prop((await findItems(api, (raw) => isNoteTitled(raw, second)))[0].raw, 'parent_id')).toBe(projectsFolder);
	} finally {
		await purge(api, (raw) => isNoteTitled(raw, first) || isNoteTitled(raw, second));
	}
});

test('a new note is only a draft until saved: cancelling leaves nothing behind, and discarding asks first', async ({ page }) => {
	await getSession(page);
	const api = await serverApi(page);
	const notes = async () => (await findItems(api, (raw) => raw.endsWith('type_: 1'))).length;
	const before = await notes();
	await signedIn(page);

	await newNote(page).click();
	await page.getByRole('button', { name: 'Cancel' }).click(); // untouched: no questions asked
	await expect(page.getByRole('dialog')).toBeHidden();
	await expect(titleBox(page)).toHaveCount(0);

	await newNote(page).click();
	await titleBox(page).fill('never saved');
	await page.getByRole('button', { name: 'Cancel' }).click();
	const dialog = page.getByRole('dialog', { name: 'Save your changes?' });
	await expect(dialog).toBeVisible();
	await dialog.getByRole('button', { name: 'Keep editing' }).click();
	await expect(titleBox(page)).toHaveValue('never saved');

	await page.locator('.note', { hasText: 'Welcome' }).click(); // leaving by opening another note asks too
	await expect(dialog).toBeVisible();
	await dialog.getByRole('button', { name: 'Discard changes' }).click();
	await expect(page.locator('.body h1')).toHaveText('Hello');

	expect(await notes()).toBe(before);
});

test('tags wait until the note exists; a double-clicked Save makes one note; /?new=1 opens a draft', async ({ page }) => {
	await getSession(page);
	const api = await serverApi(page);
	const title = 'E2E double click';
	try {
		await signedIn(page);
		await page.goto('/?new=1'); // straight to a draft, as from a bookmark
		await expect(titleBox(page)).toBeVisible();
		await expect(page.getByRole('button', { name: 'Add tag' })).toHaveCount(0);
		await expect(page.getByText('Save the note first')).toBeVisible();

		await titleBox(page).fill(title);
		await save(page).dblclick();
		await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Add tag' })).toBeVisible();
		expect(await findItems(api, (raw) => isNoteTitled(raw, title))).toHaveLength(1);
	} finally {
		await purge(api, (raw) => isNoteTitled(raw, title));
	}
});

test.describe('new note on a phone', () => {
	test.use({ viewport: { width: 360, height: 700 } });

	test('the draft fills the screen and can be saved', async ({ page }) => {
		await getSession(page);
		const api = await serverApi(page);
		const title = 'E2E phone note';
		try {
			await signedIn(page);
			await expect(newNote(page)).toBeInViewport({ ratio: 1 });
			await newNote(page).click();
			await expect(titleBox(page)).toBeInViewport();
			await titleBox(page).fill(title);
			await expect(save(page)).toBeInViewport({ ratio: 1 });
			await save(page).click();
			await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
			expect(await findItems(api, (raw) => isNoteTitled(raw, title))).toHaveLength(1);
		} finally {
			await purge(api, (raw) => isNoteTitled(raw, title));
		}
	});
});

// ---------------------------------------------------------------------------------------------
// Notebooks and the Trash
// ---------------------------------------------------------------------------------------------
const folderRaw = (id: string, title: string, parent: string, deleted = 0, ms = Date.now() - 60_000) =>
	`${title}\n\nid: ${id}\ncreated_time: ${stamp(ms)}\nupdated_time: ${stamp(ms)}\nuser_created_time: ${stamp(ms)}\nuser_updated_time: ${stamp(ms)}\nencryption_cipher_text: \nencryption_applied: 0\nparent_id: ${parent}\nis_shared: 0\nshare_id: \nmaster_key_id: \nicon: \nuser_data: \ndeleted_time: ${deleted}\ntype_: 2`;
const noteIn = (id: string, title: string, parent: string, deleted = 0, ms = Date.now() - 60_000) =>
	noteRaw(title, 'body of ' + title, ms).replace(`id: ${noteId}`, `id: ${id}`).replace(`parent_id: ${workFolder}`, `parent_id: ${parent}`).replace('deleted_time: 0', `deleted_time: ${deleted}`);
const idOf = (n: number) => n.toString(16).padStart(2, '0').repeat(16);
const isFolderTitled = (raw: string, title: string) => raw.startsWith(`${title}\n\n`) && raw.endsWith('type_: 2');
const toast = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text });
const stripTimes = (raw: string) => propsOf(raw).filter((l) => !/^(updated_time|deleted_time):/.test(l));

test('creates a notebook from the sidebar', async ({ page }) => {
	await getSession(page);
	const api = await serverApi(page);
	const title = 'E2E Notebook';
	try {
		await signedIn(page);
		await page.getByRole('button', { name: 'New notebook', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'New notebook' });
		await expect(dialog.getByRole('button', { name: 'Create notebook' })).toBeDisabled(); // needs a name
		await dialog.getByLabel('Name').fill(title);
		await dialog.getByRole('button', { name: 'Create notebook' }).click();

		// It opens, empty
		await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
		await expect(page.getByText('No notes here')).toBeVisible();
		await expect(page.getByRole('button', { name: new RegExp(`^${title}`) })).toBeVisible();

		const stored = await findItems(api, (raw) => isFolderTitled(raw, title));
		expect(stored).toHaveLength(1);
		const raw = stored[0].raw;
		expect(prop(raw, 'id')).toMatch(/^[0-9a-f]{32}$/);
		expect(prop(raw, 'parent_id')).toBe(''); // top level
		expect(prop(raw, 'deleted_time')).toBe('0');
		expect(prop(raw, 'encryption_applied')).toBe('0');
		for (const k of ['updated_time', 'user_created_time', 'user_updated_time']) expect(prop(raw, k)).toBe(prop(raw, 'created_time'));
		expect(await api.locks()).toEqual([]);

		await page.reload();
		await expect(page.getByRole('button', { name: new RegExp(`^${title}`) })).toBeVisible();
	} finally {
		await purge(api, (raw) => isFolderTitled(raw, title));
	}
});

test('sub-notebooks: from the "…" menu of a notebook, and by choosing "Inside"', async ({ page }) => {
	await getSession(page);
	const api = await serverApi(page);
	const titles = ['E2E Child', 'E2E Grandchild'];
	try {
		await signedIn(page);

		// From inside "Work": the parent is preselected
		await page.locator('.side').getByRole('button', { name: /^Work\b/ }).hover();
		await page.getByRole('button', { name: 'Actions for Work' }).click();
		await page.getByRole('menuitem', { name: 'New sub-notebook' }).click();
		const dialog = page.getByRole('dialog', { name: 'New notebook' });
		await expect(dialog.getByLabel('Inside')).toHaveValue(workFolder);
		await dialog.getByLabel('Name').fill(titles[0]);
		await dialog.getByLabel('Name').press('Enter');
		await expect(page.getByRole('heading', { level: 1, name: titles[0] })).toBeVisible();
		expect(prop((await findItems(api, (raw) => isFolderTitled(raw, titles[0])))[0].raw, 'parent_id')).toBe(workFolder);

		// From the sidebar "+", picking a parent
		await page.getByRole('button', { name: 'New notebook', exact: true }).click();
		await expect(dialog.getByLabel('Inside')).toHaveValue(''); // top level by default
		await dialog.getByLabel('Inside').selectOption({ label: 'Work / Projects' });
		await dialog.getByLabel('Name').fill(titles[1]);
		await dialog.getByRole('button', { name: 'Create notebook' }).click();
		await expect(page.getByRole('heading', { level: 1, name: titles[1] })).toBeVisible();
		expect(prop((await findItems(api, (raw) => isFolderTitled(raw, titles[1])))[0].raw, 'parent_id')).toBe(projectsFolder);

		// Nested in the sidebar tree
		await expect(page.getByRole('button', { name: /^E2E Child/ })).toBeVisible();
	} finally {
		await purge(api, (raw) => titles.some((t) => isFolderTitled(raw, t)));
	}
});

test('drag and drop moves a notebook to the top level and into another one', async ({ page }) => {
	await getSession(page);
	const api = await serverApi(page);
	const parentOf = async () => prop((await findItems(api, (raw) => isFolderTitled(raw, 'Projects')))[0].raw, 'parent_id');
	await signedIn(page);
	const work = page.locator(`.side [data-folder="${workFolder}"]`);
	const projects = page.locator(`.side [data-folder="${projectsFolder}"]`);
	const heading = page.locator('.side .h2row', { hasText: 'Notebooks' });

	// Into its own sub-notebook: refused, nothing happens
	await work.dragTo(projects);
	await expect(page.getByRole('dialog')).toHaveCount(0);

	const confirm = page.getByRole('dialog', { name: 'Move this notebook?' });

	await projects.dragTo(heading);
	await confirm.getByRole('button', { name: 'Cancel' }).click();
	await expect(confirm).toBeHidden();
	expect(await parentOf()).toBe(workFolder);

	await projects.dragTo(heading);
	await confirm.getByRole('button', { name: 'Move' }).click();
	await expect(toast(page, 'moved to the top level')).toBeVisible();
	expect(await parentOf()).toBe('');

	await projects.dragTo(work);
	await confirm.getByRole('button', { name: 'Move' }).click();
	await expect(toast(page, /moved into .*Work/)).toBeVisible();
	expect(await parentOf()).toBe(workFolder);
	expect(await api.locks()).toEqual([]);
});

test('notebook names follow Joplin\'s rules', async ({ page }) => {
	await getSession(page);
	const api = await serverApi(page);
	try {
		await signedIn(page);
		const open = async () => {
			await page.getByRole('button', { name: 'New notebook', exact: true }).click();
			return page.getByRole('dialog', { name: 'New notebook' });
		};
		let dialog = await open();
		await dialog.getByLabel('Name').fill('   ');
		await expect(dialog.getByRole('button', { name: 'Create notebook' })).toBeDisabled();

		await dialog.getByLabel('Name').fill('conflicts'); // reserved, in any case
		await dialog.getByLabel('Name').press('Enter');
		await expect(dialog.getByRole('alert')).toContainText('reserved title');

		await dialog.getByLabel('Name').fill('//slashes');
		await dialog.getByLabel('Name').press('Enter');
		await expect(dialog).toBeHidden();
		await expect(page.getByRole('heading', { level: 1, name: 'slashes' })).toBeVisible(); // leading slashes stripped
		expect(await findItems(api, (raw) => isFolderTitled(raw, 'slashes'))).toHaveLength(1);
		expect(await findItems(api, (raw) => /^(conflicts)\n/i.test(raw) && raw.endsWith('type_: 2'))).toHaveLength(0);
	} finally {
		await purge(api, (raw) => isFolderTitled(raw, 'slashes'));
	}
});

test('deleting a note moves it to the Trash, keeps everything else, and Undo brings it back', async ({ page }) => {
	await withNote(page, async (api, created) => {
		const before = await api.raw();
		await page.getByRole('button', { name: 'Delete note', exact: true }).click();

		await expect(toast(page, 'moved to the Trash')).toContainText('Editable');
		await expect(page.locator('.note', { hasText: 'Editable' })).toHaveCount(0);
		await expect(page.locator('.body')).toHaveCount(0);

		// Still on the server, flagged exactly as the Joplin apps flag it (deleted_time = plain milliseconds)
		const after = await api.raw();
		expect(prop(after, 'deleted_time')).toMatch(/^\d{13}$/);
		expect(Math.abs(Number(prop(after, 'deleted_time')) - Date.now())).toBeLessThan(60_000);
		expect(Date.parse(prop(after, 'updated_time'))).toBeGreaterThan(created);
		expect(stripTimes(after)).toEqual(stripTimes(before)); // title, body, parent, user times ... untouched
		expect(after.split('\n\n').slice(0, -1).join('\n\n')).toBe(before.split('\n\n').slice(0, -1).join('\n\n'));
		expect(await api.locks()).toEqual([]);

		// Undo
		await toast(page, 'moved to the Trash').getByRole('button', { name: 'Undo' }).click();
		await expect(page.locator('.note', { hasText: 'Editable' })).toBeVisible();
		await expect(page.getByRole('heading', { level: 1, name: 'Editable' })).toBeVisible(); // reopened
		expect(prop(await api.raw(), 'deleted_time')).toBe('0');

		// Delete for real this time: it stays gone after a reload, and its address says why
		await page.getByRole('button', { name: 'Delete note', exact: true }).click();
		await expect(toast(page, 'moved to the Trash')).toBeVisible();
		await page.goto(`/?note=${noteId}`);
		await expect(page.getByText('This note is in the Trash')).toBeVisible();
		await expect(page.locator('.note', { hasText: 'Editable' })).toHaveCount(0);
	});
});

test('a sync that was already running does not undo a deletion made while it was in flight', async ({ page }) => {
	await withNote(page, async (api, created) => {
		// The server has a newer version of the note, so the next sync will download it...
		await api.put(`${noteId}.md`, noteRaw('Editable', 'edited elsewhere', created + 1000));

		// ...but we hold that download (its content is read from the server now, and delivered later)
		let release!: () => void;
		const gate = new Promise<void>((r) => (release = r));
		let held = false;
		await page.route(`**/api/items/root:/${noteId}.md:/content`, async (route) => {
			if (held) return route.continue(); // only the sync's download is held, not the delete's own read
			held = true;
			const stale = await route.fetch();
			await gate;
			await route.fulfill({ response: stale });
		});
		await page.getByRole('button', { name: /^Sync now/ }).click();
		await expect.poll(() => held).toBe(true);

		// Meanwhile: delete the note. Its local copy is now newer than anything the sync is carrying
		await page.getByRole('button', { name: 'Delete note', exact: true }).click();
		await expect(page.locator('.note', { hasText: 'Editable' })).toHaveCount(0);

		release(); // the sync finishes, delivering the older copy of the note
		await expect(page.getByRole('button', { name: /^Sync now/ })).toBeEnabled(); // sync is over
		await expect(page.locator('.note', { hasText: 'Editable' })).toHaveCount(0); // and did not bring the note back
		expect(prop(await api.raw(), 'deleted_time')).toMatch(/^\d{13}$/);
	});
});

test('the Trash heading is tinted like a notebook one', async ({ page }) => {
	await signedIn(page);
	await page.goto('/?trash=1');
	await expect(page.locator('.list header')).toHaveClass(/notebook/);
	await page.goto('/');
	await expect(page.locator('.list header')).toHaveClass(/notebook/);
	await expect(page.getByText('Synced just now')).toBeVisible();
	await page.screenshot({ path: 'test-results/allheader.png' });
});

test('clicking a notebook under a note in the list opens that notebook', async ({ page }) => {
	await signedIn(page);
	const note = page.locator('.list a.note').filter({ hasText: 'With image' });
	await note.getByRole('link', { name: 'Projects' }).click();
	await expect(page.locator('.list h1')).toContainText('Projects');
	await expect(page).toHaveURL(/folder=/);
	await expect(page).not.toHaveURL(/note=/);
});

test('items already in a real Joplin Trash stay hidden (deleted_time is plain milliseconds)', async ({ page }) => {
	await getSession(page);
	const api = await serverApi(page);
	const trashedAt = 1_700_000_000_000;
	const ids = [idOf(0xa1), idOf(0xa2), idOf(0xa3)];
	await api.put(`${ids[0]}.md`, folderRaw(ids[0], 'E2E trashed notebook', '', trashedAt));
	await api.put(`${ids[1]}.md`, noteIn(ids[1], 'E2E note inside trashed notebook', ids[0], trashedAt));
	await api.put(`${ids[2]}.md`, noteIn(ids[2], 'E2E trashed note', workFolder, trashedAt));
	try {
		await signedIn(page);
		await expect(page.locator('.note')).toHaveCount(3); // only the seed notes
		await expect(page.getByRole('button', { name: /^E2E trashed notebook/ })).toHaveCount(0);
		await expect(page.getByText('E2E trashed note')).toHaveCount(0);
		await page.getByPlaceholder('Search notes…').fill('E2E');
		await page.getByPlaceholder('Search notes…').press('Enter');
		await expect(page.getByText('No matching notes')).toBeVisible();
	} finally {
		for (const id of ids) await api.del(`${id}.md`);
	}
});

test('an old local copy from before the Trash fix is rebuilt automatically', async ({ page }) => {
	const admin = JSON.parse(await getSession(page));
	await page.goto('/login'); // same origin as the app, but the app's database isn't open yet
	// Recreate what an earlier version of this app left behind: version 1 of the database, with a stale note
	await page.evaluate(async (name) => {
		await new Promise<void>((resolve, reject) => {
			const req = indexedDB.open(name, 10); // Dexie version 1 is IndexedDB version 10
			req.onupgradeneeded = () => {
				const items = req.result.createObjectStore('items', { keyPath: 'id' });
				for (const k of ['type_', 'parent_id', 'updated_time', 'note_id', 'tag_id']) items.createIndex(k, k);
				req.result.createObjectStore('meta', { keyPath: 'key' });
			};
			req.onsuccess = () => {
				const db = req.result;
				const tx = db.transaction('items', 'readwrite');
				tx.objectStore('items').put({ id: 'f'.repeat(32), type_: 1, title: 'STALE LOCAL ONLY', body: '', parent_id: '0'.repeat(31) + '1', updated_time: 1, user_updated_time: 1, deleted_time: 0 });
				tx.oncomplete = () => { db.close(); resolve(); };
				tx.onerror = () => reject(tx.error);
			};
			req.onerror = () => reject(req.error);
		});
	}, `joplin-webui-${server}|${admin.user_id}`);

	await signedIn(page);
	await expect(page.locator('.note')).toHaveCount(3); // downloaded afresh; the stale note is gone
	await expect(page.getByText('STALE LOCAL ONLY')).toHaveCount(0);
});

test('deleting is switched off when the server\'s sync format predates the Trash', async ({ page }) => {
	await getSession(page);
	const api = await serverApi(page);
	await api.put('info.json', JSON.stringify({ version: 2 }));
	try {
		await signedIn(page);
		await page.locator('.note', { hasText: 'Welcome' }).click();
		await expect(page.getByRole('button', { name: 'Delete note', exact: true })).toBeDisabled();
		await expect(page.getByRole('button', { name: 'Delete note', exact: true })).toHaveAttribute('title', /older than Joplin's Trash/);
		await editSource(page); // editing doesn't depend on the Trash
		await expect(page.getByLabel('Note body (Markdown)')).toBeVisible();
	} finally {
		await api.del('info.json');
	}
});

test('editing is switched off on an end-to-end encrypted server', async ({ page }) => {
	await getSession(page);
	const api = await serverApi(page);
	await api.put(`${noteId}.md`, noteRaw('Editable', 'original body', Date.now() - 60_000));
	await api.put('info.json', JSON.stringify({ version: 3, e2ee: { value: true, updatedTime: 1 }, activeMasterKeyId: { value: '', updatedTime: 0 }, masterKeys: [] }));
	// An encrypted note the way Joplin apps upload it: only the ids and times stay readable
	const secretId = 'e1'.repeat(16);
	await api.put(`${secretId}.md`, `id: ${secretId}\nparent_id: ${workFolder}\nupdated_time: ${new Date().toISOString()}\nencryption_cipher_text: JED01000022\nencryption_applied: 1\ntype_: 1`);
	try {
		await signedIn(page);
		await page.getByRole('dialog').getByRole('button', { name: 'Not now' }).click(); // the password prompt
		await expect(page.getByText("1 encrypted item(s) can't be read")).toBeVisible();
		await expect(page.locator('.note')).toHaveCount(5); // the seed notes, "Editable" and the encrypted one
		const secret = page.locator('.note', { hasText: 'Encrypted note' });
		await expect(secret.getByRole('img', { name: 'Not encrypted' })).toBeHidden(); // only readable notes are marked
		await expect(page.locator('.note', { hasText: 'Editable' }).getByRole('img', { name: 'Not encrypted' })).toBeVisible();
		await expect(page.getByRole('img', { name: '4 note(s) are not encrypted' })).toBeVisible(); // one lock for everything, in the header
		await page.locator('.note', { hasText: 'Editable' }).click();
		await edit(page).click();
		await expect(page.getByLabel('Note body (Markdown)')).toBeHidden(); // clicking does nothing: editing is off
		await expect(page.getByText('end-to-end encryption').first()).toBeVisible();
		await expect(page.getByRole('button', { name: 'New tag' })).toBeDisabled();
		await expect(newNote(page)).toBeDisabled();
		await expect(page.getByRole('button', { name: 'New notebook', exact: true })).toBeDisabled();
		await expect(page.getByRole('button', { name: 'Add tag' })).toBeDisabled();
		await page.getByRole('button', { name: 'Manage tags' }).click();
		const tags = page.getByRole('dialog', { name: 'Manage tags' });
		await expect(tags.getByRole('button', { name: 'Rename tag important' })).toBeDisabled();
		await expect(tags.getByRole('button', { name: 'Delete tag important' })).toBeDisabled();
		await tags.getByRole('button', { name: 'Close' }).click();
	} finally {
		await api.del('info.json');
		await api.del(`${secretId}.md`);
		await api.del(`${noteId}.md`);
	}
});

// ---------------------------------------------------------------------------------------------
// Settings. Changes go to a throwaway non-admin user (created through the admin API, deleted at
// the end), so the admin account the other tests rely on is never modified.
// ---------------------------------------------------------------------------------------------
const testerPassword = 'correct-horse-battery-staple-91';
let tester: Promise<{ id: string; email: string; session: string }> | undefined;
let adminSessionId = '';
let testerId = '';

const adminHeaders = (id: string) => ({ 'X-Joplin-Server': server, 'X-API-AUTH': id });

function getTester(page: Page) {
	tester ??= (async () => {
		const admin = JSON.parse(await getSession(page));
		adminSessionId = admin.id;
		const h = adminHeaders(admin.id);
		const email = `tester-${Date.now()}@example.com`;
		await page.request.post('/api/users', { headers: h, data: { email, full_name: 'Test Er' } });
		const list = (await (await page.request.get('/api/users', { headers: h })).json()).items as { id: string; email: string }[];
		const id = list.find((u) => u.email === email)!.id;
		testerId = id;
		await page.request.patch(`/api/users/${id}`, { headers: h, data: { password: testerPassword, must_set_password: 0 } });
		const s = await (await page.request.post('/api/sessions', { headers: { 'X-Joplin-Server': server }, data: { email, password: testerPassword } })).json();
		return { id, email, session: JSON.stringify({ id: s.id, user_id: s.user_id, email, server }) };
	})();
	return tester;
}

const adminList = async (page: Page) => {
	const admin = JSON.parse(await getSession(page));
	return (await (await page.request.get('/api/users', { headers: adminHeaders(admin.id) })).json()).items as Record<string, unknown>[];
};

async function openSettingsAs(page: Page, session: string, tab = '') {
	await page.addInitScript((v) => {
		try {
			if (!sessionStorage.getItem('joplin.session')) sessionStorage.setItem('joplin.session', v);
		} catch { /* ignore */ }
	}, session);
	await page.goto(`/settings${tab ? `?tab=${tab}` : ''}`);
}

test.afterAll(async ({ playwright }, testInfo) => {
	if (!testerId) return;
	const ctx = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL });
	await ctx.delete(`/api/users/${testerId}`, { headers: adminHeaders(adminSessionId) });
	await ctx.dispose();
});

test('settings: reachable from the sidebar, with Users and Server sections for an admin', async ({ page }) => {
	await signedIn(page);
	await page.getByRole('link', { name: 'Settings' }).click();
	await expect(page).toHaveURL(/\/settings/);
	await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
	const tabs = page.getByRole('navigation', { name: 'Settings sections' });
	for (const name of ['Account', 'Preferences', 'Users', 'Server']) await expect(tabs.getByRole('link', { name })).toBeVisible();
	await expect(page.getByLabel('Email', { exact: true })).toHaveValue('admin@localhost');
	await expect(page.getByText('Account type')).toBeVisible();
	await page.getByRole('link', { name: 'Notes' }).click();
	await expect(page.locator('.note').first()).toBeVisible();
});

test('account: a normal user edits their name and email; the server enforces unique emails', async ({ page }) => {
	const t = await getTester(page);
	await openSettingsAs(page, t.session);
	await expect(page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: 'Users' })).toHaveCount(0);

	const save = page.getByRole('button', { name: 'Save profile' });
	await expect(save).toBeDisabled(); // nothing changed yet
	await page.getByLabel('Full name').fill('Renamed Tester');
	await save.click();
	await expect(page.getByText('Profile saved.')).toBeVisible();
	const row = async () => (await adminList(page)).find((u) => u.id === t.id)!;
	expect((await row()).full_name).toBe('Renamed Tester');

	// Someone else's address is refused with the server's own message
	await page.getByLabel('Email', { exact: true }).fill('admin@localhost');
	await save.click();
	await expect(page.getByRole('alert')).toContainText('already a user with this email');

	// A fresh address works, and the sidebar shows it
	const newEmail = t.email.replace('tester-', 'tester2-');
	await page.getByLabel('Email', { exact: true }).fill(newEmail);
	await save.click();
	await expect(page.getByText('Profile saved.')).toBeVisible();
	expect((await row()).email).toBe(newEmail);
	await page.getByRole('link', { name: 'Notes' }).click();
	await expect(page.getByRole('button', { name: 'Sign out' })).toHaveAttribute('title', `Sign out (${newEmail})`);
});

test('account: password rules, mismatch, and a real change', async ({ page }) => {
	const t = await getTester(page);
	await openSettingsAs(page, t.session);
	const change = page.getByRole('button', { name: 'Change password' });
	const pw = page.getByLabel('New password', { exact: true });
	const pw2 = page.getByLabel('Repeat new password');
	await expect(change).toBeDisabled();

	await pw.fill('another-long-passphrase-52');
	await pw2.fill('something else entirely');
	await change.click();
	await expect(page.getByRole('alert')).toContainText("don't match");

	await pw.fill('a');
	await pw2.fill('a');
	await change.click();
	await expect(page.getByRole('alert')).toBeVisible(); // the server's strength check
	await expect(page.getByText('Password changed.')).toHaveCount(0);

	await pw.fill('another-long-passphrase-52');
	await pw2.fill('another-long-passphrase-52');
	await change.click();
	await expect(page.getByText('Password changed.')).toBeVisible();
	await expect(pw).toHaveValue('');

	// The new password signs in (the email may have changed in the previous test)
	const email = ((await adminList(page)).find((u) => u.id === t.id)!.email) as string;
	const r = await page.request.post('/api/sessions', { headers: { 'X-Joplin-Server': server }, data: { email, password: 'another-long-passphrase-52' } });
	expect(r.ok()).toBe(true);
});

test('a refused request is not mistaken for an expired session', async ({ page }) => {
	const t = await getTester(page);
	await openSettingsAs(page, t.session, 'users'); // not an admin: the server answers 403 to the user list
	await expect(page).toHaveURL(/\/settings/);
	await expect(page.getByLabel('Full name')).toBeVisible(); // fell back to Account, still signed in
	await expect(page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: 'Users' })).toHaveCount(0);
});

test('server section: connection facts, local reset, and links to the server-only pages', async ({ page }) => {
	const t = await getTester(page);
	await openSettingsAs(page, t.session, 'server');
	await expect(page.getByRole('link', { name: server })).toBeVisible();
	await expect(page.getByRole('link', { name: /Connected apps/ })).toHaveAttribute('href', `${server}/applications`);
	await expect(page.getByRole('link', { name: /Multi-factor/ })).toHaveAttribute('href', `${server}/login`);
	await expect(page.getByRole('link', { name: /Dashboard/ })).toHaveCount(0); // admin-only pages aren't offered

});

test('server section as admin: admin pages are linked; local data can be rebuilt', async ({ page }) => {
	await signedIn(page);
	await page.goto('/settings?tab=server');
	await expect(page.getByRole('link', { name: /Dashboard/ })).toHaveAttribute('href', `${server}/admin/dashboard`);
	await expect(page.getByRole('link', { name: /Scheduled tasks/ })).toHaveAttribute('href', `${server}/admin/tasks`);

	await page.getByRole('button', { name: 'Clear local copy and re-sync' }).click();
	const dialog = page.getByRole('dialog', { name: 'Clear the local copy?' });
	await expect(dialog).toBeVisible();
	await dialog.getByRole('button', { name: 'Clear and re-sync' }).click();
	await expect(page.getByText('Local copy rebuilt from the server.')).toBeVisible();
	await page.getByRole('link', { name: 'Notes' }).click();
	await expect(page.locator('.note')).toHaveCount(3);
});

test('preferences: the theme is chosen here and remembered', async ({ page }) => {
	await signedIn(page);
	await page.goto('/settings?tab=appearance');
	await page.getByRole('radio', { name: /Dark/ }).click();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
	await expect(page.getByRole('radio', { name: /Dark/ })).toBeChecked();
	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
	await page.getByRole('radio', { name: /System/ }).click();
	await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
});

test('users (admin): edit limits and permissions, and set them back to the server default', async ({ page }) => {
	const t = await getTester(page);
	await signedIn(page);
	await page.goto('/settings?tab=users');
	const row = () => adminList(page).then((l) => l.find((u) => u.id === t.id)!);
	const email = (await row()).email as string; // the shared tester's email may have been changed by an earlier test
	await page.getByLabel('Search users').fill(email);
	const edit = () => page.getByRole('button', { name: `Edit ${email}`, exact: true }).click();

	await edit();
	const dialog = page.getByRole('dialog', { name: `Edit ${email}` });
	await dialog.getByLabel('Can upload').selectOption('0');
	await dialog.getByLabel('Can share notebooks').selectOption('1');
	await dialog.getByLabel('Max item size (MB)').fill('5');
	await dialog.getByLabel('Max total size (MB)').fill('250.5');
	await dialog.getByRole('button', { name: 'Save changes' }).click();
	await expect(dialog).toBeHidden();

	let u = await row();
	expect(u.can_upload).toBe(0);
	expect(u.can_share_folder).toBe(1);
	expect(u.max_item_size).toBe(5 * 1024 * 1024);
	expect(u.max_total_item_size).toBe(Math.round(250.5 * 1024 * 1024));
	await expect(page.getByText('Uploads off')).toBeVisible();

	// Back to the defaults: empty size = null, "Default" = null
	await edit();
	await dialog.getByLabel('Can upload').selectOption('1');
	await dialog.getByLabel('Can share notebooks').selectOption('default');
	await dialog.getByLabel('Max item size (MB)').fill('');
	await dialog.getByLabel('Max total size (MB)').fill('');
	await dialog.getByRole('button', { name: 'Save changes' }).click();
	await expect(dialog).toBeHidden();
	u = await row();
	expect(u.can_upload).toBe(1);
	expect(u.can_share_folder).toBeNull();
	expect(u.max_item_size).toBeNull();
	expect(u.max_total_item_size).toBeNull();

	// Bad input is reported, nothing is saved
	await edit();
	await dialog.getByLabel('Max item size (MB)').fill('lots');
	await dialog.getByRole('button', { name: 'Save changes' }).click();
	await expect(dialog.getByRole('alert')).toContainText('positive number of MB');
	await dialog.getByRole('button', { name: 'Cancel' }).click();
});

test('users (admin): you cannot remove your own admin rights; new users can be created', async ({ page }) => {
	await signedIn(page);
	await page.goto('/settings?tab=users');

	await page.getByRole('button', { name: 'Edit admin@localhost' }).click();
	const self = page.getByRole('dialog', { name: 'Edit admin@localhost' });
	await expect(self.getByLabel('Administrator')).toBeDisabled();
	await expect(self.getByLabel('Administrator')).toBeChecked();
	await self.getByRole('button', { name: 'Cancel' }).click();

	const email = `created-${Date.now()}@example.com`;
	await page.getByRole('button', { name: 'New user' }).click();
	const dialog = page.getByRole('dialog', { name: 'New user' });
	await dialog.getByLabel('Full name').fill('Made Here');
	await dialog.getByLabel('Email').fill(email);
	await dialog.getByLabel('Password (optional)').fill('a-very-long-unusual-passphrase-7');
	await dialog.getByRole('button', { name: 'Create user' }).click();
	await expect(dialog).toBeHidden();
	await expect(page.getByText(email)).toBeVisible();

	const created = (await adminList(page)).find((u) => u.email === email)!;
	try {
		expect(created.full_name).toBe('Made Here');
		expect(created.must_set_password).toBe(0); // a password was given, so no email round trip is needed
		expect(created.is_admin).toBe(0);
	} finally {
		const admin = JSON.parse(await getSession(page));
		await page.request.delete(`/api/users/${created.id}`, { headers: adminHeaders(admin.id) });
	}
});

test('users (admin): other people\'s password hashes and secrets never reach the page or storage', async ({ page }) => {
	await signedIn(page);
	await page.goto('/settings?tab=users');
	await expect(page.getByText('admin@localhost').first()).toBeVisible();
	const secrets = (await adminList(page)).flatMap((u) => [u.password, u.totp_secret, u.sso_auth_code]).filter((v): v is string => typeof v === 'string' && v.length > 8);
	expect(secrets.length).toBeGreaterThan(0); // the server really does send them
	const where = await page.evaluate(() => document.documentElement.outerHTML + JSON.stringify({ ...sessionStorage }) + JSON.stringify({ ...localStorage }));
	for (const secret of secrets) expect(where).not.toContain(secret);
});

test.describe('settings on a phone', () => {
	test.use({ viewport: { width: 360, height: 700 } });

	test('every section is reachable without scrolling sideways', async ({ page }) => {
		await signedIn(page);
		await page.goto('/settings');
		const tabs = page.getByRole('navigation', { name: 'Settings sections' });
		for (const name of ['Account', 'Preferences', 'Users', 'Server']) await expect(tabs.getByRole('link', { name })).toBeInViewport({ ratio: 1 });
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
		await tabs.getByRole('link', { name: 'Server' }).click();
		await expect(page.getByRole('heading', { name: 'Connection' })).toBeVisible();
	});
});

test('the page has a tab icon, and the in-page logo matches it', async ({ page }) => {
	const failed: string[] = [];
	page.on('response', (r) => { if (/favicon|apple-touch-icon/.test(r.url()) && !r.ok()) failed.push(`${r.status()} ${r.url()}`); });

	await page.goto('/login');
	const href = (rel: string, type?: string) => page.locator(`link[rel="${rel}"]${type ? `[type="${type}"]` : ''}`).getAttribute('href');
	expect(await href('icon', 'image/svg+xml')).toBe('/favicon.svg');
	expect(await href('apple-touch-icon')).toBe('/apple-touch-icon.png');

	// The files are really served as images
	for (const [path, type] of [['/favicon.svg', 'image/svg+xml'], ['/favicon.ico', 'image/'], ['/apple-touch-icon.png', 'image/png']]) {
		const r = await page.request.get(path);
		expect(r.ok(), path).toBe(true);
		expect(r.headers()['content-type'], path).toContain(type);
	}

	// The login page shows the logo, and so does the sidebar after signing in
	await expect(page.locator('svg.logo')).toBeVisible();
	await signedIn(page);
	await expect(page.locator('header svg.logo')).toBeVisible();
	expect(failed).toEqual([]);
});

// ---------------------------------------------------------------------------------------------
// Opening a note by its address (?note=…)
// ---------------------------------------------------------------------------------------------
test('a note with two links to the same tag shows the tag once, and removing it removes both links', async ({ page }) => {
	await getSession(page);
	const api = await serverApi(page);
	const created = Date.now() - 60_000;
	await api.put(`${noteId}.md`, noteRaw('Editable', 'original body', created));
	// Two links between the same note and tag, as two Joplin apps can produce
	for (const l of ['d1', 'd2']) {
		const id = l.repeat(16);
		await api.put(`${id}.md`, `id: ${id}\nnote_id: ${noteId}\ntag_id: ${importantTagId}\ncreated_time: ${stamp(created)}\nupdated_time: ${stamp(created)}\nuser_created_time: ${stamp(created)}\nuser_updated_time: ${stamp(created)}\nencryption_cipher_text: \nencryption_applied: 0\nis_shared: 0\ntype_: 6`);
	}
	const errors: string[] = [];
	page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
	page.on('pageerror', (e) => errors.push(e.message));
	try {
		await signedIn(page);
		await page.goto(`/?note=${noteId}`); // straight to the note, as from a pasted link
		await expect(page.getByRole('heading', { level: 1, name: 'Editable' })).toBeVisible();
		await expect(page.locator('.view .tag')).toHaveCount(1);
		await expect(page.locator('.view .tag')).toContainText('important');
		expect(errors).toEqual([]); // used to be: "Keyed each block has duplicate key"

		await page.getByRole('button', { name: 'Remove tag important' }).click();
		await expect(page.locator('.view .tag')).toHaveCount(0);
		await tagsSaved(page);
		expect(await findItems(api, (raw) => linksTo(raw, noteId))).toHaveLength(0);
	} finally {
		await purge(api, (raw) => linksTo(raw, noteId));
		await api.del(`${noteId}.md`);
	}
});

test('a pasted ?note= link survives signing in, and a note being downloaded is not reported as missing', async ({ page }) => {
	const welcome = '0000000000000000000000000000000a';
	await page.goto(`/?note=${welcome}`); // no session in this browser tab
	await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(`/?note=${welcome}`).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));

	// Hold every note download until we've looked, so "not downloaded yet" is observable (no timing involved)
	let release!: () => void;
	const gate = new Promise<void>((r) => (release = r));
	await page.route('**/api/items/root:/*.md:/content', async (route) => { await gate; await route.continue(); });
	await useServer(page, server);
	await page.getByLabel('Email').fill('admin@localhost');
	await page.getByLabel('Password', { exact: true }).fill('admin');
	await page.getByRole('button', { name: 'Sign in' }).click();

	await expect(page).toHaveURL(new RegExp(`/\\?note=${welcome}$`)); // back on the note, not the list
	await expect(page.getByText('Loading note…')).toBeVisible();
	await expect(page.getByText('Note not found')).toHaveCount(0);

	release();
	await expect(page.getByRole('heading', { level: 1, name: 'Welcome' })).toBeVisible();
});

test('after the download, a note that really is missing says so; and sign-in never redirects off-site', async ({ page }) => {
	await signedIn(page);
	await page.goto(`/?note=${'9'.repeat(32)}`);
	await expect(page.getByText('Note not found')).toBeVisible();

	// "next" is only followed for paths on this site
	await page.evaluate(() => sessionStorage.clear());
	for (const next of ['//evil.example/x', 'https://evil.example/']) {
		await page.goto(`/login?next=${encodeURIComponent(next)}`);
		await expect(page.getByLabel('Server', { exact: true })).toBeVisible();
	}
});

test('a note that cannot be displayed fails in its own pane, and clearing the local copy repairs it', async ({ page }) => {
	const welcome = '0000000000000000000000000000000a';
	await signedIn(page);

	// Damage this browser's copy of one note (its body is no longer text), so that drawing it throws
	await page.evaluate(async (id) => {
		const dbs = await indexedDB.databases();
		const name = dbs.find((d) => d.name?.startsWith('joplin-webui-'))!.name!;
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const r = indexedDB.open(name);
			r.onsuccess = () => resolve(r.result);
			r.onerror = () => reject(r.error);
		});
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction('items', 'readwrite');
			const store = tx.objectStore('items');
			const get = store.get(id);
			get.onsuccess = () => store.put({ ...get.result, body: 12345 });
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
		});
		db.close();
	}, welcome);

	await page.goto(`/?note=${welcome}`);

	// Both panes that draw the damaged note report it, instead of the page going blank...
	await expect(page.getByRole('alert').filter({ hasText: "Couldn't show the note list" })).toBeVisible();
	await expect(page.getByRole('alert').filter({ hasText: "Couldn't show this note" })).toBeVisible();
	// ...saying what actually went wrong (not SvelteKit's generic "Internal Error")
	await expect(page.getByText('Input data should be a String')).toBeVisible();
	await expect(page.getByText('Internal Error')).toHaveCount(0);
	// ...and the rest of the app is still there and working
	await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Notebooks' }).or(page.getByText('Notebooks'))).toBeVisible();
	await expect(page.locator('.side').getByRole('button', { name: /^Work\b/ })).toBeVisible();

	// The suggested way out works
	await page.getByRole('link', { name: 'Clear local copy…' }).first().click();
	await expect(page).toHaveURL(/\/settings\?tab=server/);
	await page.getByRole('button', { name: 'Clear local copy and re-sync' }).click();
	await page.getByRole('dialog', { name: 'Clear the local copy?' }).getByRole('button', { name: 'Clear and re-sync' }).click();
	await expect(page.getByText('Local copy rebuilt from the server.')).toBeVisible();
	await page.goto(`/?note=${welcome}`);
	await expect(page.getByRole('heading', { level: 1, name: 'Welcome' })).toBeVisible();
	await expect(page.locator('.note')).toHaveCount(3);
});

test('restores a backup into a new notebook, leaving what is there alone', async ({ page }) => {
	await signedIn(page);
	const api = await serverApi(page);
	const names = async () => new Set((await findItems(api, () => true)).map((i) => i.name));
	const before = await names();
	const welcome = await api.raw(`${'0'.repeat(31)}a.md`);
	try {
		await page.goto('/settings?tab=server');
		const started = page.waitForEvent('download');
		await page.getByRole('button', { name: 'Download backup' }).click();
		await (await started).saveAs('test-results/restore.jex');

		await expect(page.getByRole('button', { name: 'Restore from file…' })).toBeEnabled();
		await page.getByLabel('Backup file').setInputFiles('test-results/restore.jex');
		await page.getByRole('button', { name: 'Restore', exact: true }).click();
		await expect(page.getByText(/^Restored into the notebook/)).toBeVisible({ timeout: 30_000 });

		const added = (await findItems(api, () => true)).filter((i) => !before.has(i.name));
		const root = added.find((i) => i.raw.startsWith('Restored '))!;
		const byId = new Map(added.map((i) => [i.name.slice(0, 32), i.raw]));
		const note = added.find((i) => i.raw.startsWith('With image\n\n'))!;
		// Its notebook, and the ones above that, are copies that end at the new one.
		let parent = prop(note.raw, 'parent_id');
		while (prop(byId.get(parent)!, 'parent_id')) parent = prop(byId.get(parent)!, 'parent_id');
		expect(parent).toBe(root.name.slice(0, 32));
		// The picture link points at the copied attachment, whose file was uploaded too.
		const image = /!\[pic\]\(:\/([0-9a-f]{32})\)/.exec(note.raw)![1];
		expect(byId.has(image)).toBe(true);
		expect((await api.raw(`.resource/${image}`)).slice(1, 4)).toBe('PNG');
		// The tag that was already there is linked, not copied.
		expect(added.some((i) => isTag(i.raw, 'important'))).toBe(false);
		expect(added.some((i) => prop(i.raw, 'tag_id') === importantTagId)).toBe(true);
		expect(await api.raw(`${'0'.repeat(31)}a.md`)).toBe(welcome);
		expect(await api.locks()).toHaveLength(0);
	} finally {
		for (const name of await names()) {
			if (before.has(name)) continue;
			await api.del(`.resource/${name.slice(0, 32)}`);
			await api.del(name);
		}
	}
});

test('records audio into a note and plays it back', async ({ page }) => {
	await signedIn(page);
	await page.getByRole('button', { name: 'New note', exact: true }).click();
	await page.getByRole('textbox', { name: 'Title' }).fill('Voice memo');
	await page.getByRole('button', { name: 'Record audio' }).click();
	await expect(page.getByText(/Recording 0:01/)).toBeVisible();
	await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	await expect(page.locator('.preview audio')).toHaveAttribute('src', /^blob:/);
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.locator('.body audio')).toHaveAttribute('src', /^blob:/);
	await expect(page.locator('.body a')).toContainText('Recording');
});

test('a new note can be started while the first sync is still downloading', async ({ page }) => {
	let release!: () => void;
	const held = new Promise<void>((r) => (release = r));
	await page.route(/\.md(:|%3A)\/content/, async (route) => {
		await held;
		await route.continue();
	});
	await loginUi(page);
	await newNote(page).click();
	await titleBox(page).fill('typed while syncing');
	await expect(page.getByLabel('Notebook', { exact: true }).locator('option:checked')).toHaveText('Loading notebooks…');
	await expect(save(page)).toBeDisabled(); // nowhere to put it yet

	release();
	await expect(save(page)).toBeEnabled();
	await expect(page.getByLabel('Notebook', { exact: true })).not.toHaveValue('');
	await expect(titleBox(page)).toHaveValue('typed while syncing');
});
