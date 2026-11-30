import { zipSync } from 'fflate';

export interface PhotoFile { name: string; get: () => Promise<Blob> }
const safe = (s: string) => s.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 50) || 'photo';
/** Readable, unique file names. */
export const nameFiles = (items: { folder?: string; label: string; get: () => Promise<Blob> }[]): PhotoFile[] => {
	const used = new Map<string, number>();
	return items.map((i) => {
		const base = `${i.folder ? `${safe(i.folder)}/` : ''}${safe(i.label)}`;
		const n = (used.get(base.toLowerCase()) ?? 0) + 1;
		used.set(base.toLowerCase(), n);
		return { name: `${base} ${n}.jpg`, get: i.get };
	});
};
/** Skips photos that can't be fetched (offline, not uploaded yet, or deleted) and counts them. */
export const fetchPhotos = async (files: PhotoFile[]) => {
	const got: File[] = [];
	for (const f of files) {
		try { got.push(new File([await f.get()], f.name, { type: 'image/jpeg' })); } catch { /* counted below */ }
	}
	return { got, missing: files.length - got.length };
};
export const downloadZip = async (files: File[], name: string) => {
	const entries: Record<string, Uint8Array> = {};
	for (const f of files) entries[f.name] = new Uint8Array(await f.arrayBuffer());
	// JPEGs are already compressed
	const url = URL.createObjectURL(new Blob([zipSync(entries, { level: 0 }) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }));
	const a = document.createElement('a');
	a.href = url;
	a.download = `${safe(name)} photos.zip`;
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 30_000);
};
