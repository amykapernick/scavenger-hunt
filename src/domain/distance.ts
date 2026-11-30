export interface Point { lat: number; lng: number }
interface Spot { lat?: number | null; lng?: number | null }
interface Placed { location: Spot; points?: Spot[] }

const spot = (s: Spot): Point | null => typeof s.lat === 'number' && typeof s.lng === 'number' ? { lat: s.lat, lng: s.lng } : null;
/** A stop's own pin, or its first point that has one. */
export const pointOf = (s: Placed): Point | null => spot(s.location) ?? s.points?.map(spot).find((p) => !!p) ?? null;

/** Straight line, so a little short of the real journey. */
export const km = (a: Point, b: Point) => {
	const rad = Math.PI / 180;
	const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
	return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
};
export const sayKm = (n: number) => n < 1 ? `${Math.max(50, Math.round(n * 20) * 50)} m` : `${n < 10 ? Math.round(n * 10) / 10 : Math.round(n)} km`;

/** Total along a list, missing out anything without coordinates. */
export const totalKm = (stops: Placed[]) => {
	const points = stops.map(pointOf).filter((p): p is Point => !!p);
	return points.slice(1).reduce((n, p, i) => n + km(points[i], p), 0);
};

/**
 * A short way round: nearest next stop from several starts, then uncrossing. Not always the
 * very shortest, but close. `loop` counts the way back, for teams starting part way round.
 * Stops with no coordinates keep their order at the end.
 */
export const shortOrder = <T extends Placed>(stops: T[], ends: { from?: Point | null; to?: Point | null; loop?: boolean } = {}): T[] => {
	const placed = stops.filter(pointOf);
	const rest = stops.filter((s) => !pointOf(s));
	if (placed.length < 2) return [...placed, ...rest];
	const pts = placed.map((s) => pointOf(s)!);
	const dist = pts.map((a) => pts.map((b) => km(a, b)));
	const fromKm = pts.map((p) => ends.from ? km(ends.from, p) : 0);
	const toKm = pts.map((p) => ends.to ? km(p, ends.to) : 0);
	const cost = (o: number[]) => fromKm[o[0]] + o.slice(1).reduce((n, x, i) => n + dist[o[i]][x], 0) + toKm[o[o.length - 1]] + (ends.loop ? dist[o[o.length - 1]][o[0]] : 0);

	let best: number[] = [];
	let bestCost = Infinity;
	for (let start = 0; start < Math.min(pts.length, 12); start++) {
		let order = [start];
		const left = new Set(pts.keys());
		left.delete(start);
		while (left.size) {
			const here = order[order.length - 1];
			const next = [...left].reduce((a, b) => dist[here][b] < dist[here][a] ? b : a);
			order.push(next);
			left.delete(next);
		}
		let c = cost(order);
		for (let improved = true, rounds = 0; improved && rounds < 30; rounds++) {
			improved = false;
			for (let i = 0; i < order.length - 1; i++) for (let j = i + 1; j < order.length; j++) {
				const tried = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
				const t = cost(tried);
				if (t < c - 1e-9) { order = tried; c = t; improved = true; }
			}
		}
		if (c < bestCost - 1e-9) { best = order; bestCost = c; }
	}
	return [...best.map((i) => placed[i]), ...rest];
};
