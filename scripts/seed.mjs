// Seeds a dev Joplin Server with a few notebooks/notes/tags/an image, in the
// same wire format real Joplin clients use. Usage: node scripts/seed.mjs [baseUrl]
const base = process.argv[2] ?? 'http://localhost:22300';
const hex = (n) => n.toString(16).padStart(32, '0');
const now = new Date().toISOString();

const res = await fetch(`${base}/api/sessions`, {
	method: 'POST',
	headers: { 'Content-Type': 'application/json' },
	body: JSON.stringify({ email: 'admin@localhost', password: 'admin' }),
});
const { id: session } = await res.json();

async function put(name, body, type = 'text/plain') {
	const r = await fetch(`${base}/api/items/root:/${name}:/content`, {
		method: 'PUT',
		headers: { 'X-API-AUTH': session, 'Content-Type': 'application/octet-stream' },
		body,
	});
	if (!r.ok) throw new Error(`${name}: ${r.status} ${await r.text()}`);
}

const common = (id, extra) => [`id: ${id}`, ...extra, `created_time: ${now}`, `updated_time: ${now}`, `user_created_time: ${now}`, `user_updated_time: ${now}`, 'encryption_cipher_text: ', 'encryption_applied: 0', 'is_shared: 0', 'share_id: ', 'master_key_id: '];

const folder = (id, title, parent = '') => `${title}\n\n${common(id, [`parent_id: ${parent}`]).join('\n')}\ntype_: 2`;
const note = (id, title, body, parent, todo = 0) =>
	`${title}\n\n${body}\n\n${common(id, [`parent_id: ${parent}`, `is_todo: ${todo}`, 'todo_due: 0', 'todo_completed: 0']).join('\n')}\ntype_: 1`;
const tag = (id, title) => `${title}\n\n${common(id, ['parent_id: ']).join('\n')}\ntype_: 5`;
const noteTag = (id, noteId, tagId) => `${common(id, [`note_id: ${noteId}`, `tag_id: ${tagId}`]).join('\n')}\ntype_: 6`;
const resource = (id, title, mime, ext, size) =>
	`${title}\n\n${common(id, [`mime: ${mime}`, `filename: `, `file_extension: ${ext}`, `size: ${size}`]).join('\n')}\ntype_: 4`;

const F = { work: hex(1), proj: hex(2), personal: hex(3) };
const N = [hex(10), hex(11), hex(12)];
const T = hex(20), NT = hex(21), R = hex(30);

// 1x1 red PNG
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');

await put(`${F.work}.md`, folder(F.work, 'Work'));
await put(`${F.proj}.md`, folder(F.proj, 'Projects', F.work));
await put(`${F.personal}.md`, folder(F.personal, 'Personal'));
await put(`${N[0]}.md`, note(N[0], 'Welcome', '# Hello\n\nThis is **Joplin** on the web.\n\n- one\n- two\n\n```js\nconsole.log(1)\n```', F.work));
await put(`${N[1]}.md`, note(N[1], 'With image', `An image:\n\n![pic](:/${R})\n\nSearchable keyword: zebra`, F.proj));
await put(`${N[2]}.md`, note(N[2], 'Buy milk', '- [ ] milk\n- [x] eggs', F.personal, 1));
await put(`${T}.md`, tag(T, 'important'));
await put(`${NT}.md`, noteTag(NT, N[0], T));
await put(`${R}.md`, resource(R, 'pic.png', 'image/png', 'png', png.length));
await put(`.resource/${R}`, png);
console.log('seeded');
