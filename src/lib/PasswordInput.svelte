<script lang="ts">
	import Icon from './Icon.svelte';

	let { value = $bindable(''), id, autocomplete = 'current-password', required = false, disabled = false }: { value: string; id: string; autocomplete?: 'current-password' | 'new-password'; required?: boolean; disabled?: boolean } = $props();

	// The password is only unmasked while the eye button is held down.
	let reveal = $state(false);
	const hide = () => (reveal = false);
	function holdKey(e: KeyboardEvent) {
		if (e.key === ' ' || e.key === 'Enter') {
			e.preventDefault();
			reveal = true;
		}
	}
</script>

<svelte:window onpointerup={hide} onblur={hide} />

<span class="pw">
	<input {id} class="control" type={reveal ? 'text' : 'password'} bind:value {autocomplete} {required} {disabled} />
	<button
		type="button"
		class="eye"
		aria-label="Hold to show password"
		aria-pressed={reveal}
		title="Hold to show password"
		{disabled}
		onpointerdown={(e) => { e.preventDefault(); reveal = true; }}
		onpointerleave={hide}
		onpointercancel={hide}
		onkeydown={holdKey}
		onkeyup={hide}
		onblur={hide}
	>
		<Icon name={reveal ? 'eyeOff' : 'eye'} size={18} />
	</button>
</span>

<style>
	.pw { position: relative; display: grid; }
	.pw input { padding-right: 2.6rem; }
	.eye { position: absolute; inset: 0 0 0 auto; width: 2.4rem; display: grid; place-items: center; padding: 0; border: 0; background: none; color: var(--muted); border-radius: 0 var(--radius-sm) var(--radius-sm) 0; touch-action: none; user-select: none; }
	.eye:hover:not(:disabled), .eye[aria-pressed='true'] { color: var(--text); }
</style>
