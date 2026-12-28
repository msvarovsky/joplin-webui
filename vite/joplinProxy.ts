// Dev/preview middleware that forwards /api/* to the Joplin Server the user
// picked on the login page (sent as the X-Joplin-Server header). This keeps the
// browser same-origin, so the target server's CORS settings don't matter.
//
// DEFAULT_JOPLIN_SERVER      default server shown on the login page / used when no header is sent
// JOPLIN_ALLOWED_SERVERS comma-separated origins; if set, only these can be proxied to
// JOPLIN_UPSTREAM_HOST   Host header sent to the server (e.g. "192.168.1.14:3020"). Joplin Server rejects
//                        requests whose Host isn't its APP_BASE_URL ("Invalid origin"), so set this to
//                        that host when reaching it by another name, e.g. a Tailscale MagicDNS name.
//
// Security: without JOPLIN_ALLOWED_SERVERS this lets anyone who can reach the UI
// make the UI's host fetch arbitrary http(s) URLs. Fine on a trusted LAN; set the
// allowlist for anything else.
import { request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { Plugin } from 'vite';

const skipRequestHeaders = new Set(['host', 'connection', 'content-length', 'x-joplin-server', 'origin', 'referer', 'cookie', 'accept-encoding']);
const skipResponseHeaders = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'access-control-allow-origin']);

function json(res: ServerResponse, status: number, body: unknown) {
	res.statusCode = status;
	res.setHeader('Content-Type', 'application/json');
	res.end(JSON.stringify(body));
}

export function normalizeServer(raw: string): URL | null {
	try {
		const u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `http://${raw.trim()}`);
		return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
	} catch {
		return null;
	}
}

interface Upstream {
	status: number;
	headers: [string, string | string[]][];
	body: Buffer;
}

// fetch() (undici) silently ignores a custom Host header, so the JOPLIN_UPSTREAM_HOST override goes through node:http.
function forwardWithHost(url: URL, method: string, headers: Record<string, string>, body: Uint8Array | undefined): Promise<Upstream> {
	return new Promise((resolve, reject) => {
		const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
		const r = send(url, { method, headers, timeout: 60_000 }, (u) => {
			const chunks: Buffer[] = [];
			u.on('data', (c: Buffer) => chunks.push(c));
			u.on('error', reject);
			u.on('end', () => resolve({ status: u.statusCode ?? 502, headers: Object.entries(u.headers) as Upstream['headers'], body: Buffer.concat(chunks) }));
		});
		r.on('timeout', () => r.destroy(new Error('Timed out')));
		r.on('error', reject);
		r.end(body);
	});
}

async function readBody(req: IncomingMessage): Promise<Uint8Array<ArrayBuffer> | undefined> {
	if (req.method === 'GET' || req.method === 'HEAD') return undefined;
	const chunks: Buffer[] = [];
	for await (const c of req) chunks.push(c as Buffer);
	return new Uint8Array(Buffer.concat(chunks));
}

export function joplinProxy(): Plugin {
	const defaultServer = process.env.DEFAULT_JOPLIN_SERVER ?? '';
	const upstreamHost = process.env.JOPLIN_UPSTREAM_HOST?.trim();
	const allowed = (process.env.JOPLIN_ALLOWED_SERVERS ?? '').split(',').map((s) => normalizeServer(s)?.origin).filter(Boolean);

	const handler = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
		const url = req.url ?? '';

		if (url === '/__config') return json(res, 200, { defaultServer, allowedServers: allowed });
		const thumb = /^\/__youtube-thumb\/([\w-]{11})$/.exec(url);
		if (thumb) {
			try {
				const r = await fetch(`https://i.ytimg.com/vi/${thumb[1]}/mqdefault.jpg`, { signal: AbortSignal.timeout(15_000) });
				if (!r.ok) return json(res, r.status === 404 ? 404 : 502, { error: 'No thumbnail' });
				res.setHeader('Content-Type', 'image/jpeg');
				return res.end(Buffer.from(await r.arrayBuffer()));
			} catch (e) {
				return json(res, 502, { error: (e as Error).message });
			}
		}
		if (!url.startsWith('/api/')) return next();

		// Loop guard: the UI's own address was entered as the server, so our forwarded request came back to us.
		if (req.headers['x-joplin-proxied']) return json(res, 508, { error: 'That address is this web UI itself, not a Joplin Server' });

		const header = req.headers['x-joplin-server'];
		const target = normalizeServer((Array.isArray(header) ? header[0] : header) || defaultServer);
		if (!target) return json(res, 400, { error: 'No valid Joplin Server address was given' });
		if (allowed.length && !allowed.includes(target.origin)) return json(res, 403, { error: `Server ${target.origin} is not in the allowed list` });

		const headers: Record<string, string> = {};
		for (const [k, v] of Object.entries(req.headers)) {
			if (!skipRequestHeaders.has(k) && v !== undefined) headers[k] = Array.isArray(v) ? v.join(', ') : v;
		}

		headers['x-joplin-proxied'] = '1';
		if (upstreamHost) headers.host = upstreamHost;

		try {
			const dest = new URL(url, target.origin + target.pathname.replace(/\/$/, '') + '/');
			const body = await readBody(req);
			let upstream: Upstream;
			if (upstreamHost) {
				upstream = await forwardWithHost(dest, req.method ?? 'GET', headers, body);
			} else {
				const r = await fetch(dest, { method: req.method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(60_000) });
				upstream = { status: r.status, headers: [...r.headers], body: Buffer.from(await r.arrayBuffer()) };
			}
			res.statusCode = upstream.status;
			for (const [k, v] of upstream.headers) {
				if (!skipResponseHeaders.has(k)) res.setHeader(k, v);
			}
			res.end(upstream.body);
		} catch (e) {
			const cause = (e as Error & { cause?: Error }).cause?.message ?? (e as Error).message;
			json(res, 502, { error: `Cannot reach ${target.origin}: ${cause}` });
		}
	};

	return {
		name: 'joplin-proxy',
		configureServer: (s) => void s.middlewares.use(handler),
		configurePreviewServer: (s) => void s.middlewares.use(handler),
	};
}
