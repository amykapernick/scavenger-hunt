import { lazy, Suspense, useState } from 'react';
import { checkAnswer } from '../domain/answers';
import type { ChallengeState } from '../domain/engine';
import type { PlayerChallenge, RouteSettings, StopLocation } from '../domain/types';
import { shrinkImage } from '../lib/assets';
import type { LocalPhoto, Session } from '../lib/db';
import { record, recordPhoto } from '../lib/sync';
import { Button, Notice, Prose, useAction } from '../ui/kit';
import PhotoThumb from './PhotoThumb';

const QrScanner = lazy(() => import('./QrScanner'));

/** QR codes hold a link or the bare code; either way the code is the last part. */
const codeFrom = (text: string) => { const t = text.trim(); return t.includes('/') ? decodeURIComponent(t.split('/').pop()!) : t; };

interface Props { point?: StopLocation; challenge: PlayerChallenge; state: ChallengeState; stopId: string; session: Session; settings: RouteSettings; locked: boolean; photos: LocalPhoto[] }

export default function ChallengeCard({ point, challenge: c, state, stopId, session, settings, locked, photos }: Props) {
	const [value, setValue] = useState('');
	const [scanning, setScanning] = useState(false);
	const [wrong, setWrong] = useState(0);
	const [askSkip, setAskSkip] = useState(false);
	const { busy, error, run } = useAction();
	const ref = { stopId, challengeId: c.id };

	const submit = (v: string) => run(async () => {
		if (!v.trim()) return;
		const correct = await checkAnswer(c, v);
		await record(session, 'answer', ref, { correct, value: v.trim().slice(0, 200) });
		setWrong(correct ? 0 : (n) => n + 1);
		if (correct) { setScanning(false); setValue(''); navigator.vibrate?.(60); }
	});
	const addPhoto = (file?: File) => file && run(async () => recordPhoto(session, ref, await shrinkImage(file)));
	const points = settings.scoring === 'points';
	const nextHint = c.hints.find((h) => !state.hints.has(h.id));
	const hintCost = (cost: number) => points ? (cost ? ` (−${cost} points)` : '') : settings.scoring === 'time' && settings.hintPenaltySec ? ` (+${Math.round(settings.hintPenaltySec / 60 * 10) / 10} min)` : '';

	return (
		<article className={`card challenge ${state.done ? 'is-done' : ''}`}>
			<header className="row">
				<h3>{c.title}</h3>
				<span className="chips">
					{!c.required && <span className="chip">Bonus</span>}
					{points && c.points > 0 && <span className="chip chip-accent">{c.points} pts</span>}
				</span>
			</header>
			{point && <p className="where">📍 {point.name}</p>}
			<Prose text={c.prompt} />
			{c.image && <img src={c.image} alt="" crossOrigin="anonymous" />}
			{c.cipherText && <pre className="cipher" aria-label="Coded message">{c.cipherText}</pre>}

			{[...c.hints].filter((h) => state.hints.has(h.id)).map((h) => <p key={h.id} className="hint">💡 {h.text}</p>)}
			{state.orgHints.map((h, i) => <p key={i} className="hint">📣 {h}</p>)}

			{state.done && <p className="done" role="status">{state.skipped ? '⏭ Skipped' : c.kind === 'photo' ? '📸 Photo added' : '✓ Solved'}{c.kind === 'choice' && c.check.type === 'any' && state.value ? `: ${c.options?.find((o) => o.id === state.value)?.label ?? ''}` : ''}</p>}

			{!locked && !state.done && (c.kind === 'text' || c.kind === 'number' || c.kind === 'cipher') && (
				<form className="answer" onSubmit={(e) => { e.preventDefault(); void submit(value); }}>
					<input aria-label={`Answer for ${c.title}`} value={value} inputMode={c.kind === 'number' ? 'decimal' : 'text'} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setValue(e.target.value)} />
					<Button type="submit" disabled={busy || !value.trim()}>Check</Button>
				</form>
			)}
			{!locked && !state.done && c.kind === 'choice' && (
				<div className="options">{c.options?.map((o) => <Button key={o.id} tone="plain" disabled={busy} onClick={() => submit(o.id)}>{o.label}</Button>)}</div>
			)}
			{!locked && !state.done && c.kind === 'qr' && (
				<>
					{scanning
						? <Suspense fallback={<p>Opening camera…</p>}><QrScanner onCode={(t) => void submit(codeFrom(t))} /></Suspense>
						: <Button onClick={() => setScanning(true)}>Scan QR code</Button>}
					{scanning && <Button tone="plain" onClick={() => setScanning(false)}>Close camera</Button>}
					<form className="answer" onSubmit={(e) => { e.preventDefault(); void submit(value.toUpperCase()); }}>
						<input aria-label="Or type the code under it" placeholder="Or type the code" value={value} autoComplete="off" onChange={(e) => setValue(e.target.value)} />
						<Button type="submit" tone="plain" disabled={busy || !value.trim()}>Check</Button>
					</form>
				</>
			)}
			{c.kind === 'photo' && (
				<>
					{state.photos.length > 0 && <ul className="thumbs">{state.photos.map((p) => (
						<li key={p.id}><PhotoThumb id={p.id} path={p.path} local={photos.find((x) => x.id === p.id)} />{p.status === 'rejected' && <small>Not accepted</small>}{p.status === 'approved' && <small>Approved</small>}</li>
					))}</ul>}
					{!locked && (
						<label className={`btn ${state.done ? 'btn-plain' : 'btn-primary'}`}>
							{busy ? 'Saving…' : state.done ? 'Add another photo' : 'Take or choose a photo'}
							<input type="file" accept="image/*" className="visually-hidden" disabled={busy} onChange={(e) => { void addPhoto(e.target.files?.[0]); e.target.value = ''; }} />
						</label>
					)}
				</>
			)}
			{wrong > 0 && !state.done && <Notice tone="error" key={wrong}>Not quite. Try again{points && settings.wrongPenalty ? ` (−${settings.wrongPenalty} points)` : ''}.</Notice>}
			{error && <Notice tone="error">{error}</Notice>}

			{!locked && !state.done && (nextHint || settings.allowSkip) && (
				<footer className="row">
					{nextHint && <button type="button" className="link" onClick={() => void record(session, 'hint', ref, { hintId: nextHint.id })}>Get a hint{hintCost(nextHint.cost)}</button>}
					{settings.allowSkip && (askSkip
						? <span>Skip for no points? <button type="button" className="link" onClick={() => void record(session, 'skip', ref)}>Yes, skip</button> <button type="button" className="link" onClick={() => setAskSkip(false)}>No</button></span>
						: <button type="button" className="link" onClick={() => setAskSkip(true)}>Skip</button>)}
				</footer>
			)}
		</article>
	);
}
