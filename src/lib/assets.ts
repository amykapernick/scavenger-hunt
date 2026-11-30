import type { PlayerPackage } from '../domain/types';

const imagesIn = (pkg: PlayerPackage) => [...new Set([
	pkg.theme.logo, pkg.theme.cover,
	...pkg.stops.flatMap((s) => [s.image, s.clueImage, s.gate?.image, ...s.challenges.map((c) => c.image)]),
].filter((x): x is string => !!x && !x.startsWith('data:')))];

/** Download every image in a route so it shows with no signal. Returns how many failed. */
export const cacheAssets = async (pkg: PlayerPackage) => {
	if (!('caches' in window)) return 0;
	const cache = await caches.open('hunt-assets');
	const results = await Promise.allSettled(imagesIn(pkg).map(async (src) => {
		if (await cache.match(src)) return;
		const res = await fetch(src, { mode: 'cors' });
		if (!res.ok) throw new Error(String(res.status));
		await cache.put(src, res);
	}));
	return results.filter((r) => r.status === 'rejected').length;
};

/** Shrink to a JPEG that will upload on a poor connection. */
export const shrinkImage = async (file: Blob, max = 1600, type = 'image/jpeg'): Promise<Blob> => {
	const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
	const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(bmp.width * k);
	canvas.height = Math.round(bmp.height * k);
	canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
	bmp.close();
	return new Promise((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error('Couldn’t read that image')), type, 0.82));
};
