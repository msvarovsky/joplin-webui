<script lang="ts">
	// The app mark: the same "J" tile as static/favicon.svg, but tinted with the theme's accent colour.
	let { size = 32 }: { size?: number } = $props();
	const uid = $props.id();
	const gradient = `logo-${uid}`;
</script>

<svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false" class="logo">
	<defs>
		<linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
			<stop offset="0" style="stop-color: color-mix(in srgb, var(--accent) 62%, #4fb3ff)" />
			<stop offset="1" style="stop-color: var(--accent)" />
		</linearGradient>
	</defs>
	<rect width="64" height="64" rx="15" fill="url(#{gradient})" />
	<path d="M40 16v21c0 7.5-5 12-12 12-4.4 0-7.6-1.8-9.6-4.6" fill="none" style="stroke: var(--on-accent)" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" />
</svg>

<style>
	.logo { display: block; flex: none; }
</style>
