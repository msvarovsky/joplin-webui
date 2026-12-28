// One transient message at the bottom of the screen, optionally with an action such as "Undo".
export interface ToastAction {
	label: string;
	run: () => void | Promise<void>;
}

class Toasts {
	current = $state<{ text: string; action?: ToastAction } | null>(null);
	private timer: ReturnType<typeof setTimeout> | undefined;

	show(text: string, action?: ToastAction, ms = 10_000) {
		clearTimeout(this.timer);
		this.current = { text, action };
		this.timer = setTimeout(() => this.dismiss(), ms);
	}

	dismiss() {
		clearTimeout(this.timer);
		this.current = null;
	}
}

export const toast = new Toasts();
