import { useState } from 'react';
import type { TeamState } from '../domain/engine';
import type { LocalPhoto, Session } from '../lib/db';
import { downloadZip, fetchPhotos, nameFiles } from '../lib/photos';
import { playerApi } from '../lib/supabase';
import { Button, Notice, useAction } from '../ui/kit';

/** Two taps on purpose: phones only allow sharing straight after a tap, and fetching can take a while. */
export default function MyPhotos({ s, state, photos }: { s: Session; state: TeamState; photos: LocalPhoto[] }) {
	const [ready, setReady] = useState<{ got: File[]; missing: number } | null>(null);
	const { busy, error, run } = useAction();
	const list = state.path.flatMap((p) => p.stop.challenges.flatMap((c) => state.challenges.get(c.id)!.photos.map((photo) => ({ c, photo }))));
	if (!list.length) return null;
	const prepare = () => run(async () => setReady(await fetchPhotos(nameFiles(list.map(({ c, photo }) => ({
		label: c.title,
		get: async () => {
			const local = photos.find((x) => x.id === photo.id);
			if (local) return local.blob;
			const { data, error: err } = await playerApi.storage.from('photos').download(photo.path);
			if (err) throw err;
			return data;
		},
	}))))));
	const canShare = !!ready?.got.length && !!navigator.canShare?.({ files: ready.got });
	const share = () => run(async () => { try { await navigator.share({ files: ready!.got }); } catch (e) { if ((e as Error).name !== 'AbortError') throw e; } });
	return (
		<details className="card">
			<summary>Team photos ({list.length})</summary>
			<p>Save them while you can. The organiser may delete photos after the hunt.</p>
			{!ready && <Button disabled={busy} onClick={prepare}>{busy ? 'Getting photos…' : 'Get our photos'}</Button>}
			{ready && <>
				{ready.missing > 0 && <Notice>{ready.missing} {ready.missing === 1 ? 'photo isn’t' : 'photos aren’t'} available right now. Try again with signal, after your teammates have synced.</Notice>}
				<div className="actions">
					{canShare && <Button disabled={busy} onClick={share}>Save to phone</Button>}
					{ready.got.length > 0 && <Button tone={canShare ? 'plain' : 'primary'} disabled={busy} onClick={() => run(() => downloadZip(ready.got, `${s.hunt.name} ${s.teamName}`))}>Download as zip</Button>}
					{ready.missing > 0 && <Button tone="plain" disabled={busy} onClick={prepare}>Try again</Button>}
				</div>
			</>}
			{error && <Notice tone="error">{error}</Notice>}
		</details>
	);
}
