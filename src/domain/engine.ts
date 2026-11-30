import { personalised } from './plan';
import type { HuntEvent, Plan, PlanStop, PlayerChallenge, PlayerPackage, PlayerStop, RouteSettings } from './types';

/**
 * Team state is a pure fold over an append-only event log. Phones can record events
 * offline in any order; once logs are merged every phone and the organiser's dashboard
 * work out the same state, with the earliest completion or branch choice winning.
 */
export interface ChallengeState {
	done: boolean;
	skipped: boolean;
	doneAt: string | null;
	/** The answer/option that completed it. */
	value: string | null;
	attempts: number;
	hints: Set<string>;
	orgHints: string[];
	photos: { id: string; path: string; playerId: string | null; status: 'pending' | 'approved' | 'rejected'; points?: number }[];
	points: number;
}
export interface StopState {
	stop: PlayerStop;
	revealed: boolean;
	ready: boolean;
	left: boolean;
	/** Optional stop from the team's plan. */
	optional: PlanStop | null;
	/** null until the team decides about an optional stop. */
	taken: boolean | null;
	leftAt: string | null;
}
export interface TeamState {
	startedAt: string | null;
	finishedAt: string | null;
	path: StopState[];
	current: StopState | null;
	/** null when the length depends on choices not made yet. */
	totalStops: number | null;
	challenges: Map<string, ChallengeState>;
	score: number;
	/** Most points available on this team's own stops, counting optional ones once taken on. */
	possible: number;
	/** Share of their possible points, for comparing teams with different stops. null when not personalised. */
	percent: number | null;
	plan: Plan | null;
	adjustments: { delta: number; reason: string }[];
	penaltySec: number;
	/** Elapsed incl. penalties, once finished. */
	resultSec: number | null;
}
export interface TeamContext {
	startOffset: number;
	huntEndedAt: string | null;
	/** Set by the organiser; wins over the one a phone made at the start. */
	plan?: Plan | null;
}

export const compareEvents = (a: HuntEvent, b: HuntEvent) => {
	const d = Date.parse(a.at) - Date.parse(b.at);
	return d || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
};

const orderedStops = (pkg: PlayerPackage, s: RouteSettings, offset: number, plan: Plan | null): PlayerStop[] => {
	const stops = plan ? plan.stops.map((p) => pkg.stops.find((x) => x.id === p.id)).filter((x): x is PlayerStop => !!x) : pkg.stops;
	if (s.flow !== 'rotated' || stops.length < 2) return stops;
	// A plan may have left out the route's last stop.
	const pin = s.pinLastStop && stops[stops.length - 1] === pkg.stops[pkg.stops.length - 1];
	const pool = pin ? stops.slice(0, -1) : stops;
	const k = ((offset % pool.length) + pool.length) % pool.length;
	return [...pool.slice(k), ...pool.slice(0, k), ...(pin ? stops.slice(-1) : [])];
};

const blank = (): ChallengeState => ({ done: false, skipped: false, doneAt: null, value: null, attempts: 0, hints: new Set(), orgHints: [], photos: [], points: 0 });

export const computeTeam = (pkg: PlayerPackage, settings: RouteSettings, ctx: TeamContext, all: HuntEvent[]): TeamState => {
	const sorted = [...new Map(all.map((e) => [e.id, e])).values()].sort(compareEvents);
	const first = sorted.find((e) => e.type === 'start');
	const startedAt = first?.at ?? null;
	const plan = personalised(settings) === 'off' ? null : ctx.plan ?? first?.payload.plan ?? null;
	const optional = new Map((plan?.stops ?? []).filter((p) => p.optional).map((p) => [p.id, p]));
	const decisions = new Map<string, { take: boolean; at: string }>();
	const cutoff = ctx.huntEndedAt ? Date.parse(ctx.huntEndedAt) : Infinity;

	const challenges = new Map<string, ChallengeState>();
	const left = new Map<string, string>();
	const forced = new Set<string>();
	const adjustments: TeamState['adjustments'] = [];
	const get = (id: string) => {
		if (!challenges.has(id)) challenges.set(id, blank());
		return challenges.get(id)!;
	};
	for (const s of pkg.stops) for (const c of [...(s.gate ? [s.gate] : []), ...s.challenges]) get(c.id);

	const finish = (c: ChallengeState, e: HuntEvent, value: string | null) => {
		if (c.done) return;
		Object.assign(c, { done: true, doneAt: e.at, value });
	};
	for (const e of sorted) {
		// Organiser decisions (reviews, adjustments) still count after the hunt ends; play doesn't.
		if (!e.type.startsWith('org_') && Date.parse(e.at) > cutoff) continue;
		const c = e.challenge_id ? get(e.challenge_id) : null;
		switch (e.type) {
			case 'answer':
				if (!c || c.done) break;
				if (e.payload.correct) finish(c, e, e.payload.value ?? null);
				else c.attempts++;
				break;
			case 'hint': if (c && !c.done && e.payload.hintId) c.hints.add(e.payload.hintId); break;
			case 'photo':
				if (!c) break;
				c.photos.push({ id: e.id, path: e.payload.path ?? '', playerId: e.player_id, status: 'pending' });
				finish(c, e, null);
				break;
			case 'skip': if (c && !c.done && settings.allowSkip) { finish(c, e, null); c.skipped = true; } break;
			case 'leave': if (e.stop_id && !left.has(e.stop_id)) left.set(e.stop_id, e.at); break;
			case 'opt': if (e.stop_id && !decisions.has(e.stop_id)) decisions.set(e.stop_id, { take: e.payload.take === true, at: e.at }); break;
			case 'org_complete': if (c) finish(c, e, e.payload.value ?? null); break;
			case 'org_hint': if (c && e.payload.text) c.orgHints.push(e.payload.text); break;
			case 'org_skip_stop': if (e.stop_id) { forced.add(e.stop_id); if (!left.has(e.stop_id)) left.set(e.stop_id, e.at); } break;
			case 'org_score': adjustments.push({ delta: e.payload.delta ?? 0, reason: e.payload.reason ?? '' }); break;
			case 'org_review': break;
		}
	}
	// Reviews are applied last so a skewed phone clock can't put one before its photo.
	for (const e of sorted) {
		if (e.type !== 'org_review' || !e.challenge_id) continue;
		const p = get(e.challenge_id).photos.find((x) => x.id === e.payload.photoId);
		if (p) { p.status = e.payload.status ?? 'approved'; p.points = e.payload.points; }
	}

	const order = orderedStops(pkg, settings, ctx.startOffset, plan);
	const path: StopState[] = [];
	const visited = new Set<string>();
	let stop: PlayerStop | undefined = order[0];
	let finishedAt: string | null = null;
	while (startedAt && stop && !visited.has(stop.id)) {
		visited.add(stop.id);
		const here: PlayerStop = stop;
		const opt = optional.get(here.id) ?? null;
		const decision = opt ? decisions.get(here.id) : undefined;
		// Skipped by the organiser before the team chose: the same as passing.
		const taken = opt ? decision?.take ?? (forced.has(here.id) ? false : null) : true;
		const isForced = forced.has(here.id) && taken === true;
		const revealed = taken === true && (isForced || !here.gate || get(here.gate.id).done);
		const ready = isForced || (revealed && here.challenges.every((c) => !c.required || get(c.id).done));
		const leftAt = taken === false ? decision?.at ?? left.get(here.id) ?? null : ready ? left.get(here.id) ?? null : null;
		path.push({ stop: here, revealed, ready, left: !!leftAt, leftAt, optional: opt, taken });
		if (!leftAt) break;
		const i = order.indexOf(here);
		const following: PlayerStop | undefined = order[i + 1];
		let next: PlayerStop | undefined = following;
		if (settings.flow === 'branching') {
			const rule = here.next;
			const byId = (id: string | null | undefined) => pkg.stops.find((s) => s.id === id);
			if (rule.type === 'finish') next = undefined;
			else if (rule.type === 'goto') next = byId(rule.stopId);
			else if (rule.type === 'branch') next = byId(rule.cases[get(rule.challengeId).value ?? ''] || rule.fallback) ?? following;
		}
		if (!next || visited.has(next.id)) finishedAt = leftAt;
		stop = next;
	}

	let score = adjustments.reduce((n, a) => n + a.delta, 0);
	let penaltySec = 0;
	const tally = (c: PlayerChallenge) => {
		const st = get(c.id);
		let pts = 0;
		if (st.done && !st.skipped) {
			pts = c.points;
			if (c.kind === 'photo' && st.photos.length) {
				const best = st.photos.filter((p) => p.status !== 'rejected').map((p) => p.points ?? c.points);
				pts = best.length ? Math.max(...best) : 0;
			}
		}
		pts -= c.hints.filter((h) => st.hints.has(h.id)).reduce((n, h) => n + h.cost, 0) + st.attempts * settings.wrongPenalty;
		st.points = pts;
		score += pts;
		penaltySec += st.hints.size * settings.hintPenaltySec + (st.skipped ? settings.skipPenaltySec : 0);
	};
	// Only stops on the team's path count, so switching branches can't collect both.
	for (const p of path) if (p.taken !== false) [...(p.stop.gate ? [p.stop.gate] : []), ...p.stop.challenges].forEach(tally);

	const declined = [...optional.keys()].filter((id) => { const d = decisions.get(id); return d ? !d.take : forced.has(id); });
	// Optional stops count towards the total only once taken on, so passing never costs anything.
	const counted = settings.flow === 'branching' ? path.map((p) => p.stop) : order.filter((s) => !optional.has(s.id) || decisions.get(s.id)?.take);
	const possible = counted.flatMap((s) => [...(s.gate ? [s.gate] : []), ...s.challenges]).reduce((n, c) => n + Math.max(0, c.points), 0);
	const current = path.find((p) => !p.left) ?? null;
	return {
		startedAt, finishedAt, path, current, challenges, score, adjustments, penaltySec, possible, plan,
		percent: plan ? (possible ? Math.round((score / possible) * 1000) / 10 : 0) : null,
		totalStops: settings.flow === 'branching' ? null : order.length - declined.filter((id) => order.some((s) => s.id === id)).length,
		resultSec: startedAt && finishedAt ? Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / 1000) + penaltySec : null,
	};
};

export interface Ranked<T> { entry: T; state: TeamState; rank: number | null }

export const rankTeams = <T,>(teams: { entry: T; state: TeamState }[], settings: RouteSettings): Ranked<T>[] => {
	const doneStops = (s: TeamState) => s.path.filter((p) => p.left && p.taken !== false).length;
	const secs = (s: TeamState) => s.resultSec ?? Infinity;
	const asc = (a: number, b: number) => a === b ? 0 : a < b ? -1 : 1;
	const cmp = (a: TeamState, b: TeamState) => settings.scoring === 'points'
		? (personalised(settings) === 'off' ? b.score - a.score : (b.percent ?? 0) - (a.percent ?? 0)) || asc(secs(a), secs(b))
		: asc(secs(a), secs(b)) || doneStops(b) - doneStops(a);
	if (settings.scoring === 'none') return teams.map((t) => ({ ...t, rank: null }));
	const list = [...teams].sort((a, b) => cmp(a.state, b.state));
	const out: Ranked<T>[] = [];
	list.forEach((t, i) => out.push({ ...t, rank: i > 0 && cmp(list[i - 1].state, t.state) === 0 ? out[i - 1].rank : i + 1 }));
	return out;
};
