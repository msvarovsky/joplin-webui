// Attachments: Joplin notes reference them as ":/<resourceId>"; the bytes live at .resource/<id>.
import { readBlob } from './joplin/vault.ts';
import type { JoplinDb } from './joplin/db.ts';
import type { JoplinItem } from './joplin/types.ts';

/** Fetches an attachment as a blob URL. `track` receives it so the caller can revoke it later. */
export async function resourceUrl(db: JoplinDb, id: string, track: (url: string) => void): Promise<{ url: string; meta?: JoplinItem } | null> {
	const meta = await db.items.get(id);
	const blob = await readBlob(`.resource/${id}`);
	if (!blob) return null;
	// The server serves blobs as octet-stream; the real type is in the resource metadata.
	const typed = meta?.mime ? new Blob([blob], { type: String(meta.mime) }) : blob;
	const url = URL.createObjectURL(typed);
	track(url);
	return { url, meta };
}

/** Resolves every `<img data-resource-id>` inside `el` to a blob URL, and puts a player after each link to an audio attachment. */
export async function resolveMedia(el: HTMLElement, db: JoplinDb, track: (url: string) => void, cancelled: () => boolean) {
	for (const img of el.querySelectorAll<HTMLImageElement>('img[data-resource-id]')) {
		const r = await resourceUrl(db, img.dataset.resourceId!, track);
		if (cancelled()) return;
		if (r) img.src = r.url;
		else img.alt = `[missing attachment] ${img.alt}`;
	}
	for (const a of el.querySelectorAll<HTMLAnchorElement>('a[data-joplin-id]')) {
		if (a.nextElementSibling?.matches('audio')) continue;
		const meta = await db.items.get(a.dataset.joplinId!);
		if (!String(meta?.mime ?? '').startsWith('audio/')) continue;
		const r = await resourceUrl(db, meta!.id, track);
		if (cancelled()) return;
		if (!r || a.nextElementSibling?.matches('audio')) continue;
		const player = document.createElement('audio');
		player.controls = true;
		player.src = r.url;
		player.contentEditable = 'false';
		a.after(player);
	}
}
