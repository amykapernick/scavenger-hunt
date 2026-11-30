import { km, pointOf, sayKm, shortOrder, type Point } from './distance';
import type { Plan, PlanStop, PlayerPackage, PlayerStop, RouteSettings } from './types';

export interface TeamChoices {
	/** Interest to how many players picked it. */
	interests: Record<string, number>;
	needs: string[];
	/** Everyone on the team is happy to drive. */
	driving: boolean;
}
export interface PlayerChoices { interests: string[]; needs: string[]; driving: boolean }
export const noChoices = (): TeamChoices => ({ interests: {}, needs: [], driving: false });

const key = (s: string) => s.trim().toLowerCase();
export const hasTag = (tags: string[] | undefined, tag: string) => (tags ?? []).some((t) => key(t) === key(tag));
/** Put tags in the route's own wording, dropping any it doesn't use. */
export const knownTags = (tags: string[], known: string[]) => known.filter((k) => hasTag(tags, k));

export const personalised = (s: RouteSettings) => (s.flow === 'branching' ? 'off' : s.personalise ?? 'off');

/** Put a team's stops in order, leaving a must-do start and finish where they are. */
export const orderForTeam = (list: PlayerStop[], all: PlayerStop[], settings: RouteSettings): PlayerStop[] => {
	const middle = all.filter((s) => list.includes(s));
	if (!settings.shortestOrder || middle.length < 2) return middle;
	const last = all[all.length - 1];
	const pinned = settings.flow === 'rotated' && settings.pinLastStop;
	const tail = middle[middle.length - 1] === last && (last.mustDo || pinned) ? middle.splice(-1) : [];
	// Rotated teams start anywhere, so there's no fixed start.
	const head = settings.flow === 'fixed' && middle[0] === all[0] && all[0].mustDo ? middle.splice(0, 1) : [];
	return [...head, ...shortOrder(middle, { from: head[0] && pointOf(head[0]), to: tail[0] && pointOf(tail[0]), loop: settings.flow === 'rotated' }), ...tail];
};

/**
 * Choose a team's stops. Suitable ones near each other are ranked by shared interests; if there
 * aren't enough, optional ones are added with a note of what may not suit, and the team decides.
 */
export const buildPlan = (pkg: Pick<PlayerPackage, 'stops'>, settings: RouteSettings, choices: TeamChoices): Plan => {
	const { stops } = pkg;
	const last = stops[stops.length - 1];
	const must = (s: PlayerStop) => !!s.mustDo || (settings.flow === 'rotated' && settings.pinLastStop && s === last);
	const missing = (s: PlayerStop) => choices.needs.filter((n) => !hasTag(s.needs, n));
	const interest = (s: PlayerStop) => Object.entries(choices.interests).reduce((n, [name, count]) => n + (hasTag(s.interests, name) ? count : 0), 0);
	const musts = stops.filter(must);
	const others = stops.filter((s) => !must(s));
	const suitable = others.filter((s) => !missing(s).length);
	const spare = Math.max(0, (settings.stopCount ?? stops.length) - musts.length);
	const limit = (choices.driving ? settings.driveKm : settings.maxKm) ?? Infinity;

	// A stop with no coordinates could be anywhere, so it comes last. If none have any, distance is ignored.
	const away = (s: PlayerStop, centre: Point | null) => { const p = pointOf(s); return !centre ? 0 : p ? km(centre, p) : Infinity; };
	const apart = (a: number, b: number) => a === b ? 0 : a < b ? -1 : 1;
	const rank = (centre: Point | null) => (a: PlayerStop, b: PlayerStop) => interest(b) - interest(a) || apart(away(a, centre), away(b, centre)) || stops.indexOf(a) - stops.indexOf(b);
	const picksFrom = (centre: Point | null) => suitable.filter((s) => away(s, centre) <= limit).sort(rank(centre)).slice(0, spare);

	// Try each stop as the middle: nearest the must-dos, then most stops, best matched, closest together.
	const value = (centre: Point) => {
		const picks = picksFrom(centre);
		const sum = (f: (s: PlayerStop) => number, list: PlayerStop[]) => list.reduce((n, s) => n + f(s), 0);
		return [musts.filter((s) => away(s, centre) <= limit).length, picks.length, sum(interest, picks), -sum((s) => pointOf(s) ? away(s, centre) : 0, [...picks, ...musts])];
	};
	let centre: Point | null = null;
	let best: number[] | null = null;
	for (const s of [...musts, ...(suitable.length ? suitable : others)]) {
		const p = pointOf(s);
		if (!p) continue;
		const v = value(p);
		const i = best ? v.findIndex((x, j) => x !== best![j]) : 0;
		if (!best || (i >= 0 && v[i] > best[i])) { best = v; centre = p; }
	}
	const far = (s: PlayerStop) => away(s, centre) > limit;
	const flags = (s: PlayerStop) => [...missing(s).map((n) => `Not marked as ${n.toLowerCase()}`), ...(far(s) && !must(s) ? [pointOf(s) ? `Further away, about ${sayKm(away(s, centre))} from your other stops` : 'We don’t know how far away this is'] : [])];

	const chosen = new Map<PlayerStop, PlanStop>();
	for (const s of musts) chosen.set(s, missing(s).length ? { id: s.id, optional: true, flags: flags(s) } : { id: s.id });
	for (const s of picksFrom(centre)) chosen.set(s, { id: s.id });
	others.filter((s) => !chosen.has(s) && (settings.stopCount !== null || !far(s)))
		.sort((a, b) => missing(a).length - missing(b).length || Number(far(a)) - Number(far(b)) || rank(centre)(a, b))
		.slice(0, Math.max(0, musts.length + spare - chosen.size))
		.forEach((s) => chosen.set(s, { id: s.id, optional: true, flags: flags(s) }));
	return { stops: orderForTeam([...chosen.keys()], stops, settings).map((s) => chosen.get(s)!) };
};

/** Combine the team's choices as last heard with this phone's own, if they haven't been sent yet. */
export const withOwn = (team: TeamChoices, own: PlayerChoices | null): TeamChoices => {
	if (!own) return team;
	const interests = { ...team.interests };
	for (const i of own.interests) interests[i] = Math.max(1, interests[i] ?? 0);
	return { interests, needs: [...new Set([...team.needs, ...own.needs])], driving: team.driving && own.driving };
};

export const planMinutes = (pkg: Pick<PlayerPackage, 'stops'>, plan: Plan) => plan.stops.reduce((n, p) => n + (p.optional ? 0 : pkg.stops.find((s) => s.id === p.id)?.durationMin ?? 0), 0);
