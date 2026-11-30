import { km, pointOf, type Point } from './distance';
import type { HuntPlaces, PlayerPackage, PlayerStop, StopLocation } from './types';

export const noPlaces = (): HuntPlaces => ({ area: null, places: {} });
const at = (l: StopLocation) => pointOf({ location: l });
const middle = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/** Where automatic choices aim for: the hunt's area, or the middle of the stops already settled. */
export const centreOf = (stops: PlayerStop[], h: HuntPlaces): Point | null => {
	if (h.area) return h.area;
	const points = stops.flatMap((s) => {
		const pick = h.places[s.id];
		if (pick === 'leave-out') return [];
		const p = s.choose ? (pick ? at(pick) : null) : pointOf(s);
		return p ? [p] : [];
	});
	return points.length ? { lat: middle(points.map((p) => p.lat)), lng: middle(points.map((p) => p.lng)) } : null;
};

/** The nearest option, or null when there's nothing to choose from. */
export const autoPlace = (s: PlayerStop, centre: Point | null): StopLocation | null => {
	const options = s.options ?? [];
	const far = (o: StopLocation) => { const p = at(o); return p && centre ? km(p, centre) : Infinity; };
	return options.length ? options.reduce((best, o) => far(o) < far(best) ? o : best) : null;
};

export interface Settled { stop: PlayerStop; place: StopLocation | null; how: 'manual' | 'auto' | 'left-out' | 'unsettled' }
/** Every stop that needs a place for this hunt, and what it currently gets. */
export const settle = (stops: PlayerStop[], h: HuntPlaces): Settled[] => {
	const centre = centreOf(stops, h);
	return stops.filter((s) => s.choose).map((stop) => {
		const pick = h.places[stop.id];
		if (pick === 'leave-out') return { stop, place: null, how: 'left-out' };
		if (pick) return { stop, place: pick, how: 'manual' };
		const auto = autoPlace(stop, centre);
		return { stop, place: auto, how: auto ? 'auto' : 'unsettled' };
	});
};

/** Fix every choice, so nothing moves once teams have the hunt. */
export const freeze = (stops: PlayerStop[], h: HuntPlaces): HuntPlaces => ({
	...h, places: { ...h.places, ...Object.fromEntries(settle(stops, h).flatMap((x) => x.place ? [[x.stop.id, x.place]] : [])) },
});

/** The route as this hunt plays it: places filled in, and left-out or unsettled stops gone. */
export const applyPlaces = (pkg: PlayerPackage, h: HuntPlaces | null | undefined): PlayerPackage => {
	const places = h ?? noPlaces();
	const out = (id?: string) => !!id && places.places[id] === 'leave-out';
	const by = new Map(settle(pkg.stops, places).map((x) => [x.stop.id, x]));
	const stops = pkg.stops.flatMap((s) => {
		if (out(s.id)) return [];
		const x = by.get(s.id);
		if (x && !x.place) return [];
		const gone = new Set((s.points ?? []).filter((p) => out(p.id)).map((p) => p.id));
		return [{
			...s,
			...(x?.place && { location: x.place }),
			points: (s.points ?? []).filter((p) => !gone.has(p.id)),
			// Challenges at a left-out point go with it
			challenges: s.challenges.filter((c) => !c.pointId || !gone.has(c.pointId)),
		}];
	});
	return { ...pkg, stops };
};
