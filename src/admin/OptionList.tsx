import { uid } from '../domain/factory';
import type { StopLocation } from '../domain/types';
import { Button, Select, Text } from '../ui/kit';
import type { LocationRow } from './api';
import PlaceLookup, { MapLink } from './PlaceLookup';

interface Props { kind: 'options' | 'points'; value: StopLocation[]; onChange: (v: StopLocation[]) => void; query: string; near?: { lat: number; lng: number } | null; locations?: LocationRow[] }
const WORDS = {
	options: { legend: 'Where it could be', help: 'Each hunt uses one: the nearest to its area, or the one you choose. Leave empty if it’s only an idea.' },
	points: { legend: 'Points here', help: 'Different spots that are all part of this place, such as a lookout and a fountain. Challenges can be set at one of them.' },
};

/** Places a stop could be, or points within one. */
export default function OptionList({ kind, value, onChange, query, near, locations = [] }: Props) {
	const set = (i: number, patch: Partial<StopLocation>) => onChange(value.map((o, j) => j === i ? { ...o, ...patch } : o));
	const add = (l: StopLocation) => onChange([...value, { ...l, id: uid() }]);
	const label = kind === 'options' ? 'Place' : 'Point';
	const saved = locations.filter((l) => !l.choose && l.lat !== null && l.name !== query);
	const body = (
		<>
			<p>{WORDS[kind].help}</p>
			{value.map((o, i) => (
				<div key={o.id ?? i} className="row"><Text label={`${label} ${i + 1}`} value={o.name} onChange={(name) => set(i, { name })} /><small>{o.address || (o.lat == null ? 'No coordinates' : '')} <MapLink lat={o.lat} lng={o.lng} /></small><input className="tags" aria-label={`Tags for ${label.toLowerCase()} ${i + 1}`} placeholder="Tags, separated with commas" defaultValue={(o.tags ?? []).join(', ')} onBlur={(e) => { const tags = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); if (tags.join() !== (o.tags ?? []).join()) set(i, { tags: tags.length ? tags : undefined }); }} /><Button tone="plain" aria-label={`Remove ${label.toLowerCase()} ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>✕</Button></div>
			))}
			<PlaceLookup label={kind === 'points' ? 'Find a point' : 'Find a place it could be'} query={query} near={near} onPick={(p) => add({ name: p.name || query || `New ${label.toLowerCase()}`, address: p.address || undefined, lat: p.lat, lng: p.lng })} />
			<div className="row">
				{saved.length > 0 && <Select label="Or use a saved location" value="" onChange={(id) => { const l = saved.find((x) => x.id === id); if (l) add({ name: l.name, address: l.address || undefined, lat: l.lat, lng: l.lng }); }} options={[['', 'Choose…'], ...saved.map((l): [string, string] => [l.id, l.name])]} />}
				<Button tone="plain" onClick={() => add({ name: '', lat: null, lng: null })}>Add without a map pin</Button>
			</div>
		</>
	);
	// Most places have no separate points, so keep that out of the way
	return kind === 'points'
		? <details className="card inset" open={value.length > 0 || undefined}><summary>{WORDS.points.legend}{value.length > 0 && ` (${value.length})`}</summary><div className="stack">{body}</div></details>
		: <fieldset><legend>{WORDS.options.legend}</legend>{body}</fieldset>;
}
