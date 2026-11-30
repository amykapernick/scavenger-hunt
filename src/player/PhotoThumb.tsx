import { useEffect, useState } from 'react';
import type { LocalPhoto } from '../lib/db';
import { adminApi, playerApi } from '../lib/supabase';

/** Uses the copy on this phone if there is one, otherwise a teammate's uploaded photo. */
export default function PhotoThumb({ id, path, local, admin }: { id: string; path: string; local?: LocalPhoto; admin?: boolean }) {
	const [src, setSrc] = useState<string | null>(null);
	useEffect(() => {
		if (local) {
			const url = URL.createObjectURL(local.blob);
			setSrc(url);
			return () => URL.revokeObjectURL(url);
		}
		let gone = false;
		void (admin ? adminApi : playerApi).storage.from('photos').createSignedUrl(path, 3600).then(({ data }) => { if (!gone) setSrc(data?.signedUrl ?? null); }, () => undefined);
		return () => { gone = true; };
	}, [id, path, local?.id, admin]);
	return src ? <a href={src} target="_blank" rel="noreferrer"><img src={src} alt="Submitted photo" /></a> : <span className="thumb-wait">{admin ? 'Not uploaded, or deleted' : 'Not available yet'}</span>;
}
