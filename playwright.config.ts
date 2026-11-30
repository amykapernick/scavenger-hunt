import { defineConfig } from '@playwright/test';

// Needs a fresh local database: npm run db:reset first.
export default defineConfig({
	testDir: 'e2e', timeout: 120_000, workers: 1, reporter: 'list',
	use: { baseURL: 'http://localhost:4173', viewport: { width: 390, height: 844 }, screenshot: 'only-on-failure', actionTimeout: 10_000 },
	webServer: { command: 'npm run build && npm run preview', url: 'http://localhost:4173', reuseExistingServer: false, timeout: 60_000 },
});
