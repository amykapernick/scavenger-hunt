import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const name = process.env.VITE_APP_NAME || 'Scavenger Hunt';

export default defineConfig({
	plugins: [
		react(),
		VitePWA({
			// Never reload under someone mid-hunt: they choose when to update.
			registerType: 'prompt',
			includeAssets: ['icon-192x192.png'],
			manifest: {
				name, short_name: name.slice(0, 14), description: 'Follow the clues, beat the other teams.',
				theme_color: '#275942', background_color: '#275942', display: 'standalone', start_url: '/', scope: '/',
				icons: [192, 256, 384, 512].map((s) => ({ src: `/icon-${s}x${s}.png`, sizes: `${s}x${s}`, type: 'image/png' })),
			},
			workbox: {
				globPatterns: ['**/*.{js,css,html,woff2,png,svg}'],
				navigateFallback: '/index.html',
				runtimeCaching: [{
					// Route images are downloaded up front into this cache (lib/assets.ts)
					urlPattern: ({ url }) => url.pathname.includes('/storage/v1/object/public/assets/'),
					handler: 'CacheFirst',
					options: { cacheName: 'hunt-assets', cacheableResponse: { statuses: [200] } },
				}],
			},
		}),
	],
	test: { include: ['tests/**/*.test.ts'], environment: 'node' },
} as Parameters<typeof defineConfig>[0]);
