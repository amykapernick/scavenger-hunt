import { useState } from 'react';
import { newStop, uid } from '../domain/factory';
import { knownTags } from '../domain/plan';
import type { RouteContent, Stop, StopLocation } from '../domain/types';
import { Button, Modal, Select, Text } from '../ui/kit';
import type { LocationRow } from './api';

/** Everything a saved location knows, put onto a stop. */
export const fromLocation = (l: LocationRow, s: Stop, route: RouteContent): Stop => ({
	...s, title: s.title || l.name, durationMin: l.duration_min ?? s.durationMin, choose: l.choose, options: l.options,
	points: l.points.map((p) => ({ ...p, id: uid() })),
	// Points have new ids, so anything tied to the old ones is loosened
	challenges: s.challenges.map(({ pointId: _p, ...c }) => c as Stop['challenges'][number]),
	location: l.choose ? { name: l.name } : { name: l.name, address: l.address || undefined, lat: l.lat, lng: l.lng },
	interests: [...new Set([...s.interests, ...knownTags(l.tags, route.interests)])], needs: [...new Set([...s.needs, ...knownTags(l.tags, route.needs)])],
});
/** Just one of a location's places or points, as a stop of its own. Needs come only from its own tags, as they can differ. */
export const fromPart = (l: LocationRow, part: StopLocation, route: RouteContent): Stop => ({
	...newStop(), title: part.name, location: { name: part.name, address: part.address, lat: part.lat, lng: part.lng }, interests: knownTags(part.tags ?? l.tags, route.interests), needs: knownTags(part.tags ?? [], route.needs),
});

export default function AddFromLocations({ route, locations, onAdd, onClose }: { route: RouteContent; locations: LocationRow[]; onAdd: (s: Stop[]) => void; onClose: () => void }) {
	const [picked, setPicked] = useState(new Set<string>());
	const [q, setQ] = useState('');
	const [tag, setTag] = useState('');
	const [area, setArea] = useState('');
	const uniq = (list: string[]) => [...new Set(list.filter(Boolean))].sort();
	const parts = (l: LocationRow) => [...l.options, ...l.points];
	const shown = locations.filter((l) => (!tag || l.tags.includes(tag)) && (!area || l.region === area) && [l.name, ...parts(l).map((p) => p.name)].join(' ').toLowerCase().includes(q.toLowerCase()));
	const used = (name: string) => route.stops.some((s) => s.location.name === name);
	const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (!n.delete(id)) n.add(id); return n; });
	const key = (l: LocationRow, i: number) => `${l.id}:${i}`;
	const stops = () => locations.flatMap((l) => [...(picked.has(l.id) ? [fromLocation(l, newStop(), route)] : []), ...parts(l).flatMap((p, i) => picked.has(key(l, i)) ? [fromPart(l, p, route)] : [])]);
	const about = (l: LocationRow) => [l.region, l.choose ? (l.options.length ? `${l.options.length} possible places` : 'idea') : l.lat == null && 'no coordinates', l.points.length && `${l.points.length} points`, used(l.name) && 'already a stop'].filter(Boolean).join(' · ');
	return (
		<Modal title="Add stops from your locations" onClose={onClose}>
			<div className="grid"><Text label="Search" value={q} onChange={setQ} />
				<Select label="Tag" value={tag} onChange={setTag} options={[['', 'All'], ...uniq(locations.flatMap((l) => l.tags)).map((t): [string, string] => [t, t])]} />
				<Select label="Area" value={area} onChange={setArea} options={[['', 'All'], ...uniq(locations.map((l) => l.region)).map((t): [string, string] => [t, t])]} /></div>
			<fieldset className="choices picker"><legend>Locations</legend>{shown.map((l) => (
				<div key={l.id}>
					<label className="row"><input type="checkbox" checked={picked.has(l.id)} onChange={() => toggle(l.id)} /><span>{l.name} <small>{about(l)}</small></span></label>
					{parts(l).map((p, i) => <label key={key(l, i)} className="row part"><input type="checkbox" checked={picked.has(key(l, i))} onChange={() => toggle(key(l, i))} /><span>Just {p.name || 'unnamed'} <small>{[p.address, used(p.name) && 'already a stop'].filter(Boolean).join(' · ')}</small></span></label>)}
				</div>
			))}</fieldset>
			<div className="actions">
				<Button disabled={!picked.size} onClick={() => { onAdd(stops()); onClose(); }}>Add {picked.size || ''} {picked.size === 1 ? 'stop' : 'stops'}</Button>
				<Button tone="plain" onClick={() => setPicked(new Set([...picked, ...shown.filter((l) => !used(l.name)).map((l) => l.id)]))}>Select all shown</Button>
			</div>
		</Modal>
	);
}
