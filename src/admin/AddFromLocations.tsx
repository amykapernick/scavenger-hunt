import { useState } from 'react';
import { newStop } from '../domain/factory';
import { knownTags } from '../domain/plan';
import type { RouteContent, Stop } from '../domain/types';
import { Button, Modal, Select, Text } from '../ui/kit';
import type { LocationRow } from './api';

/** Everything a saved location knows, put onto a stop. */
export const fromLocation = (l: LocationRow, s: Stop, route: RouteContent): Stop => ({
	...s, title: s.title || l.name, durationMin: l.duration_min ?? s.durationMin,
	choose: l.choose, options: l.options,
	location: l.choose ? { name: l.name } : { name: l.name, address: l.address || undefined, lat: l.lat, lng: l.lng },
	interests: [...new Set([...s.interests, ...knownTags(l.tags, route.interests)])], needs: [...new Set([...s.needs, ...knownTags(l.tags, route.needs)])],
});

export default function AddFromLocations({ route, locations, onAdd, onClose }: { route: RouteContent; locations: LocationRow[]; onAdd: (s: Stop[]) => void; onClose: () => void }) {
	const [picked, setPicked] = useState(new Set<string>());
	const [q, setQ] = useState('');
	const [tag, setTag] = useState('');
	const [area, setArea] = useState('');
	const uniq = (list: string[]) => [...new Set(list.filter(Boolean))].sort();
	const shown = locations.filter((l) => (!tag || l.tags.includes(tag)) && (!area || l.region === area) && l.name.toLowerCase().includes(q.toLowerCase()));
	const used = (l: LocationRow) => route.stops.some((s) => s.location.name === l.name);
	const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (!n.delete(id)) n.add(id); return n; });
	return (
		<Modal title="Add stops from your locations" onClose={onClose}>
			<div className="grid"><Text label="Search" value={q} onChange={setQ} />
				<Select label="Tag" value={tag} onChange={setTag} options={[['', 'All'], ...uniq(locations.flatMap((l) => l.tags)).map((t): [string, string] => [t, t])]} />
				<Select label="Area" value={area} onChange={setArea} options={[['', 'All'], ...uniq(locations.map((l) => l.region)).map((t): [string, string] => [t, t])]} /></div>
			<fieldset className="choices picker"><legend>Locations</legend>{shown.map((l) => (
				<label key={l.id} className="row"><input type="checkbox" checked={picked.has(l.id)} onChange={() => toggle(l.id)} /><span>{l.name} <small>{[l.region, used(l) && 'already a stop', l.choose ? (l.options.length ? `${l.options.length} possible places` : 'idea') : l.lat == null && 'no coordinates'].filter(Boolean).join(' · ')}</small></span></label>
			))}</fieldset>
			<div className="actions">
				<Button disabled={!picked.size} onClick={() => { onAdd(locations.filter((l) => picked.has(l.id)).map((l) => fromLocation(l, newStop(), route))); onClose(); }}>Add {picked.size || ''} {picked.size === 1 ? 'stop' : 'stops'}</Button>
				<Button tone="plain" onClick={() => setPicked(new Set([...picked, ...shown.filter((l) => !used(l)).map((l) => l.id)]))}>Select all shown</Button>
			</div>
		</Modal>
	);
}
