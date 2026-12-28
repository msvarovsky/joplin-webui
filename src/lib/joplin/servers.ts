// Which Joplin Server to talk to: normalisation and the remembered list.

/** "192.168.1.14:3020/" -> "http://192.168.1.14:3020". Returns null if it isn't an http(s) address. */
export function normalizeServer(raw: string): string | null {
	const t = raw.trim();
	if (!t) return null;
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t) && !/^https?:\/\//i.test(t)) return null; // some other scheme
	try {
		const u = new URL(/^https?:\/\//i.test(t) ? t : `http://${t}`);
		if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
		return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
	} catch {
		return null;
	}
}

const key = 'joplin.servers';

export function loadServers(): string[] {
	try {
		const list = JSON.parse(localStorage.getItem(key) ?? '[]');
		return Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string') : [];
	} catch {
		return [];
	}
}

/** Remembers a server, most recently used first. */
export function rememberServer(server: string) {
	try {
		localStorage.setItem(key, JSON.stringify([server, ...loadServers().filter((s) => s !== server)].slice(0, 10)));
	} catch {
		/* storage unavailable */
	}
}

const namesKey = 'joplin.serverNames';

/** The names the user has given to servers, by address. One address can have several. */
export function loadServerNames(): Record<string, string[]> {
	try {
		const stored = JSON.parse(localStorage.getItem(namesKey) ?? '{}');
		if (!stored || typeof stored !== 'object') return {};
		// A single name used to be stored as a plain string.
		return Object.fromEntries(Object.entries(stored).map(([url, v]) => [url, (Array.isArray(v) ? v : [v]).filter((n): n is string => typeof n === 'string')]));
	} catch {
		return {};
	}
}

function saveServerNames(names: Record<string, string[]>) {
	try {
		localStorage.setItem(namesKey, JSON.stringify(names));
	} catch {
		/* storage unavailable */
	}
}

/** Adds a name for a server, keeping the ones it already has. */
export function addServerName(server: string, name: string) {
	const names = loadServerNames();
	const own = names[server] ?? [];
	if (name.trim() && !own.includes(name.trim())) saveServerNames({ ...names, [server]: [...own, name.trim()] });
}

/** Changes one name of a server where it stands among the others; a blank new name removes it. */
export function renameServer(server: string, from: string, to: string) {
	const names = loadServerNames();
	const own = names[server] ?? [];
	const next = own.includes(from) ? own.map((n) => (n === from ? to.trim() : n)) : [...own, to.trim()];
	saveServerNames({ ...names, [server]: [...new Set(next.filter(Boolean))] });
}

/** Removes one name of a server; with its last name (or none) the server is forgotten, unless it must stay listed. */
export function forgetServer(server: string, name = '', keep = false) {
	const { [server]: own = [], ...names } = loadServerNames();
	const left = own.filter((n) => n !== name);
	saveServerNames(left.length ? { ...names, [server]: left } : names);
	if (left.length || keep) return;
	try {
		localStorage.setItem(key, JSON.stringify(loadServers().filter((s) => s !== server)));
	} catch {
		/* storage unavailable */
	}
}

const orderKey = 'joplin.serverOrder';

/** The order the server buttons stand in (one "address\nname" each): as added, whichever was used last. */
export function loadServerOrder(): string[] {
	try {
		const list = JSON.parse(localStorage.getItem(orderKey) ?? '[]');
		return Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string') : [];
	} catch {
		return [];
	}
}

export function saveServerOrder(order: string[]) {
	try {
		localStorage.setItem(orderKey, JSON.stringify(order));
	} catch {
		/* storage unavailable */
	}
}
