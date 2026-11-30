import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { computeTeam, type TeamState } from '../domain/engine';
import type { PlayerPackage, RouteSettings } from '../domain/types';
import { db, type Session } from '../lib/db';
import { record, syncTeam, useSync } from '../lib/sync';
import { Button, Check, formatTime, Notice, Prose } from '../ui/kit';
import { themeVars } from '../ui/theme';
import ChallengeCard from './ChallengeCard';

const useOnline = () => {
	const [online, set] = useState(navigator.onLine);
	useEffect(() => {
		const f = () => set(navigator.onLine);
		window.addEventListener('online', f);
		window.addEventListener('offline', f);
		return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f); };
	}, []);
	return online;
};

const SyncBar = ({ s }: { s: Session }) => {
	const online = useOnline();
	const [busy, setBusy] = useState(false);
	const waiting = useLiveQuery(async () => await db.events.where({ team_id: s.teamId, state: 'queued' }).count() + await db.photos.where({ teamId: s.teamId, state: 'queued' }).count(), [s.teamId]) ?? 0;
	const rejected = useLiveQuery(async () => await db.events.where({ team_id: s.teamId, state: 'rejected' }).count() + await db.photos.where({ teamId: s.teamId, state: 'failed' }).count(), [s.teamId]) ?? 0;
	if (s.local) return <div className="syncbar">Practice mode: nothing leaves this device</div>;
	return (
		<div className={`syncbar ${online ? '' : 'is-offline'}`} role="status">
			<span>{!online ? '📴 Offline, keep playing' : waiting ? '⏳ Sending' : '✓ Up to date'}{waiting ? ` · ${waiting} waiting to send` : ''}{rejected ? ` · ${rejected} couldn’t be sent` : ''}</span>
			{online && <button type="button" className="link" disabled={busy} onClick={async () => { setBusy(true); await syncTeam(s.teamId); setBusy(false); }}>{busy ? 'Syncing…' : 'Sync'}</button>}
		</div>
	);
};

const Countdown = ({ deadline, offset }: { deadline: string; offset: number }) => {
	const [now, setNow] = useState(Date.now());
	useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
	const left = Math.max(0, (Date.parse(deadline) - now - offset) / 1000);
	return <span className="chip">{left ? `⏱ ${formatTime(left)} left` : '⏱ Time’s up'}</span>;
};

const Where = ({ loc }: { loc: PlayerPackage['stops'][number]['location'] }) => {
	if (!loc.name && !loc.address && loc.lat == null) return null;
	const q = loc.lat != null && loc.lng != null ? `${loc.lat},${loc.lng}` : [loc.name, loc.address].filter(Boolean).join(', ');
	return <p className="where">📍 {[loc.name, loc.address].filter(Boolean).join(', ') || 'Location'} · <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`} target="_blank" rel="noreferrer">Open in maps</a></p>;
};

const Messages = ({ s }: { s: Session }) => {
	const list = useLiveQuery(() => db.messages.where({ forTeam: s.teamId }).sortBy('created_at'), [s.teamId]) ?? [];
	const unseen = list.filter((m) => !s.messagesSeenAt || m.created_at > s.messagesSeenAt);
	const seen = () => db.sessions.update(s.teamId, { messagesSeenAt: list[list.length - 1].created_at });
	return (
		<>
			{unseen.length > 0 && <div className="notice notice-message" role="alert"><strong>📣 From the organiser</strong>{unseen.map((m) => <Prose key={m.id} text={m.body} />)}<Button tone="plain" onClick={seen}>Got it</Button></div>}
		</>
	);
};

const Header = ({ s, pkg, state, settings }: { s: Session; pkg: PlayerPackage; state: TeamState; settings: RouteSettings }) => (
	<header className="hunt-head" style={pkg.theme.cover ? { backgroundImage: `linear-gradient(#0009, #0009), url("${encodeURI(pkg.theme.cover)}")`, color: '#fff' } : undefined}>
		{pkg.theme.logo ? <img className="logo" src={pkg.theme.logo} alt="" crossOrigin="anonymous" /> : <span className="emoji" aria-hidden>{pkg.theme.emoji}</span>}
		<div>
			<h1>{s.local ? pkg.name : s.hunt.name}</h1>
			<p>{s.teamName}{settings.scoring === 'points' && state.startedAt ? ` · ${state.score} points` : ''}</p>
		</div>
		{state.deadline && !state.finishedAt && <Countdown deadline={state.deadline} offset={s.clockOffset} />}
	</header>
);

const Results = ({ s }: { s: Session }) => s.hunt.results?.length ? (
	<section className="card">
		<h2>Results</h2>
		<ol className="results">{s.hunt.results.map((r) => (
			<li key={r.team_id} className={r.team_id === s.teamId ? 'is-us' : ''}>
				<span>{r.rank ?? '•'}</span><strong>{r.name}</strong>
				<span>{s.hunt.settings.scoring === 'time' || (!s.hunt.settings.scoring && s.pkg?.settings.scoring === 'time') ? (r.seconds === null ? 'Not finished' : formatTime(r.seconds)) : r.rank === null ? '' : `${r.score} pts`}</span>
			</li>
		))}</ol>
	</section>
) : null;

export default function Play({ teamId: given }: { teamId?: string }) {
	const params = useParams();
	const teamId = given ?? params.teamId!;
	const session = useLiveQuery(async () => await db.sessions.get(teamId) ?? null, [teamId]);
	const events = useLiveQuery(() => db.events.where({ team_id: teamId }).filter((e) => e.state !== 'rejected').toArray(), [teamId]);
	const photos = useLiveQuery(() => db.photos.where({ teamId }).toArray(), [teamId]) ?? [];
	useSync(teamId, session?.local);
	const [tick, setTick] = useState(0);
	const pkg = session?.pkg;
	const settings = useMemo(() => pkg && { ...pkg.settings, ...session!.hunt.settings }, [pkg, session]);
	const state = useMemo(() => pkg && settings && events ? computeTeam(pkg, settings, { startOffset: session!.startOffset, huntEndedAt: session!.hunt.ended_at }, events) : null, [pkg, settings, events, session]);

	// Re-render once the time limit passes, so answering locks.
	useEffect(() => {
		if (!state?.deadline) return;
		const ms = Date.parse(state.deadline) - Date.now() - (session?.clockOffset ?? 0);
		if (ms <= 0 || ms > 2 ** 31 - 1) return;
		const t = setTimeout(() => setTick((n) => n + 1), ms + 50);
		return () => clearTimeout(t);
	}, [state?.deadline, session?.clockOffset, tick]);

	if (session === undefined || !events) return <main className="page"><p>Loading…</p></main>;
	if (session === null) return <main className="page"><h1>Team not found</h1><p>This phone hasn’t joined that team. <Link to="/">Enter your team code</Link>.</p></main>;
	if (!pkg || !settings || !state) {
		return (
			<main className="page">
				<h1>{session.hunt.name}</h1>
				<p className="big">You’re in <strong>{session.teamName}</strong>!</p>
				<p>{session.hunt.status === 'draft' ? 'The hunt hasn’t opened yet. Keep this page open, or come back with signal when it’s time to start.' : 'Downloading the hunt. Stay online for a moment.'}</p>
				<TeamList s={session} /><SyncBar s={session} />
			</main>
		);
	}
	const ended = session.hunt.status === 'ended';
	const expired = !!state.deadline && Date.now() + session.clockOffset > Date.parse(state.deadline);
	const locked = ended || expired;
	const cur = state.current;
	const past = state.path.filter((p) => p !== cur);
	const cards = (p: typeof state.path[number], list = p.stop.challenges) => list.map((c) => (
		<ChallengeCard key={c.id} challenge={c} state={state.challenges.get(c.id)!} stopId={p.stop.id} session={session} settings={settings} photos={photos} locked={locked || p.left} />
	));

	return (
		<div className="hunt" style={themeVars(pkg.theme)}>
			<Header s={session} pkg={pkg} state={state} settings={settings} />
			<SyncBar s={session} />
			<main className="page">
				<Messages s={session} />
				{locked && !state.finishedAt && <Notice>{ended ? 'This hunt has ended.' : 'Time’s up! Anything you’ve already done still counts.'}</Notice>}
				<Results s={session} />

				{!state.startedAt && !ended && (
					<section className="card">
						<h2>Ready?</h2>
						<Prose text={pkg.description} />
						<p>✓ Downloaded to this phone, so you can play without signal.</p>
						<TeamList s={session} />
						{settings.askLocation && !session.local && <Check label="Share my location with the organiser" help="Only while the app is open. You can turn it off any time." checked={session.shareLocation} onChange={(v) => void db.sessions.update(teamId, { shareLocation: v })} />}
						<Button tone="accent" onClick={() => void record(session, 'start', {})}>Start the hunt</Button>
					</section>
				)}

				{state.finishedAt && (
					<section className="card celebrate">
						<span className="emoji" aria-hidden>🎉</span>
						<h2>Finished!</h2>
						<Prose text={pkg.finishMessage} />
						<p className="big">{settings.scoring === 'points' ? `${state.score} points` : settings.scoring === 'time' && state.resultSec !== null ? formatTime(state.resultSec) : ''}</p>
						{state.penaltySec > 0 && settings.scoring === 'time' && <p>Includes {formatTime(state.penaltySec)} of penalties</p>}
					</section>
				)}

				{cur && (
					<section aria-live="polite">
						<p className="progress">Stop {state.path.length}{state.totalStops ? ` of ${state.totalStops}` : ''}</p>
						{(cur.stop.clue || cur.stop.clueImage) && (
							<div className="card clue"><h2>{cur.revealed ? 'Your clue' : 'Find the next stop'}</h2><Prose text={cur.stop.clue} />{cur.stop.clueImage && <img src={cur.stop.clueImage} alt="Clue" crossOrigin="anonymous" />}</div>
						)}
						{cur.stop.gate && !cur.revealed && cards(cur, [cur.stop.gate])}
						{cur.revealed && (
							<>
								<div className="card stop"><h2>{cur.stop.title}</h2><Where loc={cur.stop.location} />{cur.stop.image && <img src={cur.stop.image} alt="" crossOrigin="anonymous" />}<Prose text={cur.stop.body} /></div>
								{cards(cur)}
								{cur.ready && !locked && (
									<div className="card">
										<Prose text={cur.stop.outro} />
										{cur.stop.challenges.some((c) => !c.required && !state.challenges.get(c.id)!.done) && <p>You still have bonus challenges here. You can’t come back to them.</p>}
										<Button tone="accent" onClick={() => { void record(session, 'leave', { stopId: cur.stop.id }); window.scrollTo({ top: 0 }); }}>{state.totalStops === state.path.length || cur.stop.next.type === 'finish' ? 'Finish the hunt' : 'Continue to the next clue'}</Button>
									</div>
								)}
							</>
						)}
					</section>
				)}

				{past.length > 0 && <section><h2>Stops so far</h2>{past.map((p) => <details key={p.stop.id} className="card"><summary>✓ {p.stop.title}</summary><Where loc={p.stop.location} /><Prose text={p.stop.body} />{cards(p)}</details>)}</section>}
				{state.startedAt && <details className="card"><summary>Team</summary><TeamList s={session} />
					{settings.askLocation && !session.local && <Check label="Share my location with the organiser" checked={session.shareLocation} onChange={(v) => void db.sessions.update(teamId, { shareLocation: v })} />}
				</details>}
			</main>
		</div>
	);
}

const TeamList = ({ s }: { s: Session }) => s.local ? null : (
	<div className="team">
		<p><strong>{s.teamName}</strong> · team code <code>{s.joinCode}</code></p>
		{s.mates.length > 0 && <p>{s.mates.map((m) => m.id === s.playerId ? `${m.name} (you)` : m.name).join(', ')}</p>}
	</div>
);
