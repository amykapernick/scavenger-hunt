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

/**
 * Choose a team's stops. Suitable ones are ranked by shared interests; if there aren't enough,
 * optional ones are added with a note of what may not suit, and the team decides.
 */
export const buildPlan = (pkg: Pick<PlayerPackage, 'stops'>, settings: RouteSettings, choices: TeamChoices): Plan => {
	const { stops } = pkg;
	const last = stops[stops.length - 1];
	const must = (s: PlayerStop) => !!s.mustDo || (settings.flow === 'rotated' && settings.pinLastStop && s === last);
	const missing = (s: PlayerStop) => choices.needs.filter((n) => !hasTag(s.needs, n));
	const interest = (s: PlayerStop) => Object.entries(choices.interests).reduce((n, [name, count]) => n + (hasTag(s.interests, name) ? count : 0), 0);
	const target = settings.stopCount ?? stops.length;
	const rank = (a: PlayerStop, b: PlayerStop) => interest(b) - interest(a) || stops.indexOf(a) - stops.indexOf(b);

	const musts = stops.filter(must);
	const spare = Math.max(0, target - musts.length);
	const others = stops.filter((s) => !must(s));
	const suitableIn = (region: string | null) => others.filter((s) => !missing(s).length && (!region || !s.region || s.region === region)).sort(rank);

	let home: string | null = null;
	const regions = [...new Set(stops.map((s) => s.region).filter((r): r is string => !!r))];
	if (!choices.driving && regions.length > 1) {
		const value = (r: string) => {
			const picks = suitableIn(r).slice(0, spare);
			return [picks.length, picks.reduce((n, s) => n + interest(s), 0)];
		};
		home = regions.reduce((best, r) => { const [a, b] = [value(best), value(r)]; return b[0] > a[0] || (b[0] === a[0] && b[1] > a[1]) ? r : best; });
	}
	const outside = (s: PlayerStop) => !!home && !!s.region && s.region !== home;
	const flags = (s: PlayerStop) => [...missing(s).map((n) => `Not marked as ${n.toLowerCase()}`), ...(outside(s) && !must(s) ? [`Further away, in ${s.region}`] : [])];

	const chosen = new Map<PlayerStop, PlanStop>();
	for (const s of musts) chosen.set(s, missing(s).length ? { id: s.id, optional: true, flags: flags(s) } : { id: s.id });
	for (const s of suitableIn(home).slice(0, spare)) chosen.set(s, { id: s.id });
	others.filter((s) => !chosen.has(s))
		.sort((a, b) => missing(a).length - missing(b).length || Number(outside(a)) - Number(outside(b)) || rank(a, b))
		.slice(0, Math.max(0, target - chosen.size))
		.forEach((s) => chosen.set(s, { id: s.id, optional: true, flags: flags(s) }));

	// Route order, but keep a region's stops together between any must-do start and finish.
	const list = stops.filter((s) => chosen.has(s));
	const head = list.length && must(list[0]) && list[0] === stops[0] ? list.splice(0, 1) : [];
	const tail = list.length && must(list[list.length - 1]) && list[list.length - 1] === last ? list.splice(-1) : [];
	const seen = [...new Set(list.map((s) => s.region ?? ''))];
	const grouped = seen.flatMap((r) => list.filter((s) => (s.region ?? '') === r));
	return { stops: [...head, ...grouped, ...tail].map((s) => chosen.get(s)!) };
};

/** Combine the team's choices as last heard with this phone's own, if they haven't been sent yet. */
export const withOwn = (team: TeamChoices, own: PlayerChoices | null): TeamChoices => {
	if (!own) return team;
	const interests = { ...team.interests };
	for (const i of own.interests) interests[i] = Math.max(1, interests[i] ?? 0);
	return { interests, needs: [...new Set([...team.needs, ...own.needs])], driving: team.driving && own.driving };
};

export const planMinutes = (pkg: Pick<PlayerPackage, 'stops'>, plan: Plan) => plan.stops.reduce((n, p) => n + (p.optional ? 0 : pkg.stops.find((s) => s.id === p.id)?.durationMin ?? 0), 0);
