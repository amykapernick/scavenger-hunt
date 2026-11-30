import type { StopLocation } from '../domain/types';
import { Button, Text } from '../ui/kit';
import PlaceLookup, { MapLink } from './PlaceLookup';

/** The places a stop could be. Empty means it's only an idea so far. */
export default function OptionList({ value, onChange, query, near }: { value: StopLocation[]; onChange: (v: StopLocation[]) => void; query: string; near?: { lat: number; lng: number } | null }) {
	const set = (i: number, patch: Partial<StopLocation>) => onChange(value.map((o, j) => j === i ? { ...o, ...patch } : o));
	return (
		<fieldset>
			<legend>Where it could be</legend>
			<p>Each hunt uses the one nearest its area, or you choose. Leave empty if it’s only an idea.</p>
			{value.map((o, i) => (
				<div key={i} className="row"><Text label={`Place ${i + 1}`} value={o.name} onChange={(name) => set(i, { name })} /><small>{o.address || (o.lat == null ? 'No coordinates' : '')} <MapLink lat={o.lat} lng={o.lng} /></small><Button tone="plain" aria-label={`Remove place ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>✕</Button></div>
			))}
			<PlaceLookup query={query} near={near} onPick={(p) => onChange([...value, { name: p.name || query || 'New place', address: p.address || undefined, lat: p.lat, lng: p.lng }])} />
		</fieldset>
	);
}
