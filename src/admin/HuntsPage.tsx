import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button, Check, Modal, Notice, Select, Text, useAction } from '../ui/kit';
import * as api from './api';
import { useLoad } from './useLoad';

export const huntDates = (h: { starts_at: string | null; ends_at: string | null }) => {
	const day = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
	const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
	const full = (d: Date) => `${day(d)}, ${time(d)}`;
	if (!h.starts_at) return h.ends_at ? `Back by ${full(new Date(h.ends_at))}` : '';
	const a = new Date(h.starts_at);
	if (!h.ends_at) return full(a);
	const b = new Date(h.ends_at);
	return day(a) === day(b) ? `${full(a)} to ${time(b)}` : `${full(a)} to ${full(b)}`;
};
/** For datetime-local inputs, which are in the organiser's own time zone. */
export const toLocal = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
export const fromLocal = (v: string) => v ? new Date(v).toISOString() : null;
const STATUS = { draft: 'Not open', live: 'Live', ended: 'Ended' };

const NewHunt = ({ onClose }: { onClose: () => void }) => {
	const routes = useLoad(api.listRoutes, []);
	const [routeId, setRouteId] = useState('');
	const [name, setName] = useState('');
	const [from, setFrom] = useState('');
	const [to, setTo] = useState('');
	const versions = useLoad(async () => routeId ? api.listVersions(routeId) : [], [routeId]);
	const act = useAction();
	const go = useNavigate();
	const latest = versions.data?.find((v) => v.route_id === routeId);
	return (
		<Modal title="New hunt" onClose={onClose}>
			<form className="stack" onSubmit={(e) => { e.preventDefault(); if (latest) void act.run(async () => go(`/admin/hunts/${await api.createHunt({ name: name.trim(), route_id: routeId, version_id: latest.id, starts_at: fromLocal(from), ends_at: fromLocal(to), settings: {} })}?tab=places`)); }}>
				<Select label="Route" value={routeId} onChange={setRouteId} options={[['', 'Choose a route…'], ...(routes.data ?? []).filter((r) => !r.archived_at).map((r): [string, string] => [r.id, r.name])]} />
				{routeId && versions.data && !latest && <Notice>This route hasn’t been published yet. <Link to={`/admin/routes/${routeId}`}>Open it to publish</Link></Notice>}
				<Text label="Hunt name" value={name} onChange={setName} required placeholder="Around Perth, Nov 2026" />
				<div className="grid"><Text label="Starts" type="datetime-local" value={from} onChange={setFrom} help="Teams see nothing before this" /><Text label="Back by" type="datetime-local" value={to} onChange={setTo} help="A guide. Nobody is cut off" /></div>
				{act.error && <Notice tone="error">{act.error}</Notice>}
				<Button type="submit" disabled={!latest || !name.trim() || act.busy || (!!from && !!to && to <= from)}>Create hunt</Button>
			</form>
		</Modal>
	);
};

export default function HuntsPage() {
	const { data, error, reload } = useLoad(api.listHunts, []);
	const [adding, setAdding] = useState(false);
	const [copy, setCopy] = useState<api.HuntRow | null>(null);
	const [archived, setArchived] = useState(false);
	const act = useAction();
	const go = useNavigate();
	const list = data?.filter((h) => archived || !h.archived_at) ?? [];
	const duplicate = (teams: boolean) => act.run(async () => go(`/admin/hunts/${await api.duplicateHunt(copy!, teams)}`));
	return (
		<>
			<header className="row"><h1>Hunts</h1><Button onClick={() => setAdding(true)}>New hunt</Button></header>
			<p>A hunt is one playing of a route, with its own dates, teams and results.</p>
			{(error || act.error) && <Notice tone="error">{error ?? act.error}</Notice>}
			<ul className="list">{list.map((h) => (
				<li key={h.id} className="card row">
					<span><Link to={`/admin/hunts/${h.id}`}><strong>{h.name}</strong></Link> <span className={`chip ${h.status === 'live' ? 'chip-accent' : ''}`}>{STATUS[h.status]}</span><br /><small>{[h.routes.name, huntDates(h)].filter(Boolean).join(' · ')}</small></span>
					<span className="actions"><Button tone="plain" onClick={() => setCopy(h)}>Duplicate</Button><Button tone="plain" onClick={() => act.run(async () => { await api.updateHunt(h.id, { archived_at: h.archived_at ? null : new Date().toISOString() }); await reload(); })}>{h.archived_at ? 'Restore' : 'Archive'}</Button></span>
				</li>
			))}</ul>
			{data && !list.length && <p>No hunts yet. Publish a route, then create a hunt from it.</p>}
			<Check label="Show archived hunts" checked={archived} onChange={setArchived} />
			{adding && <NewHunt onClose={() => setAdding(false)} />}
			{copy && <Modal title={`Duplicate ${copy.name}`} onClose={() => setCopy(null)}><p>Progress, players and results aren’t copied.</p><div className="actions"><Button disabled={act.busy} onClick={() => duplicate(true)}>With the same team names</Button><Button tone="plain" disabled={act.busy} onClick={() => duplicate(false)}>Without teams</Button></div></Modal>}
		</>
	);
}
