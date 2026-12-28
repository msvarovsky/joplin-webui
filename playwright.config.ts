import { defineConfig } from '@playwright/test';

// Expects a Joplin Server on :22300 seeded with `node scripts/seed.mjs`.
export default defineConfig({
	testDir: 'e2e',
	use: {
		baseURL: 'http://localhost:5173',
		// A fake microphone, for the audio recording test.
		permissions: ['microphone'],
		launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
	},
	webServer: { command: 'npm run dev', url: 'http://localhost:5173', reuseExistingServer: true },
});
