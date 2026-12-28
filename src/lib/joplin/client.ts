// Thin wrapper over Joplin Server's REST API (see packages/server/src/routes/api).
// Requests are same-origin (/api is proxied to the server), authenticated with
// the session id in the X-API-AUTH header.

export interface Session {
	id: string;
	user_id: string;
	email: string;
	/** Joplin Server address the session belongs to, e.g. "http://192.168.1.14:3020". */
	server: string;
}

export class ApiError extends Error {
	constructor(message: string, public status: number, public code?: string) {
		super(message);
	}
}

const storageKey = 'joplin.session';

export function loadSession(): Session | null {
	try {
		const s = sessionStorage.getItem(storageKey);
		const session = s ? (JSON.parse(s) as Partial<Session>) : null;
		// Sessions stored before servers were selectable have no address: force a new login.
		return session?.id && session.server ? (session as Session) : null;
	} catch {
		return null;
	}
}

export function saveSession(s: Session | null) {
	try {
		if (s) sessionStorage.setItem(storageKey, JSON.stringify(s));
		else sessionStorage.removeItem(storageKey);
	} catch {
		/* storage unavailable: session lives for this page only */
	}
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: () => void) {
	onUnauthorized = fn;
}

async function request(method: string, path: string, opts: { query?: Record<string, string | number>; json?: unknown; body?: string | Blob; server?: string } = {}): Promise<Response> {
	const current = loadSession();
	const session = opts.server ? undefined : current?.id;
	const server = opts.server ?? current?.server;
	// The UI's own host forwards /api/* to this server (see vite/joplinProxy.ts).
	const headers: Record<string, string> = { 'X-API-MIN-VERSION': '2.6.0' };
	if (server) headers['X-Joplin-Server'] = server;
	if (session) headers['X-API-AUTH'] = session;
	let body: string | Blob | undefined;
	if (opts.json !== undefined) {
		body = JSON.stringify(opts.json);
		headers['Content-Type'] = 'application/json';
	} else if (opts.body !== undefined) {
		// Item content is uploaded raw, the way the Joplin apps do it.
		body = opts.body;
		headers['Content-Type'] = 'application/octet-stream';
	}
	let url = `/${path}`;
	if (opts.query) url += `?${new URLSearchParams(Object.entries(opts.query).map(([k, v]) => [k, String(v)]))}`;

	const res = await fetch(url, { method, headers, body });
	if (!res.ok) {
		let message = `${res.status} ${res.statusText}`;
		let code: string | undefined;
		try {
			const j = await res.clone().json();
			if (j.error) message = j.error;
			code = j.code;
		} catch {
			/* not JSON */
		}
		// The server answers an expired session with 403 "Your session has expired" (or 401), but ordinary
		// permission refusals are 403 too ("non-admin cannot list users", read-only shares...) and must not sign anyone out.
		if (session && path !== 'api/sessions' && (res.status === 401 || /session has expired|invalid or missing session/i.test(message))) onUnauthorized?.();
		throw new ApiError(message, res.status, code);
	}
	return res;
}

const itemPath = (name: string) => `api/items/root:/${name}:`;

export async function login(server: string, email: string, password: string): Promise<Session> {
	const res = await request('POST', 'api/sessions', { server, json: { email, password } });
	const { id, user_id } = await res.json();
	return { id, user_id, email, server };
}

/** Checks that `server` is reachable and is a Joplin Server. Throws with a readable message otherwise. */
export async function ping(server: string): Promise<void> {
	const res = await request('GET', 'api/ping', { server });
	const j = await res.json().catch(() => null);
	if (j?.status !== 'ok') throw new ApiError(`${server} does not look like a Joplin Server`, res.status);
}

/** Defaults configured on the host that serves this UI. */
export async function hostConfig(): Promise<{ defaultServer: string; allowedServers: string[] }> {
	try {
		const r = await fetch('/__config');
		if (r.ok) return await r.json();
	} catch {
		/* not available */
	}
	return { defaultServer: '', allowedServers: [] };
}

export interface DeltaChange {
	item_name: string;
	type: number; // 1 create, 2 update, 3 delete
	jop_updated_time?: number;
}
export interface DeltaPage {
	items: DeltaChange[];
	cursor: string | null;
	has_more: boolean;
}

export async function delta(cursor?: string | null): Promise<DeltaPage> {
	const res = await request('GET', `${itemPath('')}/delta`, { query: cursor ? { cursor } : {} });
	return res.json();
}

/** Returns null on 404. */
export async function getText(name: string): Promise<string | null> {
	try {
		return await (await request('GET', `${itemPath(name)}/content`)).text();
	} catch (e) {
		if (e instanceof ApiError && e.status === 404) return null;
		throw e;
	}
}

export async function getBlob(name: string): Promise<Blob | null> {
	try {
		return await (await request('GET', `${itemPath(name)}/content`)).blob();
	} catch (e) {
		if (e instanceof ApiError && e.status === 404) return null;
		throw e;
	}
}

export async function putText(name: string, text: string): Promise<void> {
	await request('PUT', `${itemPath(name)}/content`, { body: text });
}

/** Uploads raw bytes (an attachment's content, stored at .resource/<id>). */
export async function putBlob(name: string, blob: Blob): Promise<void> {
	await request('PUT', `${itemPath(name)}/content`, { body: blob });
}

// Joplin apps announce themselves to each other with advisory locks (LockHandler in the Joplin
// source). There's no "web" client type, so we identify as a command-line client.
const lockTypeSync = 1;
const lockClientTypeCli = 3;

/** Throws (409, code "hasExclusiveLock") while another app holds an exclusive lock, e.g. during a server upgrade. */
export async function acquireSyncLock(clientId: string): Promise<void> {
	await request('POST', 'api/locks', { json: { type: lockTypeSync, clientType: lockClientTypeCli, clientId } });
}

export async function releaseSyncLock(clientId: string): Promise<void> {
	await request('DELETE', `api/locks/${lockTypeSync}_${lockClientTypeCli}_${clientId}`);
}

/** Deletes an item. A 404 (already gone) counts as success. */
export async function deleteItem(name: string): Promise<void> {
	try {
		await request('DELETE', itemPath(name));
	} catch (e) {
		if (!(e instanceof ApiError && e.status === 404)) throw e;
	}
}

/** A JSON call for endpoints that don't have a dedicated helper. Empty responses give undefined. */
export async function apiJson<T = unknown>(method: string, path: string, json?: unknown): Promise<T> {
	const res = await request(method, path, json === undefined ? {} : { json });
	const text = await res.text();
	return (text ? JSON.parse(text) : undefined) as T;
}
