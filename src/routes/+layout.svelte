<script lang="ts">
	import '../app.css';
	import Toaster from '#lib/Toaster.svelte';
	let { children } = $props();
</script>

{@render children()}
<Toaster />
