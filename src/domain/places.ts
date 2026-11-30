import { km, pointOf, type Point } from './distance';
import { personalised } from './plan';
import type { HuntPlaces, PlayerPackage, PlayerStop, RouteSettings, StopLocation } from './types';

export const noPlaces = (): HuntPlaces => ({ area: null, places: {} });
const at = (l: StopLocation) => pointOf({ location: l });
const middle = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/** Roughly where the hunt is, to lean place searches that way. */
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

export interface Reason { kind: 'area' | 'between' | 'near'; names: string[]; km: number }
export interface Recommendation { place: StopLocation; reason: Reason | null }
export interface Settled { stop: PlayerStop; place: StopLocation | null; how: 'manual' | 'auto' | 'left-out' | 'unsettled'; recommended: Recommendation | null }

/** Teams go through the stops in the route's own order, so what's before and after matters. */
export const isOrdered = (s: RouteSettings) => s.flow === 'fixed' && personalised(s) === 'off';

/**
 * Which of a stop's own options suits this hunt best: nearest the hunt's area if there is one,
 * otherwise least out of the way, or closest to the stops around it.
 */
const recommend = (s: PlayerStop, area: HuntPlaces['area'], others: { name: string; point: Point; before: boolean }[], ordered: boolean): Recommendation | null => {
	const options = s.options ?? [];
	if (!options.length) return null;
	const before = others.filter((o) => o.before).pop();
	const after = others.find((o) => !o.before);
	const judge = (o: StopLocation): { cost: number; reason: Reason | null } => {
		const p = at(o);
		if (!p) return { cost: Infinity, reason: null };
		if (area) return { cost: km(p, area), reason: { kind: 'area', names: [area.name], km: km(p, area) } };
		if (ordered && before && after) {
			const extra = Math.max(0, km(before.point, p) + km(p, after.point) - km(before.point, after.point));
			return { cost: extra, reason: { kind: 'between', names: [before.name, after.name], km: extra } };
		}
		const list = ordered && (before ?? after) ? [(before ?? after)!] : others;
		const near = list.map((x) => ({ name: x.name, d: km(p, x.point) })).sort((a, b) => a.d - b.d).slice(0, 3);
		if (!near.length) return { cost: Infinity, reason: null };
		return { cost: near.reduce((n, x) => n + x.d, 0) / near.length, reason: { kind: 'near', names: [near[0].name], km: near[0].d } };
	};
	return options.map((place) => ({ place, ...judge(place) })).reduce((best, o) => o.cost < best.cost ? o : best);
};

/** Every stop that needs a place for this hunt, what it currently gets, and what's recommended. */
export const settle = (stops: PlayerStop[], h: HuntPlaces, ordered = false): Settled[] => {
	const known = new Map<string, Point>();
	const out = (s: PlayerStop) => h.places[s.id] === 'leave-out';
	for (const s of stops) {
		const pick = h.places[s.id];
		const p = out(s) ? null : s.choose ? (pick && pick !== 'leave-out' ? at(pick) : null) : pointOf(s);
		if (p) known.set(s.id, p);
	}
	return stops.flatMap((stop, i): Settled[] => {
		if (!stop.choose) return [];
		const others = stops.flatMap((s, j) => s !== stop && known.has(s.id) ? [{ name: s.title, point: known.get(s.id)!, before: j < i }] : []);
		const recommended = recommend(stop, h.area, others, ordered);
		const pick = h.places[stop.id];
		if (pick === 'leave-out') return [{ stop, place: null, how: 'left-out', recommended }];
		if (pick) return [{ stop, place: pick, how: 'manual', recommended }];
		// Later choices take this one into account
		const p = recommended && at(recommended.place);
		if (p) known.set(stop.id, p);
		return [{ stop, place: recommended?.place ?? null, how: recommended ? 'auto' : 'unsettled', recommended }];
	});
};

/** Fix every choice, so nothing moves once teams have the hunt. */
export const freeze = (stops: PlayerStop[], h: HuntPlaces, ordered = false): HuntPlaces => ({
	...h, places: { ...h.places, ...Object.fromEntries(settle(stops, h, ordered).flatMap((x) => x.place ? [[x.stop.id, x.place]] : [])) },
});

/** The route as this hunt plays it: places filled in, and left-out or unsettled stops gone. */
export const applyPlaces = (pkg: PlayerPackage, h: HuntPlaces | null | undefined, settings = pkg.settings): PlayerPackage => {
	const places = h ?? noPlaces();
	const out = (id?: string) => !!id && places.places[id] === 'leave-out';
	const by = new Map(settle(pkg.stops, places, isOrdered(settings)).map((x) => [x.stop.id, x]));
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
