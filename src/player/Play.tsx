import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { computeTeam, type TeamState } from '../domain/engine';
import type { PlayerPackage, RouteSettings, StopLocation } from '../domain/types';
import { db, type Session } from '../lib/db';
import { record, syncTeam, useSync } from '../lib/sync';
import { Button, Check, formatTime, Notice, Prose } from '../ui/kit';
import { themeVars } from '../ui/theme';
import { km, pointOf, sayKm } from '../domain/distance';
import { applyPlaces } from '../domain/places';
import { buildPlan, knownTags, noChoices, personalised, planMinutes, withOwn } from '../domain/plan';
import ChallengeCard from './ChallengeCard';
import Choices from './Choices';
import InstallPrompt from './InstallPrompt';
import MyPhotos from './MyPhotos';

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

const clock = (iso: string) => {
	const d = new Date(iso);
	const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
	return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, ${time}`;
};
/** Whether a moment has passed by the server's clock. Re-renders when it does. */
const usePassed = (iso: string | null | undefined, offset: number) => {
	const [, tick] = useState(0);
	const left = iso ? Date.parse(iso) - Date.now() - offset : 0;
	useEffect(() => {
		if (!iso || left <= 0) return;
		// Short hops keep it right if the phone sleeps or the organiser moves the time.
		const t = setInterval(() => tick((n) => n + 1), Math.min(left > 120_000 ? 30_000 : 1000, left + 50));
		return () => clearInterval(t);
	}, [iso, left <= 0, left > 120_000]);
	return { passed: !!iso && left <= 0, left: Math.max(0, left / 1000) };
};

export const mapUrl = (l: StopLocation) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(l.lat != null && l.lng != null ? `${l.lat},${l.lng}` : [l.name, l.address].filter(Boolean).join(', '))}`;
const Where = ({ loc }: { loc: StopLocation }) => {
	if (!loc.name && !loc.address && loc.lat == null) return null;
	return <p className="where">📍 {[loc.name, loc.address].filter(Boolean).join(', ') || 'Location'} · <a href={mapUrl(loc)} target="_blank" rel="noreferrer">Open in maps</a></p>;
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
			<p>{s.teamName}{settings.scoring === 'points' && state.startedAt ? ` · ${state.score} points${state.percent !== null ? ` (${state.percent}%)` : ''}` : ''}</p>
		</div>
		{s.hunt.ends_at && !state.finishedAt && <span className="chip">🏁 Back by {clock(s.hunt.ends_at)}</span>}
	</header>
);

const Results = ({ s }: { s: Session }) => s.hunt.results?.length ? (
	<section className="card">
		<h2>Results</h2>
		<ol className="results">{s.hunt.results.map((r) => (
			<li key={r.team_id} className={r.team_id === s.teamId ? 'is-us' : ''}>
				<span>{r.rank ?? '•'}</span><strong>{r.name}</strong>
				<span>{s.hunt.settings.scoring === 'time' || (!s.hunt.settings.scoring && s.pkg?.settings.scoring === 'time') ? (r.seconds === null ? 'Not finished' : formatTime(r.seconds)) : r.rank === null ? '' : `${r.score} pts${r.percent != null ? ` · ${r.percent}%` : ''}`}</span>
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
	const start = usePassed(session?.hunt.starts_at, session?.clockOffset ?? 0);
	const end = usePassed(session?.hunt.ends_at, session?.clockOffset ?? 0);
	const pkg = useMemo(() => session?.pkg ? applyPlaces(session.pkg, session.places) : null, [session?.pkg, session?.places]);
	const settings = useMemo(() => pkg && { ...pkg.settings, ...session!.hunt.settings }, [pkg, session]);
	const state = useMemo(() => pkg && settings && events ? computeTeam(pkg, settings, { startOffset: session!.startOffset, huntEndedAt: session!.hunt.ended_at, plan: session!.plan }, events) : null, [pkg, settings, events, session]);

	// Only needed until the team starts; after that it's fixed in their events.
	const choicesKey = JSON.stringify([session?.teamChoices, session?.choices, session?.plan]);
	const started = !!state?.startedAt;
	const plan = useMemo(() => {
		if (!pkg || !settings || started || personalised(settings) === 'off') return null;
		const team = session!.teamChoices ?? noChoices();
		return session!.plan ?? buildPlan(pkg, settings, session!.choices?.dirty ? withOwn(team, session!.choices) : team);
	}, [pkg && session?.hunt.version_id, JSON.stringify(session?.places), JSON.stringify(settings), started, choicesKey]);

	if (session === undefined || !events) return <main className="page"><p>Loading…</p></main>;
	if (session === null) return <main className="page"><h1>Team not found</h1><p>This phone hasn’t joined that team. <Link to="/">Enter your team code</Link>.</p></main>;
	if (!pkg || !settings || !state) {
		return (
			<main className="page">
				<h1>{session.hunt.name}</h1>
				<p className="big">You’re in <strong>{session.teamName}</strong>!</p>
				{session.hunt.starts_at && <p>Starts {clock(session.hunt.starts_at)}{session.hunt.ends_at && `, back by ${clock(session.hunt.ends_at)}`}</p>}
				<p>{session.hunt.status === 'draft' ? 'The hunt hasn’t opened yet. Keep this page open, or come back with signal when it’s time to start.' : 'Downloading the hunt. Stay online for a moment.'}</p>
				<InstallPrompt /><Choices s={session} /><TeamList s={session} /><SyncBar s={session} />
			</main>
		);
	}
	const ended = session.hunt.status === 'ended';
	const waiting = !session.local && !!session.hunt.starts_at && !start.passed;
	const locked = ended || waiting;
	const cur = state.current;
	const past = state.path.filter((p) => p !== cur && p.taken !== false);
	const onPath = state.path.filter((p) => p.taken !== false).length;
	const mode = personalised(settings);
	const needsApproval = mode === 'approve' && !session.plan && !session.local;
	const lastPoint = past.map((p) => pointOf(p.stop)).filter((p) => !!p).pop();
	const here = cur && pointOf(cur.stop);
	const optionalKm = lastPoint && here ? km(lastPoint, here) : null;
	const extras = plan?.stops.filter((p) => p.optional).length ?? 0;
	const minutes = plan ? planMinutes(pkg, plan) : 0;
	const cards = (p: typeof state.path[number], list = p.stop.challenges) => list.map((c) => (
		<ChallengeCard key={c.id} challenge={c} point={p.stop.points?.find((x) => x.id === c.pointId)} state={state.challenges.get(c.id)!} stopId={p.stop.id} session={session} settings={settings} photos={photos} locked={locked || p.left} />
	));

	return (
		<div className="hunt" style={themeVars(pkg.theme)}>
			<Header s={session} pkg={pkg} state={state} settings={settings} />
			<SyncBar s={session} />
			<main className="page">
				<Messages s={session} />
				{ended && !state.finishedAt && <Notice>This hunt has ended.</Notice>}
				{!state.startedAt && !ended && !(mode === 'approve' && session.plan) && <Choices s={session} />}
				{waiting && <section className="card"><h2>Starts {clock(session.hunt.starts_at!)}</h2><p className="big">{formatTime(start.left)} to go</p><p>✓ Downloaded to this phone. You can lose signal now and it will still unlock on time.</p></section>}
				{end.passed && !ended && !state.finishedAt && <Notice>⏰ It’s past the finish time, so start heading back. What you do still counts until the organiser ends the hunt.</Notice>}
				{!session.local && !ended && <InstallPrompt />}
				<Results s={session} />

				{!state.startedAt && !ended && !waiting && (
					<section className="card">
						<h2>Ready?</h2>
						<Prose text={pkg.description} />
						<p>✓ Downloaded to this phone, so you can play without signal.</p>
						<TeamList s={session} />
						{settings.askLocation && !session.local && <Check label="Share my location with the organiser" help="Only while the app is open. You can turn it off any time." checked={session.shareLocation} onChange={(v) => void db.sessions.update(teamId, { shareLocation: v })} />}
						{plan && !needsApproval && <p><strong>{plan.stops.length - extras} {plan.stops.length - extras === 1 ? 'stop' : 'stops'}{extras ? `, plus ${extras} optional` : ''}</strong>{minutes > 0 && `, about ${formatTime(minutes * 60).replace(/ 00[ms]$/, '')} at the stops`}. Starting fixes your stops for the whole team.</p>}
						{needsApproval ? <Notice>The organiser is choosing your stops. You’ll be able to start once they’re ready.</Notice>
							: <Button tone="accent" onClick={() => void record(session, 'start', {}, plan && !session.plan ? { plan } : {})}>Start the hunt</Button>}
					</section>
				)}

				{state.finishedAt && (
					<section className="card celebrate">
						<span className="emoji" aria-hidden>🎉</span>
						<h2>Finished!</h2>
						<Prose text={pkg.finishMessage} />
						<p className="big">{settings.scoring === 'points' ? `${state.score} points${state.percent !== null ? ` · ${state.percent}%` : ''}` : settings.scoring === 'time' && state.resultSec !== null ? formatTime(state.resultSec) : ''}</p>
						{state.penaltySec > 0 && settings.scoring === 'time' && <p>Includes {formatTime(state.penaltySec)} of penalties</p>}
					</section>
				)}

				{cur && !waiting && (
					<section aria-live="polite">
						<p className="progress">Stop {onPath}{state.totalStops ? ` of ${state.totalStops}` : ''}</p>
						{cur.taken === null && (
							<div className="card">
								<h2>Optional stop</h2>
								<ul>{cur.optional?.flags?.map((f) => <li key={f}>{f}</li>)}</ul>
								<p>{[knownTags(cur.stop.interests ?? [], pkg.interests ?? []).join(', '), optionalKm !== null ? `about ${sayKm(optionalKm)} from your last stop` : '', cur.stop.durationMin ? `about ${cur.stop.durationMin} min` : ''].filter(Boolean).join(' · ')}</p>
								<p>Worth up to {[...(cur.stop.gate ? [cur.stop.gate] : []), ...cur.stop.challenges].reduce((n, c) => n + c.points, 0)} points. Passing won’t lower your percentage.</p>
								{!locked && <div className="actions"><Button tone="accent" onClick={() => void record(session, 'opt', { stopId: cur.stop.id }, { take: true })}>We’ll do it</Button><Button tone="plain" onClick={() => void record(session, 'opt', { stopId: cur.stop.id }, { take: false })}>Pass</Button></div>}
							</div>
						)}
						{cur.taken && (cur.stop.clue || cur.stop.clueImage) && (
							<div className="card clue"><h2>{cur.revealed ? 'Your clue' : 'Find the next stop'}</h2><Prose text={cur.stop.clue} />{cur.stop.clueImage && <img src={cur.stop.clueImage} alt="Clue" crossOrigin="anonymous" />}</div>
						)}
						{cur.taken && cur.stop.gate && !cur.revealed && cards(cur, [cur.stop.gate])}
						{cur.revealed && (
							<>
								<div className="card stop"><h2>{cur.stop.title}</h2><Where loc={cur.stop.location} />{(cur.stop.points ?? []).length > 0 && <ul>{cur.stop.points.map((p) => <li key={p.id}><a href={mapUrl(p)} target="_blank" rel="noreferrer">{p.name}</a></li>)}</ul>}{cur.stop.image && <img src={cur.stop.image} alt="" crossOrigin="anonymous" />}<Prose text={cur.stop.body} /></div>
								{cards(cur)}
								{cur.ready && !locked && (
									<div className="card">
										<Prose text={cur.stop.outro} />
										{cur.stop.challenges.some((c) => !c.required && !state.challenges.get(c.id)!.done) && <p>You still have bonus challenges here. You can’t come back to them.</p>}
										<Button tone="accent" onClick={() => { void record(session, 'leave', { stopId: cur.stop.id }); window.scrollTo({ top: 0 }); }}>{state.totalStops === onPath || (settings.flow === 'branching' && cur.stop.next.type === 'finish') ? 'Finish the hunt' : 'Continue to the next clue'}</Button>
									</div>
								)}
							</>
						)}
					</section>
				)}

				<MyPhotos s={session} state={state} photos={photos} />
				{past.length > 0 && !waiting && <section><h2>Stops so far</h2>{past.map((p) => <details key={p.stop.id} className="card"><summary>✓ {p.stop.title}</summary><Where loc={p.stop.location} /><Prose text={p.stop.body} />{cards(p)}</details>)}</section>}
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
