import { useState } from 'react';
import { Button, Check, Modal, Notice, Num, Select, Text, useAction } from '../ui/kit';
import * as api from './api';
import OptionList from './OptionList';
import PlaceLookup, { MapLink } from './PlaceLookup';
import { useLoad } from './useLoad';

export default function LocationsPage() {
	const { data, error, reload } = useLoad(api.listLocations, []);
	const [edit, setEdit] = useState<Partial<api.LocationRow> | null>(null);
	const [tags, setTags] = useState('');
	const [q, setQ] = useState('');
	const [tag, setTag] = useState('');
	const [note, setNote] = useState('');
	const act = useAction();
	const open = (l: Partial<api.LocationRow>) => { setEdit(l); setTags((l.tags ?? []).join(', ')); };
	const allTags = [...new Set(data?.flatMap((l) => l.tags) ?? [])].sort();
	const placed = data?.filter((l) => l.lat !== null && l.lng !== null) ?? [];
	const mid = (f: (l: api.LocationRow) => number) => placed.map(f).sort((a, b) => a - b)[Math.floor(placed.length / 2)];
	const near = placed.length ? { lat: mid((l) => l.lat!), lng: mid((l) => l.lng!) } : null;
	const [todo, setTodo] = useState(false);
	const needsLook = (l: api.LocationRow) => (!l.choose && (l.lat === null || l.lng === null)) || /^check/i.test(l.notes);
	const list = data?.filter((l) => (!todo || needsLook(l)) && (!tag || l.tags.includes(tag)) && `${l.name} ${l.address} ${l.region} ${l.notes}`.toLowerCase().includes(q.toLowerCase())) ?? [];
	return (
		<>
			<header className="row"><h1>Locations</h1><span className="actions"><Button onClick={() => open({ name: '', address: '', notes: '', lat: null, lng: null, tags: [], region: '', duration_min: null, choose: false, options: [], points: [] })}>Add a location</Button>
				<label className="btn btn-plain">Import<input type="file" accept=".json,application/json" className="visually-hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void act.run(async () => { setNote(`Added ${await api.importLocations(JSON.parse(await f.text()))} locations.`); await reload(); }); e.target.value = ''; }} /></label></span></header>
			<p>Places you can drop into any route.</p>
			{(error || act.error) && <Notice tone="error">{error ?? act.error}</Notice>}
			{note && <Notice tone="good">{note}</Notice>}
			<div className="grid"><Text label="Search" value={q} onChange={setQ} /><Select label="Tag" value={tag} onChange={setTag} options={[['', 'All'], ...allTags.map((t): [string, string] => [t, t])]} /></div>
			<Check label="Only ones to add a location to or check" checked={todo} onChange={setTodo} />
			<p>{list.length} location{list.length === 1 ? '' : 's'}</p>
			<ul className="list">{list.map((l) => <li key={l.id} className="card row"><span><strong>{l.name}</strong> {l.tags.map((t) => <span key={t} className="chip">{t}</span>)}<br /><small>{[l.region, l.address, l.duration_min && `${l.duration_min} min`, l.choose ? (l.options.length ? `${l.options.length} possible places` : 'Idea') : l.lat === null && 'No coordinates', l.points.length > 0 && `${l.points.length} points`].filter(Boolean).join(' · ')}{/^check/i.test(l.notes) && <><br />⚠ {l.notes}</>}</small></span><Button tone="plain" onClick={() => open(l)} aria-label={`Edit ${l.name}`}>Edit</Button></li>)}</ul>
			{edit && (
				<Modal title={edit.id ? 'Edit location' : 'Add a location'} onClose={() => setEdit(null)}>
					<form className="stack" onSubmit={(e) => { e.preventDefault(); void act.run(async () => { await api.saveLocation({ ...edit, tags: tags.split(',').map((t) => t.trim()).filter(Boolean) }); setEdit(null); await reload(); }); }}>
						<Text label="Name" required value={edit.name ?? ''} onChange={(name) => setEdit({ ...edit, name })} />
						<Check label="An idea, or could be in several places" help="Settled for each hunt." checked={!!edit.choose} onChange={(choose) => setEdit({ ...edit, choose })} />
						{edit.choose && <OptionList kind="options" locations={data ?? []} value={edit.options ?? []} onChange={(options) => setEdit({ ...edit, options })} query={edit.name ?? ''} near={near} />}
						{!edit.choose && <><PlaceLookup query={edit.name ?? ''} near={near} onPick={(p) => setEdit({ ...edit, name: edit.name || p.name, address: p.address || edit.address, region: p.area || edit.region, lat: p.lat, lng: p.lng })} />
						<Text label="Address" value={edit.address ?? ''} onChange={(address) => setEdit({ ...edit, address })} />
						<div className="grid"><Num label="Latitude" step="any" value={edit.lat ?? null} onChange={(lat) => setEdit({ ...edit, lat })} /><Num label="Longitude" step="any" value={edit.lng ?? null} onChange={(lng) => setEdit({ ...edit, lng })} /></div>
						<MapLink lat={edit.lat} lng={edit.lng} />
						<OptionList kind="points" value={edit.points ?? []} onChange={(points) => setEdit({ ...edit, points })} query={edit.name ?? ''} near={edit.lat != null && edit.lng != null ? { lat: edit.lat, lng: edit.lng } : near} /></>}
						<div className="grid"><Text label="Area" help="Filled in by the search" value={edit.region ?? ''} onChange={(region) => setEdit({ ...edit, region })} /><Num label="Minutes there" min={1} value={edit.duration_min ?? null} onChange={(v) => setEdit({ ...edit, duration_min: v && Math.round(v) })} /></div>
						<Text label="Tags" help="Interests and needs it suits, separated with commas. Use the same words as your routes, e.g. Food, Child friendly" value={tags} onChange={setTags} />
						<Text label="Notes (organisers only)" area value={edit.notes ?? ''} onChange={(notes) => setEdit({ ...edit, notes })} />
						{act.error && <Notice tone="error">{act.error}</Notice>}
						<div className="actions"><Button type="submit" disabled={act.busy}>Save</Button>{edit.id && <Button tone="danger" onClick={() => { if (confirm(`Delete ${edit.name}? Routes already using it keep their copy.`)) void act.run(async () => { await api.deleteLocation(edit.id!); setEdit(null); await reload(); }); }}>Delete</Button>}</div>
					</form>
				</Modal>
			)}
		</>
	);
}
