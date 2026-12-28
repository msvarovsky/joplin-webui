import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-static';
import { defineConfig } from 'vitest/config';
import { joplinProxy } from './vite/joplinProxy.ts';

// /api/* is forwarded to the Joplin Server chosen on the login page (see
// vite/joplinProxy.ts), so the app stays same-origin and the target server's
// CORS_ALLOWED_DOMAINS doesn't matter.
export default defineConfig({
	plugins: [joplinProxy(), sveltekit({
		adapter: adapter({ fallback: 'index.html' }),
	})],
	// Listen on all interfaces so the app is reachable from other machines on
	// the LAN. allowedHosts: true disables Vite's Host-header check (dev only).
	server: {
		host: true,
		port: 5173,
		allowedHosts: true,
	},
	preview: { host: true, port: 5173, allowedHosts: true },
	test: { include: ['src/**/*.test.ts'] },
});
