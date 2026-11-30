import { useState } from 'react';
import { Button, Notice, Text, useAction } from '../ui/kit';

export interface Place { name: string; address: string; area: string; lat: number; lng: number }
interface Hit { name?: string; lat: string; lon: string; display_name: string; address?: Record<string, string> }

const first = (a: Record<string, string>, ...keys: string[]) => keys.map((k) => a[k]).find(Boolean) ?? '';
const toPlace = (h: Hit): Place => {
	const a = h.address ?? {};
	const area = first(a, 'suburb', 'town', 'village', 'island', 'city_district', 'neighbourhood', 'city', 'municipality');
	return { name: h.name ?? '', area, address: [[a.house_number, a.road].filter(Boolean).join(' '), area].filter(Boolean).join(', '), lat: Number(h.lat), lng: Number(h.lon) };
};

/**
 * OpenStreetMap's free search. Only on a button press, as its rules don't allow searching on
 * every key. `near` leans towards places by the ones already saved.
 */
export const findPlaces = async (q: string, near?: { lat: number; lng: number } | null) => {
	const u = new URL('https://nominatim.openstreetmap.org/search');
	u.search = new URLSearchParams({ q, format: 'jsonv2', limit: '6', addressdetails: '1', ...(near && { viewbox: [near.lng - 1, near.lat + 1, near.lng + 1, near.lat - 1].join(',') }) }).toString();
	const res = await fetch(u, { credentials: 'omit' });
	if (!res.ok) throw new Error(res.status === 429 ? 'Too many searches. Wait a moment and try again.' : 'The address search isn’t working right now.');
	return (await res.json() as Hit[]).map((h) => ({ place: toPlace(h), label: h.display_name }));
};

export default function PlaceLookup({ query, near, onPick, label = 'Find the place' }: { label?: string; query: string; near?: { lat: number; lng: number } | null; onPick: (p: Place) => void }) {
	const [text, setText] = useState('');
	const [hits, setHits] = useState<Awaited<ReturnType<typeof findPlaces>> | null>(null);
	const { busy, error, run } = useAction();
	const q = (text || query).trim();
	// Not a form: this sits inside other forms
	return (
		<div className="lookup">
			<div className="answer">
				<Text label={label} value={text} onChange={setText} placeholder={query || 'Name or address'} />
				<Button tone="plain" disabled={busy || !q} onClick={() => run(async () => setHits(await findPlaces(q, near)))}>{busy ? 'Searching…' : 'Search'}</Button>
				<Button tone="plain" disabled={busy} onClick={() => run(async () => {
					const pos = await new Promise<GeolocationPosition>((ok, no) => navigator.geolocation.getCurrentPosition(ok, () => no(new Error('Couldn’t get your location. Check it’s allowed for this site.')), { enableHighAccuracy: true, timeout: 15_000 }));
					onPick({ name: '', address: '', area: '', lat: Math.round(pos.coords.latitude * 1e6) / 1e6, lng: Math.round(pos.coords.longitude * 1e6) / 1e6 });
				})}>I’m there now</Button>
			</div>
			{error && <Notice tone="error">{error}</Notice>}
			{hits && !hits.length && <p>Nothing found. Try the street address, or a shorter name.</p>}
			{hits && hits.length > 0 && <ul className="list">{hits.map((h) => <li key={h.label}><button type="button" className="link hit" onClick={() => { onPick(h.place); setHits(null); setText(''); }}>{h.label}</button></li>)}</ul>}
			{hits && <small>Search by <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a></small>}
		</div>
	);
}
export const MapLink = ({ lat, lng }: { lat?: number | null; lng?: number | null }) => lat != null && lng != null
	? <a href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`} target="_blank" rel="noreferrer">Check on a map</a> : null;
