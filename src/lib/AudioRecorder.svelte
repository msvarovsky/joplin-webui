<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import Icon from './Icon.svelte';

	// Records from the microphone as soon as it's shown. “Done” stops and inserts the recording.
	let { oninsert, onclose }: { oninsert: (file: File) => Promise<void>; onclose: () => void } = $props();

	let phase = $state<'starting' | 'recording' | 'done' | 'failed'>('starting');
	let seconds = $state(0);
	let inserting = $state(false);
	let error = $state('');
	let recorder: MediaRecorder | undefined;
	let stream: MediaStream | undefined;
	let file: File | undefined;
	let timer: ReturnType<typeof setInterval> | undefined;
	let gone = false;

	const time = $derived(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);

	function release() {
		clearInterval(timer);
		stream?.getTracks().forEach((t) => t.stop()); // turns the browser's recording indicator off
	}

	async function start() {
		// Browsers only offer the microphone to pages served over HTTPS or from localhost.
		if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined') {
			phase = 'failed';
			error = 'Recording needs a secure connection: open the app over HTTPS or on localhost.';
			return;
		}
		try {
			stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			if (gone) return release(); // closed while the permission prompt was up
			const chunks: Blob[] = [];
			recorder = new MediaRecorder(stream);
			recorder.ondataavailable = (e) => chunks.push(e.data);
			recorder.onstop = () => {
				release();
				if (gone) return;
				const type = (recorder!.mimeType || chunks[0]?.type || 'audio/webm').split(';')[0];
				const ext = ({ 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' } as Record<string, string>)[type] ?? 'webm';
				const d = new Date();
				const p = (n: number) => String(n).padStart(2, '0');
				file = new File(chunks, `Recording ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${ext}`, { type });
				phase = 'done';
				void insert();
			};
			recorder.start();
			phase = 'recording';
			const since = Date.now();
			timer = setInterval(() => (seconds = Math.floor((Date.now() - since) / 1000)), 250);
		} catch (e) {
			release();
			phase = 'failed';
			const name = (e as Error).name;
			error = name === 'NotAllowedError' ? 'Microphone access was denied. Allow it in the browser and try again.'
				: name === 'NotFoundError' ? 'No microphone was found.'
				: `Couldn't record: ${(e as Error).message}`;
		}
	}

	async function insert() {
		if (!file || inserting) return;
		inserting = true;
		error = '';
		try {
			await oninsert(file);
		} catch (e) {
			error = `Couldn't add the recording: ${(e as Error).message}`;
		} finally {
			inserting = false;
		}
	}

	onMount(() => void start());
	onDestroy(() => {
		gone = true;
		if (recorder?.state === 'recording') recorder.stop();
		release();
	});
</script>

<!-- pointerdown is cancelled on the buttons so the note keeps its caret, where the recording gets inserted -->
<div class="rec" role="group" aria-label="Audio recording">
	{#if phase === 'starting'}
		<span class="state">Waiting for the microphone…</span>
	{:else if phase === 'recording'}
		<span class="state" role="timer"><span class="dot" aria-hidden="true"></span>Recording {time}</span>
		<button type="button" class="act primary" onpointerdown={(e) => e.preventDefault()} onclick={() => recorder?.stop()}>Done</button>
	{:else if phase === 'done'}
		<!-- The recording goes straight into the note; it is only kept here if that fails. -->
		{#if inserting}
			<span class="state">Uploading…</span>
		{:else}
			<button type="button" class="act primary" onpointerdown={(e) => e.preventDefault()} onclick={insert}>Try again</button>
		{/if}
	{/if}
	{#if error}<span class="error" role="alert"><Icon name="alert" size={16} />{error}</span>{/if}
	<button type="button" class="act" disabled={inserting} onpointerdown={(e) => e.preventDefault()} onclick={onclose}>{phase === 'failed' ? 'Close' : 'Discard'}</button>
</div>

<style>
	.rec { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; padding: 0.5rem 0.7rem; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); font-size: 0.85rem; }
	.state { display: inline-flex; align-items: center; gap: 0.5rem; font-variant-numeric: tabular-nums; }
	.dot { width: 0.6rem; height: 0.6rem; border-radius: 50%; background: var(--danger); animation: blink 1.2s ease-in-out infinite; }
	@keyframes blink { 50% { opacity: 0.25; } }
	.error { display: inline-flex; align-items: center; gap: 0.4rem; color: var(--danger); }
	.act { padding: 0.35rem 0.8rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-raised); font-weight: 550; }
	.act:hover:not(:disabled) { background: var(--hover); }
	.act:disabled { opacity: 0.5; cursor: default; }
	.act.primary { background: var(--accent); border-color: transparent; color: var(--on-accent); }
	.act.primary:hover:not(:disabled) { filter: brightness(1.08); }
</style>
