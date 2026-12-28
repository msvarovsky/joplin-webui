// Small per-browser preferences, kept in localStorage.
import { defaultFuzzyOptions, sanitizeFuzzyOptions, type FuzzyOptions } from './joplin/fuzzy';

const thumbnailsKey = 'joplin.youtubeThumbnails';
const fuzzyKey = 'joplin.fuzzySearch';
const fuzzyOptionsKey = 'joplin.fuzzyOptions';
const subnotebooksKey = 'joplin.listSubnotebooks';
const notebookColorsKey = 'joplin.colorNotebooks';

class Preferences {
	/** Add a YouTube link's thumbnail to the note when it is saved. On unless switched off. */
	youtubeThumbnails = $state(true);

	/** Forgiving search: ignores accents, ranks by relevance, and (for fields set to Fuzzy) allows near misses. On unless switched off. */
	fuzzySearch = $state(true);

	/** How forgiving fuzzy search is; only used while it is on. */
	fuzzyOptions = $state<FuzzyOptions>({ ...defaultFuzzyOptions });

	/** List a notebook's sub-notebooks above its notes. Off unless switched on. */
	listSubnotebooks = $state(false);

	/** Give each notebook's icon in the sidebar a colour from its name, as tags have. Off unless switched on. */
	colorNotebooks = $state(false);

	constructor() {
		try {
			if (localStorage.getItem(thumbnailsKey) === 'off') this.youtubeThumbnails = false;
			if (localStorage.getItem(fuzzyKey) === 'off') this.fuzzySearch = false;
			if (localStorage.getItem(subnotebooksKey) === 'on') this.listSubnotebooks = true;
			if (localStorage.getItem(notebookColorsKey) === 'on') this.colorNotebooks = true;
			const saved = localStorage.getItem(fuzzyOptionsKey);
			if (saved) this.fuzzyOptions = sanitizeFuzzyOptions(JSON.parse(saved));
		} catch {
			/* storage unavailable (or server-side rendering): keep the default */
		}
	}

	setYoutubeThumbnails(on: boolean) {
		this.youtubeThumbnails = on;
		try {
			if (on) localStorage.removeItem(thumbnailsKey);
			else localStorage.setItem(thumbnailsKey, 'off');
		} catch {
			/* storage unavailable: applies until the page is reloaded */
		}
	}

	setListSubnotebooks(on: boolean) {
		this.listSubnotebooks = on;
		try {
			if (on) localStorage.setItem(subnotebooksKey, 'on');
			else localStorage.removeItem(subnotebooksKey);
		} catch {
			/* storage unavailable: applies until the page is reloaded */
		}
	}

	setColorNotebooks(on: boolean) {
		this.colorNotebooks = on;
		try {
			if (on) localStorage.setItem(notebookColorsKey, 'on');
			else localStorage.removeItem(notebookColorsKey);
		} catch {
			/* storage unavailable: applies until the page is reloaded */
		}
	}

	setFuzzySearch(on: boolean) {
		this.fuzzySearch = on;
		try {
			if (on) localStorage.removeItem(fuzzyKey);
			else localStorage.setItem(fuzzyKey, 'off');
		} catch {
			/* storage unavailable: applies until the page is reloaded */
		}
	}

	/** Change some of the fuzzy search options; values outside the allowed range are clamped. */
	setFuzzyOptions(change: Partial<FuzzyOptions>) {
		this.fuzzyOptions = sanitizeFuzzyOptions({ ...this.fuzzyOptions, ...change });
		try {
			if (JSON.stringify(this.fuzzyOptions) === JSON.stringify(defaultFuzzyOptions)) localStorage.removeItem(fuzzyOptionsKey);
			else localStorage.setItem(fuzzyOptionsKey, JSON.stringify(this.fuzzyOptions));
		} catch {
			/* storage unavailable: applies until the page is reloaded */
		}
	}
}

export const prefs = new Preferences();
