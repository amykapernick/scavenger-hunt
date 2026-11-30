import QRCode from 'qrcode';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { computeTeam, rankTeams, type TeamState } from '../domain/engine';
import { randomCode } from '../domain/factory';
import { applyPlaces, freeze, isOrdered, settle } from '../domain/places';
import { personalised } from '../domain/plan';
import type { RouteContent, RouteSettings } from '../domain/types';
import { downloadZip, fetchPhotos, nameFiles } from '../lib/photos';
import { adminApi } from '../lib/supabase';
import PhotoThumb from '../player/PhotoThumb';
import { Button, formatTime, Modal, Notice, Select, Text, useAction } from '../ui/kit';
import * as api from './api';
import { fromLocal, huntDates, toLocal } from './HuntsPage';
import PlacesTab from './PlacesTab';
import PlanEditor from './PlanEditor';
import SettingsForm from './SettingsForm';
import { useLoad } from './useLoad';

const ago = (iso: string) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60_000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

const Qr = ({ text, label, sub }: { text: string; label: string; sub?: string }) => {
	const [src, setSrc] = useState('');
	useEffect(() => { void QRCode.toDataURL(text, { width: 480, margin: 1, errorCorrectionLevel: 'M' }).then(setSrc); }, [text]);
	return <figure className="qr">{src && <img src={src} alt={`QR code for ${label}`} />}<figcaption><strong>{label}</strong>{sub && <code>{sub}</code>}</figcaption></figure>;
};

const Print = ({ teams, source, signup }: { signup: string | null; teams: api.TeamRow[]; source: RouteContent }) => {
	const codes = source.stops.flatMap((s) => [...(s.gate ? [s.gate] : []), ...s.challenges].flatMap((c) => c.kind === 'qr' ? [{ s, c }] : []));
	return (
		<section>
			<div className="row no-print"><p>Give each team their code, and put the stop codes in place.</p><Button onClick={() => window.print()}>Print</Button></div>
			{signup && <><h2>Create a team</h2><div className="qrs"><Qr label="Scan to create a team" sub={signup} text={`${location.origin}/signup/${signup}`} /></div></>}
			<h2>Team codes</h2><div className="qrs">{teams.map((t) => <Qr key={t.id} label={t.name} sub={t.join_code} text={`${location.origin}/join/${t.join_code}`} />)}</div>
			{codes.length > 0 && <><h2>Stop codes</h2><div className="qrs">{codes.map(({ s, c }) => <Qr key={c.id} label={`${s.title}: ${c.title}`} sub={c.code} text={`${location.origin}/code/${c.code}`} />)}</div></>}
		</section>
	);
};

const TeamPanel = ({ team, state, settings, players, refresh }: { team: api.TeamRow; state: TeamState; settings: RouteSettings; players: api.PlayerRow[]; refresh: () => Promise<void> }) => {
	const act = useAction();
	const [delta, setDelta] = useState('');
	const [reason, setReason] = useState('');
	const [hint, setHint] = useState('');
	const [msg, setMsg] = useState('');
	const go = (fn: () => Promise<void>) => act.run(async () => { await fn(); await refresh(); });
	const cur = state.current;
	const open = cur && cur.taken !== null ? (cur.revealed ? cur.stop.challenges : cur.stop.gate ? [cur.stop.gate] : []).filter((c) => !state.challenges.get(c.id)!.done) : [];
	return (
		<div className="stack">
			{act.error && <Notice tone="error">{act.error}</Notice>}
			{cur && <fieldset><legend>Stuck? {cur.stop.title}{cur.revealed ? '' : ' (not revealed yet)'}</legend>
				{open.map((c) => <div key={c.id} className="row"><span>{c.title}<small> · {state.challenges.get(c.id)!.attempts} wrong</small></span><span className="actions"><Button tone="plain" disabled={act.busy} onClick={() => go(() => api.organiserEvent(team, 'org_complete', { challengeId: c.id, stopId: cur.stop.id }))}>{c === cur.stop.gate ? 'Reveal stop' : 'Mark done'}</Button><Button tone="plain" disabled={!hint.trim() || act.busy} onClick={() => go(async () => { await api.organiserEvent(team, 'org_hint', { challengeId: c.id, stopId: cur.stop.id }, { text: hint.trim().slice(0, 500) }); setHint(''); })}>Send hint</Button></span></div>)}
				{open.length > 0 && <Text label="Hint to send" value={hint} onChange={setHint} />}
				<Button tone="danger" disabled={act.busy} onClick={() => { if (confirm(`Skip ${cur.stop.title} for ${team.name}?`)) void go(() => api.organiserEvent(team, 'org_skip_stop', { stopId: cur.stop.id })); }}>Skip this stop</Button>
			</fieldset>}
			{settings.scoring === 'points' && <form className="answer" onSubmit={(e) => { e.preventDefault(); const n = Number(delta); if (n) void go(async () => { await api.organiserEvent(team, 'org_score', {}, { delta: n, reason }); setDelta(''); setReason(''); }); }}><Text label="Adjust points" type="number" value={delta} onChange={setDelta} /><Text label="Reason" value={reason} onChange={setReason} /><Button type="submit" tone="plain" disabled={!Number(delta) || act.busy}>Apply</Button></form>}
			{state.adjustments.length > 0 && <ul>{state.adjustments.map((a, i) => <li key={i}>{a.delta > 0 ? '+' : ''}{a.delta} {a.reason}</li>)}</ul>}
			<form className="answer" onSubmit={(e) => { e.preventDefault(); void go(async () => { await api.sendMessage(team.hunt_id, team.id, msg.trim()); setMsg(''); }); }}><Text label={`Message ${team.name}`} value={msg} onChange={setMsg} maxLength={1000} /><Button type="submit" tone="plain" disabled={!msg.trim() || act.busy}>Send</Button></form>
			<div><span className="label">Players</span>{players.length ? <ul>{players.map((p) => <li key={p.id}>{p.name} <small>seen {ago(p.last_seen)}</small> <button type="button" className="link" onClick={() => { if (confirm(`Remove ${p.name}? Their progress stays with the team.`)) void go(() => api.removePlayer(p.id)); }}>Remove</button></li>)}</ul> : <p>Nobody has joined yet.</p>}</div>
		</div>
	);
};

const Photos = ({ rows, huntName, refresh }: { huntName: string; rows: { team: api.TeamRow; state: TeamState }[]; refresh: () => Promise<void> }) => {
	const act = useAction();
	const [deleted, setDeleted] = useState(new Set<string>());
	const [filter, setFilter] = useState<'pending' | 'all'>('pending');
	const [note, setNote] = useState('');
	const every = rows.flatMap(({ team, state }) => state.path.flatMap((p) => p.stop.challenges.flatMap((c) => state.challenges.get(c.id)!.photos.map((photo) => ({ team, c, photo })))));
	const list = every.filter((x) => filter === 'all' || x.photo.status === 'pending');
	const save = () => act.run(async () => {
		const { got, missing } = await fetchPhotos(nameFiles(every.map((x) => ({ folder: x.team.name, label: x.c.title, get: () => api.getPhoto(x.photo.path) }))));
		if (got.length) await downloadZip(got, huntName);
		setNote(missing ? `${missing} couldn’t be downloaded: not uploaded yet, or deleted.` : '');
	});
	const review = (x: typeof list[number], status: 'approved' | 'rejected', points?: number) => act.run(async () => { await api.organiserEvent(x.team, 'org_review', { challengeId: x.c.id }, { photoId: x.photo.id, status, points }); await refresh(); });
	return (
		<section>
			<Select label="Show" value={filter} onChange={setFilter} options={[['pending', 'To review'], ['all', 'All photos']]} />
			{every.length > 0 && <Button tone="plain" disabled={act.busy} onClick={save}>{act.busy ? 'Working…' : 'Download all photos'}</Button>}
			{note && <Notice>{note}</Notice>}
			{act.error && <Notice tone="error">{act.error}</Notice>}
			{!list.length && <p>No photos {filter === 'pending' ? 'to review' : 'yet'}.</p>}
			<ul className="photos">{list.map((x) => (
				<li key={x.photo.id} className="card">{deleted.has(x.photo.id) ? <span className="thumb-wait">Deleted</span> : <PhotoThumb admin id={x.photo.id} path={x.photo.path} />}<strong>{x.team.name}</strong><span>{x.c.title} · {x.photo.status}</span>
					<form className="actions" onSubmit={(e) => { e.preventDefault(); void review(x, 'approved', Number(new FormData(e.currentTarget).get('points'))); }}>
						<input name="points" type="number" aria-label="Points" defaultValue={x.photo.points ?? x.c.points} /><Button type="submit" tone="plain" disabled={act.busy}>Approve</Button><Button tone="danger" disabled={act.busy} onClick={() => review(x, 'rejected')}>Reject</Button>
						<Button tone="danger" disabled={act.busy} onClick={() => { if (confirm('Delete this photo for good? The points stay as they are. Copies on players’ own phones aren’t affected.')) void act.run(async () => { await api.deletePhoto(x.photo.path); setDeleted((d) => new Set(d).add(x.photo.id)); if (x.photo.status === 'pending') await review(x, 'approved', x.c.points); }); }}>Delete</Button>
					</form></li>
			))}</ul>
		</section>
	);
};

type Tab = 'places' | 'progress' | 'photos' | 'messages' | 'teams' | 'print' | 'settings';
export default function HuntPage() {
	const { id } = useParams() as { id: string };
	const base = useLoad(() => api.getHunt(id), [id]);
	const versions = useLoad(async () => base.data ? api.listVersions(base.data.hunt.route_id) : [], [base.data?.hunt.route_id]);
	const live = useLoad(async () => {
		const [teams, events, messages] = await Promise.all([api.listTeams(id), api.listEvents(id), api.listMessages(id)]);
		const ids = teams.map((t) => t.id);
		const [players, positions] = await Promise.all([api.listPlayers(ids), api.listPositions(ids)]);
		return { teams, events, messages, players, positions };
	}, [id]);
	const [tab, setTab] = useState<Tab>(() => new URLSearchParams(location.search).get('tab') === 'places' ? 'places' : 'progress');
	const [panel, setPanel] = useState<string | null>(null);
	const [planFor, setPlanFor] = useState<string | null>(null);
	const [teamName, setTeamName] = useState('');
	const [msg, setMsg] = useState('');
	const [draft, setDraft] = useState<Partial<RouteSettings>>({});
	const act = useAction();

	useEffect(() => {
		let t: ReturnType<typeof setTimeout> | undefined;
		// Batch bursts, e.g. a phone coming back online with lots to send.
		const soon = () => { clearTimeout(t); t = setTimeout(() => void live.reload(), 800); };
		const ch = adminApi.channel(`hunt-${id}`)
			.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'events', filter: `hunt_id=eq.${id}` }, soon)
			.on('postgres_changes', { event: '*', schema: 'public', table: 'team_locations' }, soon)
			.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'teams', filter: `hunt_id=eq.${id}` }, soon)
			.subscribe();
		const timer = setInterval(() => { if (document.visibilityState === 'visible') void live.reload(); }, 45_000);
		return () => { clearTimeout(t); clearInterval(timer); void adminApi.removeChannel(ch); };
	}, [id, live.reload]);

	const settings = useMemo(() => base.data && { ...base.data.pkg.settings, ...base.data.hunt.settings } as RouteSettings, [base.data]);
	const shown = useMemo(() => base.data && settings && applyPlaces(base.data.pkg, base.data.places, settings), [base.data, settings]);
	const rows = useMemo(() => {
		if (!base.data || !settings || !live.data) return [];
		const { hunt } = base.data;
		const pkg = applyPlaces(base.data.pkg, base.data.places, settings);
		const by = new Map<string, typeof live.data.events>();
		for (const e of live.data.events) by.set(e.team_id, [...(by.get(e.team_id) ?? []), e]);
		return rankTeams(live.data.teams.map((team) => ({ entry: team, state: computeTeam(pkg, settings, { startOffset: team.start_offset, huntEndedAt: hunt.ended_at, plan: team.plan }, by.get(team.id) ?? []) })), settings);
	}, [base.data, settings, live.data]);

	if (base.error) return <Notice tone="error">{base.error}</Notice>;
	if (!base.data || !settings) return <p>Loading…</p>;
	const { hunt, source, version, places } = base.data;
	const full = base.data.pkg;
	const unsettled = settle(full.stops, places, isOrdered(settings)).filter((x) => x.how === 'unsettled');
	const pkg = shown!;
	const refresh = async () => { await Promise.all([base.reload(), live.reload()]); };
	const go = (fn: () => Promise<unknown>) => act.run(async () => { await fn(); await refresh(); });
	const status = (s: 'live' | 'ended') => {
		if (s === 'ended' && !confirm('End the hunt for everyone? Answers given after now won’t count.')) return;
		void go(async () => {
			// Settle every place now, so nothing moves once teams have downloaded it.
			if (s === 'live' && full.stops.some((x) => x.choose)) await api.savePlaces(id, freeze(full.stops, places, isOrdered(settings)));
			await api.updateHunt(id, s === 'live' ? { status: 'live', started_at: hunt.started_at ?? new Date().toISOString(), ended_at: null, results: null } : { status: 'ended', ended_at: new Date().toISOString() });
		});
	};
	const results = () => rows.map((r) => ({ team_id: r.entry.id, name: r.entry.name, rank: r.rank, score: r.state.score, seconds: r.state.resultSec, percent: r.state.percent }));
	const pending = rows.reduce((n, r) => n + [...r.state.challenges.values()].reduce((m, c) => m + c.photos.filter((p) => p.status === 'pending').length, 0), 0);
	const tabs: [Tab, string][] = [['progress', 'Progress'], ['photos', `Photos${pending ? ` (${pending})` : ''}`], ['messages', 'Messages'], ['teams', 'Teams'], ['places', `Places${unsettled.length ? ` (${unsettled.length})` : ''}`], ['print', 'Print'], ['settings', 'Settings']];
	const teams = live.data?.teams ?? [];
	const personal = personalised(settings);
	const waitingPlans = personal === 'approve' ? teams.filter((t) => !t.plan).length : 0;
	const planRow = rows.find((x) => x.entry.id === planFor);
	const panelRow = rows.find((r) => r.entry.id === panel);
	const now = Date.now();
	return (
		<>
			<p className="no-print"><Link to="/admin">← Hunts</Link></p>
			<header className="row no-print"><div><h1>{hunt.name}</h1><p>{[huntDates(hunt), pkg.name, `version ${version}`].filter(Boolean).join(' · ')}</p></div>
				<span className="actions">
					{hunt.status === 'draft' && <Button tone="accent" disabled={act.busy || !teams.length || unsettled.length > 0 || !pkg.stops.length} onClick={() => status('live')}>Open the hunt</Button>}
					{hunt.status === 'live' && <Button tone="danger" disabled={act.busy} onClick={() => status('ended')}>End the hunt</Button>}
					{hunt.status === 'ended' && <><Button disabled={act.busy} onClick={() => go(() => api.updateHunt(id, { results: results() }))}>{hunt.results ? 'Update published results' : 'Publish results'}</Button><Button tone="plain" disabled={act.busy} onClick={() => status('live')}>Reopen</Button></>}
				</span></header>
			{(live.error || act.error) && <Notice tone="error">{live.error ?? act.error}</Notice>}
			{hunt.status === 'draft' && <Notice>{teams.length ? 'Teams can join now. Open the hunt so their phones download it, ideally before they lose signal.' : 'Add teams, then open the hunt.'}</Notice>}
			{unsettled.length > 0 && hunt.status === 'draft' && <Notice>{unsettled.length} {unsettled.length === 1 ? 'stop needs' : 'stops need'} a place before the hunt can open. <button type="button" className="link" onClick={() => setTab('places')}>Go to places</button></Notice>}
			{waitingPlans > 0 && hunt.status !== 'ended' && <Notice>{waitingPlans} {waitingPlans === 1 ? 'team needs its' : 'teams need their'} stops approved before they can start. <button type="button" className="link" onClick={() => setTab('teams')}>Go to teams</button></Notice>}
			{hunt.status === 'ended' && <Notice>Phones that were offline can still send what they did before the end, so wait for everyone to sync before publishing results.</Notice>}
			<div className="tabs no-print" role="tablist">{tabs.map(([t, l]) => <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{l}</button>)}</div>

			{tab === 'progress' && <section>
				{!rows.length && <p>No teams yet.</p>}
				<div className="table-wrap"><table><thead><tr>{settings.scoring !== 'none' && <th>Rank</th>}<th>Team</th><th>Now at</th><th>Done</th>{settings.scoring === 'points' && <th>Points</th>}<th>Time</th><th>Last seen</th><th /></tr></thead><tbody>
					{rows.map(({ entry: t, state: s, rank }) => {
						const ps = live.data!.players.filter((p) => p.team_id === t.id);
						const seen = ps.map((p) => p.last_seen).sort().pop();
						const at = live.data!.positions.filter((p) => p.team_id === t.id).sort((a, b) => b.at.localeCompare(a.at))[0];
						return <tr key={t.id}>{settings.scoring !== 'none' && <td>{rank}</td>}<th scope="row">{t.name}</th>
							<td>{s.finishedAt ? '🏁 Finished' : s.current ? `${s.current.stop.title}${s.current.taken === null ? ' (deciding)' : s.current.revealed ? '' : ' 🔒'}` : 'Not started'}{at && <><br /><a href={`https://www.google.com/maps/search/?api=1&query=${at.lat},${at.lng}`} target="_blank" rel="noreferrer">📍 {ago(at.at)}</a></>}</td>
							<td>{s.path.filter((p) => p.left && p.taken !== false).length}{s.totalStops ? `/${s.totalStops}` : ''}</td>{settings.scoring === 'points' && <td>{s.score}{s.percent !== null && <><br /><small>{s.percent}% of {s.possible}</small></>}</td>}
							<td>{s.resultSec !== null ? formatTime(s.resultSec) : s.startedAt && hunt.status === 'live' ? formatTime(Math.max(0, (now - Date.parse(s.startedAt)) / 1000)) : ''}</td>
							<td>{seen ? ago(seen) : 'Not joined'}</td><td><Button tone="plain" onClick={() => setPanel(t.id)} aria-label={`Help ${t.name}`}>Help</Button></td></tr>;
					})}
				</tbody></table></div>
			</section>}
			{tab === 'photos' && <Photos rows={rows.map((r) => ({ team: r.entry, state: r.state }))} huntName={hunt.name} refresh={refresh} />}
			{tab === 'messages' && <section>
				<form className="stack" onSubmit={(e) => { e.preventDefault(); void go(async () => { await api.sendMessage(id, null, msg.trim()); setMsg(''); }); }}><Text label="Message every team" area value={msg} onChange={setMsg} /><Button type="submit" disabled={!msg.trim() || msg.length > 1000 || act.busy}>Send to everyone</Button></form>
				<ul className="list">{live.data?.messages.map((m) => <li key={m.id} className="card"><small>{m.team_id ? teams.find((t) => t.id === m.team_id)?.name : 'Everyone'} · {new Date(m.created_at).toLocaleString()}</small><p>{m.body}</p></li>)}</ul>
			</section>}
			{tab === 'teams' && <section>
				<div className="card row"><span>{hunt.signup_code ? <>Teams can sign themselves up with code <code>{hunt.signup_code}</code></> : 'Only organisers can add teams.'}</span><Button tone="plain" disabled={act.busy} onClick={() => go(() => api.updateHunt(id, { signup_code: hunt.signup_code ? null : randomCode() }))}>{hunt.signup_code ? 'Turn off sign-up' : 'Let teams sign up'}</Button></div>
				<ul className="list">{teams.map((t) => <li key={t.id} className="card row">
					<input aria-label="Team name" defaultValue={t.name} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== t.name) void go(() => api.updateTeam(t.id, { name: v })); }} /><code>{t.join_code}</code><span>{live.data!.players.filter((p) => p.team_id === t.id).length} players</span>
					{settings.flow === 'rotated' && <Select label="Starts at" value={String(t.start_offset)} onChange={(v) => void go(() => api.updateTeam(t.id, { start_offset: Number(v) }))} options={pkg.stops.slice(0, settings.pinLastStop && pkg.stops.length > 1 ? -1 : undefined).map((s, i): [string, string] => [String(i), s.title])} />}
					{personal !== 'off' && <Button tone={personal === 'approve' && !t.plan ? 'accent' : 'plain'} aria-label={`Stops for ${t.name}`} onClick={() => setPlanFor(t.id)}>{personal === 'approve' && !t.plan ? 'Approve stops' : 'Stops'}</Button>}
					<Button tone="danger" onClick={() => { if (confirm(`Delete ${t.name} and all its progress?`)) void go(() => api.deleteTeam(t.id)); }}>Delete</Button>
				</li>)}</ul>
				<form className="answer" onSubmit={(e) => { e.preventDefault(); const pool = Math.max(1, pkg.stops.length - (settings.pinLastStop ? 1 : 0)); void go(async () => { await api.addTeam(id, teamName.trim(), teams.length % pool); setTeamName(''); }); }}><Text label="New team" value={teamName} onChange={setTeamName} /><Button type="submit" disabled={!teamName.trim() || act.busy}>Add team</Button></form>
			</section>}
			{tab === 'places' && <PlacesTab settings={settings} huntId={id} pkg={full} places={places} opened={hunt.status !== 'draft'} branching={settings.flow === 'branching'} onSaved={base.reload} />}
			{tab === 'print' && <Print teams={teams} source={{ ...source, stops: source.stops.flatMap((s) => { const kept = pkg.stops.find((x) => x.id === s.id); return kept ? [{ ...s, challenges: s.challenges.filter((c) => kept.challenges.some((k) => k.id === c.id)) }] : []; }) }} signup={hunt.signup_code} />}
			{tab === 'settings' && <section className="stack">
				<form className="stack" key={`${hunt.name}${hunt.starts_at}${hunt.ends_at}`} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void go(() => api.updateHunt(id, { name: String(f.get('name')).trim() || hunt.name, starts_at: fromLocal(String(f.get('from'))), ends_at: fromLocal(String(f.get('to'))) })); }}>
					<label>Hunt name <input name="name" defaultValue={hunt.name} /></label>
					<div className="grid"><label>Starts <input name="from" type="datetime-local" defaultValue={toLocal(hunt.starts_at)} /></label><label>Back by (a guide) <input name="to" type="datetime-local" defaultValue={toLocal(hunt.ends_at)} /></label></div>
					<Button type="submit" disabled={act.busy}>Save details</Button>
				</form>
				{versions.data?.[0] && versions.data[0].id !== hunt.version_id && hunt.status === 'draft' && <Notice>Version {versions.data[0].version} of the route has been published. <button type="button" className="link" onClick={() => go(() => api.updateHunt(id, { version_id: versions.data![0].id }))}>Use it for this hunt</button></Notice>}
				{hunt.status === 'ended' && <fieldset><legend>Clean up</legend><p>Deletes this hunt’s photos, locations and messages. Player names, teams, scores and results stay. Players can save their team’s photos from the app, so give them time first. You can download everything from the Photos tab.</p><Button tone="danger" disabled={act.busy} onClick={() => { if (confirm(`Delete all photos, locations and messages for ${hunt.name}? Have teams saved their photos? This can’t be undone.`)) void go(() => api.cleanHunt(id)); }}>Delete photos, locations and messages</Button></fieldset>}
				<h2>Settings for this hunt</h2>
				{hunt.status !== 'draft' && <Notice>The hunt has opened. Changes here re-score and can re-route teams.</Notice>}
				<SettingsForm value={{ ...settings, ...draft }} onChange={(p) => setDraft((d) => ({ ...d, ...p }))} />
				<Button disabled={act.busy || !Object.keys(draft).length} onClick={() => go(async () => { await api.updateHunt(id, { settings: { ...hunt.settings, ...draft } }); setDraft({}); })}>Save settings</Button>
			</section>}
			{planRow && <Modal title={`Stops for ${planRow.entry.name}`} onClose={() => setPlanFor(null)}><PlanEditor team={planRow.entry} pkg={pkg} settings={settings} started={!!planRow.state.startedAt} startPlan={planRow.state.plan} onSaved={async () => { await refresh(); setPlanFor(null); }} /></Modal>}
			{panelRow && <Modal title={panelRow.entry.name} onClose={() => setPanel(null)}><TeamPanel team={panelRow.entry} state={panelRow.state} settings={settings} players={live.data!.players.filter((p) => p.team_id === panel)} refresh={refresh} /></Modal>}
		</>
	);
}
