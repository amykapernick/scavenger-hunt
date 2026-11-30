import { useState } from 'react';
import { km, pointOf, sayKm } from '../domain/distance';
import { centreOf, isOrdered, settle, type Reason } from '../domain/places';
import type { HuntPlaces, PlayerPackage, RouteSettings, StopLocation } from '../domain/types';
import { Button, Check, Notice, Select, useAction } from '../ui/kit';
import * as api from './api';
import PlaceLookup, { MapLink } from './PlaceLookup';

const why = (x: Reason | null) => !x ? '' : x.kind === 'area' ? `${sayKm(x.km)} from ${x.names[0]}` : x.kind === 'between' ? `${x.km < 0.05 ? 'on the way' : `about ${sayKm(x.km)} out of the way`} between ${x.names[0]} and ${x.names[1]}` : `${sayKm(x.km)} from ${x.names[0]}`;

export default function PlacesTab({ huntId, pkg, settings, places, opened, branching, onSaved }: { settings: RouteSettings; huntId: string; pkg: PlayerPackage; places: HuntPlaces; opened: boolean; branching: boolean; onSaved: () => Promise<void> }) {
	const act = useAction();
	const [elsewhere, setElsewhere] = useState<string | null>(null);
	const save = (p: HuntPlaces) => act.run(async () => { await api.savePlaces(huntId, p); await onSaved(); });
	const set = (id: string, v: StopLocation | 'leave-out' | null) => {
		const next = { ...places.places };
		if (v) next[id] = v; else delete next[id];
		return save({ ...places, places: next });
	};
	const settled = settle(pkg.stops, places, isOrdered(settings));
	const isOut = (id: string) => places.places[id] === 'leave-out';
	const centre = centreOf(pkg.stops, places);
	const away = (l: StopLocation | null) => { const p = l && pointOf({ location: l }); return p && centre ? ` (${sayKm(km(p, centre))} away)` : ''; };
	const same = (a: StopLocation, b: StopLocation) => a.name === b.name && a.lat === b.lat && a.lng === b.lng;
	return (
		<section className="stack">
			<p>Choose what this hunt uses. Nothing here changes the route or other hunts.</p>
			{opened && <Notice>The hunt has opened. Changes reach phones when they next sync.</Notice>}
			{act.error && <Notice tone="error">{act.error}</Notice>}
			{settled.length > 0 && <><h2>To settle</h2><p>These could be in several places, or are only ideas.</p></>}
			{settled.length > 0 && <div className="card">
				<h3>Area</h3>
				<p>{places.area ? <>Recommending places nearest <strong>{places.area.name}</strong>. <button type="button" className="link" onClick={() => save({ ...places, area: null })}>Clear</button></> : centre ? 'Recommending places to fit your other stops. Set an area to use that instead.' : 'Set an area to get recommendations.'}</p>
				<PlaceLookup query="" near={centre} onPick={(p) => save({ ...places, area: { name: p.area || p.name || 'your location', lat: p.lat, lng: p.lng } })} />
			</div>}
			{settled.map(({ stop, place, how, recommended }) => {
				const options = stop.options ?? [];
				const pick = places.places[stop.id];
				const index = pick && pick !== 'leave-out' ? options.findIndex((o) => same(o, pick)) : -1;
				const value = !pick ? 'auto' : pick === 'leave-out' ? 'leave-out' : index >= 0 ? String(index) : 'custom';
				return (
					<div key={stop.id} className="card">
						<h3>{stop.title}</h3>
						{how === 'unsettled' && <Notice>Needs a place{branching ? '' : ', or leave it out,'} before the hunt opens.</Notice>}
						<Select label={`Place for ${stop.title}`} value={value} onChange={(v) => { if (v === 'custom') setElsewhere(stop.id); else { setElsewhere(null); void set(stop.id, v === 'auto' ? null : v === 'leave-out' ? v : options[Number(v)]); } }} options={[
							['auto', recommended ? `Recommended: ${recommended.place.name}` : 'Not settled'],
							...options.map((o, i): [string, string] => [String(i), `${o.name}${o.address ? `, ${o.address}` : ''}${away(o)}`]),
							['custom', value === 'custom' && place ? `${place.name}${away(place)}` : 'Somewhere else…'],
							...(branching ? [] : [['leave-out', 'Leave it out of this hunt'] as [string, string]]),
						]} />
						{recommended && (value === 'auto' ? recommended.reason && <p>{why(recommended.reason)}</p> : value !== 'leave-out' && index >= 0 && !same(options[index], recommended.place) && <p>Recommended instead: {recommended.place.name}{recommended.reason && `, ${why(recommended.reason)}`}. <button type="button" className="link" onClick={() => set(stop.id, null)}>Use it</button></p>)}
						{place && <MapLink lat={place.lat} lng={place.lng} />}
						{(elsewhere === stop.id || value === 'custom') && <PlaceLookup query={stop.title} near={centre} onPick={(p) => { setElsewhere(null); void set(stop.id, { name: p.name || stop.title, address: p.address || undefined, lat: p.lat, lng: p.lng }); }} />}
						{elsewhere === stop.id && <Button tone="plain" onClick={() => setElsewhere(null)}>Cancel</Button>}
					</div>
				);
			})}
			<h2>Stops in this hunt</h2>
			{branching && <p>Branching routes need all their stops.</p>}
			<ul className="list">{pkg.stops.map((s) => (
				<li key={s.id} className="card inset">
					<Check label={s.title} checked={!isOut(s.id)} onChange={(on) => { if (!branching) void set(s.id, on ? null : 'leave-out'); }} />
					{!isOut(s.id) && (s.points ?? []).length > 0 && <div className="points">{s.points.map((p) => {
						const n = s.challenges.filter((c) => c.pointId === p.id).length;
						return <Check key={p.id} label={`${p.name || 'Unnamed point'}${n ? ` (${n} ${n === 1 ? 'challenge' : 'challenges'})` : ''}`} checked={!isOut(p.id!)} onChange={(on) => { if (!branching) void set(p.id!, on ? null : 'leave-out'); }} />;
					})}</div>}
				</li>
			))}</ul>
		</section>
	);
}
