import type { HuntEvent, PlayerChallenge, PlayerPackage, PlayerStop, RouteSettings } from './types';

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
	leftAt: string | null;
}
export interface TeamState {
	startedAt: string | null;
	finishedAt: string | null;
	deadline: string | null;
	path: StopState[];
	current: StopState | null;
	/** null when the length depends on choices not made yet. */
	totalStops: number | null;
	challenges: Map<string, ChallengeState>;
	score: number;
	adjustments: { delta: number; reason: string }[];
	penaltySec: number;
	/** Elapsed incl. penalties, once finished. */
	resultSec: number | null;
}
export interface TeamContext {
	startOffset: number;
	huntEndedAt: string | null;
}

export const compareEvents = (a: HuntEvent, b: HuntEvent) => {
	const d = Date.parse(a.at) - Date.parse(b.at);
	return d || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
};

const orderedStops = (pkg: PlayerPackage, s: RouteSettings, offset: number): PlayerStop[] => {
	if (s.flow !== 'rotated' || pkg.stops.length < 2) return pkg.stops;
	const pinned = s.pinLastStop ? pkg.stops.slice(-1) : [];
	const pool = s.pinLastStop ? pkg.stops.slice(0, -1) : pkg.stops;
	const k = ((offset % pool.length) + pool.length) % pool.length;
	return [...pool.slice(k), ...pool.slice(0, k), ...pinned];
};

const blank = (): ChallengeState => ({ done: false, skipped: false, doneAt: null, value: null, attempts: 0, hints: new Set(), orgHints: [], photos: [], points: 0 });

export const computeTeam = (pkg: PlayerPackage, settings: RouteSettings, ctx: TeamContext, all: HuntEvent[]): TeamState => {
	const sorted = [...new Map(all.map((e) => [e.id, e])).values()].sort(compareEvents);
	const startedAt = sorted.find((e) => e.type === 'start')?.at ?? null;
	const limits = [ctx.huntEndedAt, startedAt && settings.timeLimitMin ? new Date(Date.parse(startedAt) + settings.timeLimitMin * 60_000).toISOString() : null].filter((x): x is string => !!x);
	const cutoff = limits.length ? Math.min(...limits.map((l) => Date.parse(l))) : Infinity;
	const deadline = startedAt && settings.timeLimitMin ? limits[limits.length - 1] : null;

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
		// Organiser decisions (reviews, adjustments) still count after time is up; play doesn't.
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

	const order = orderedStops(pkg, settings, ctx.startOffset);
	const path: StopState[] = [];
	const visited = new Set<string>();
	let stop: PlayerStop | undefined = order[0];
	let finishedAt: string | null = null;
	while (startedAt && stop && !visited.has(stop.id)) {
		visited.add(stop.id);
		const here: PlayerStop = stop;
		const isForced = forced.has(here.id);
		const revealed = isForced || !here.gate || get(here.gate.id).done;
		const ready = isForced || (revealed && here.challenges.every((c) => !c.required || get(c.id).done));
		const leftAt = ready ? left.get(here.id) ?? null : null;
		path.push({ stop: here, revealed, ready, left: !!leftAt, leftAt });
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
	for (const p of path) [...(p.stop.gate ? [p.stop.gate] : []), ...p.stop.challenges].forEach(tally);

	const current = path.find((p) => !p.left) ?? null;
	return {
		startedAt, finishedAt, deadline, path, current, challenges, score, adjustments, penaltySec,
		totalStops: settings.flow === 'branching' ? null : order.length,
		resultSec: startedAt && finishedAt ? Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / 1000) + penaltySec : null,
	};
};

export interface Ranked<T> { entry: T; state: TeamState; rank: number | null }

export const rankTeams = <T,>(teams: { entry: T; state: TeamState }[], settings: RouteSettings): Ranked<T>[] => {
	const doneStops = (s: TeamState) => s.path.filter((p) => p.left).length;
	const secs = (s: TeamState) => s.resultSec ?? Infinity;
	const asc = (a: number, b: number) => a === b ? 0 : a < b ? -1 : 1;
	const cmp = (a: TeamState, b: TeamState) => settings.scoring === 'points'
		? b.score - a.score || asc(secs(a), secs(b))
		: asc(secs(a), secs(b)) || doneStops(b) - doneStops(a);
	if (settings.scoring === 'none') return teams.map((t) => ({ ...t, rank: null }));
	const list = [...teams].sort((a, b) => cmp(a.state, b.state));
	const out: Ranked<T>[] = [];
	list.forEach((t, i) => out.push({ ...t, rank: i > 0 && cmp(list[i - 1].state, t.state) === 0 ? out[i - 1].rank : i + 1 }));
	return out;
};
