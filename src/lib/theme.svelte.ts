export type Theme = 'system' | 'light' | 'dark';
const key = 'joplin.theme';
const order: Theme[] = ['system', 'light', 'dark'];

class ThemeState {
	value = $state<Theme>('system');

	init() {
		try {
			const t = localStorage.getItem(key);
			if (t === 'light' || t === 'dark') this.value = t;
		} catch {
			/* storage unavailable */
		}
	}

	set(v: Theme) {
		this.value = v;
		if (v === 'system') delete document.documentElement.dataset.theme;
		else document.documentElement.dataset.theme = v;
		try {
			if (v === 'system') localStorage.removeItem(key);
			else localStorage.setItem(key, v);
		} catch {
			/* storage unavailable */
		}
	}

	cycle() {
		this.set(order[(order.indexOf(this.value) + 1) % order.length]);
	}
}

export const theme = new ThemeState();
