import { describe, expect, it } from 'vitest';
import anywhere from '../templates/anywhere.json';
import town from '../templates/town-explorer.json';
import { checkAnswer, normalise } from '../src/domain/answers';
import { encipher } from '../src/domain/ciphers';
import { compileRoute, validateRoute } from '../src/domain/compile';
import { computeTeam, rankTeams, type TeamContext } from '../src/domain/engine';
import { buildPlan, noChoices, withOwn } from '../src/domain/plan';
import { cloneRoute, newChallenge, parseRouteFile, randomCode, toRouteFile } from '../src/domain/factory';
import type { EventPayload, HuntEvent } from '../src/domain/types';

const route = () => parseRouteFile(anywhere);
const T0 = Date.parse('2026-11-30T00:00:00Z');
let n = 0;
const ev = (type: HuntEvent['type'], min: number, ids: { stop?: string; ch?: string } = {}, payload: EventPayload = {}, id = `e${n++}`): HuntEvent => ({
	id, hunt_id: 'h', team_id: 't', player_id: type.startsWith('org_') ? null : 'p', type, stop_id: ids.stop ?? null, challenge_id: ids.ch ?? null, payload, at: new Date(T0 + min * 60_000).toISOString(),
});
const ok = (ch: string, min: number, value = 'x') => ev('answer', min, { ch }, { correct: true, value });
const leave = (stop: string, min: number) => ev('leave', min, { stop });
const ctx: TeamContext = { startOffset: 0, huntEndedAt: null };

describe('answers', () => {
	it('ignores case, punctuation, accents and a leading article', () => {
		expect(normalise('  The Café!! ')).toBe('cafe');
		expect(normalise('a')).toBe('a');
		expect(normalise('日本')).toBe('日本');
	});
	it('checks every kind without shipping plain answers', async () => {
		const pkg = await compileRoute(route());
		const json = JSON.stringify(pkg);
		for (const secret of ['Follow the river', '"map"', '"compass"', '"message"']) expect(json).not.toContain(secret);
		const gate = pkg.stops[1].gate!;
		expect(await checkAnswer(gate, 'FOLLOW THE RIVER')).toBe(true);
		expect(await checkAnswer(gate, 'follow the road')).toBe(false);
		const num = pkg.stops[0].challenges[0];
		expect(await checkAnswer(num, ' 17 ')).toBe(true);
		expect(await checkAnswer(num, '')).toBe(false);
		expect(await checkAnswer(pkg.stops[4].challenges[0], 'A Map')).toBe(true);
		expect(await checkAnswer(pkg.stops[4].challenges[0], '   ')).toBe(false);
	});
	it('never puts a QR code in the player package', async () => {
		const pkg = await compileRoute(parseRouteFile(town));
		expect(JSON.stringify(pkg)).not.toContain('REPLACE-BAKERY');
	});
});

describe('ciphers', () => {
	it.each([
		['caesar', 'xyz', '3', 'abc'], ['atbash', 'abcXYZ', '', 'zyxCBA'], ['a1z26', 'ab z', '', '1-2  /  26'],
		['morse', 'so s', '', '... --- / ...'], ['vigenere', 'attack', 'lemon', 'lxfopv'], ['reverse', 'abc', '', 'cba'],
	] as const)('%s', (kind, text, key, out) => expect(encipher(kind, text, key)).toBe(out));
	it('anagram is stable and actually scrambles', () => {
		expect(encipher('anagram', 'compass')).toBe(encipher('anagram', 'compass'));
		expect(encipher('anagram', 'compass')).not.toBe('COMPASS');
	});
});

describe('routes', () => {
	it('ships valid templates', () => {
		expect(validateRoute(route())).toEqual([]);
		expect(validateRoute(parseRouteFile(town))).toEqual([]);
	});
	it('clones with new ids and working branches', () => {
		const a = route();
		const b = cloneRoute(a, 'Copy');
		expect(validateRoute(b)).toEqual([]);
		const ids = (r: typeof a) => r.stops.flatMap((s) => [s.id, ...s.challenges.map((c) => c.id)]);
		expect(ids(b).some((i) => ids(a).includes(i))).toBe(false);
		expect(b.stops[1].next).toMatchObject({ type: 'branch' });
	});
	it('round-trips through the file format', () => {
		const a = route();
		expect(parseRouteFile(JSON.parse(JSON.stringify(toRouteFile(a))))).toEqual(a);
	});
	it('rejects junk and drops unsafe images', () => {
		expect(() => parseRouteFile({})).toThrow();
		expect(() => parseRouteFile(null)).toThrow();
		const f = toRouteFile(route());
		f.route.theme.logo = 'javascript:alert(1)';
		f.route.theme.primary = 'red;background:url(x)';
		const r = parseRouteFile(f);
		expect(r.theme.logo).toBeUndefined();
		expect(r.theme.primary).toBe('#275942');
	});
	it('catches loops and broken branches', () => {
		const r = route();
		r.stops[2].next = { type: 'goto', stopId: r.stops[0].id };
		expect(validateRoute(r).some((p) => p.message.includes('loops'))).toBe(true);
		const q = route();
		q.stops[1].challenges = [newChallenge('text')];
		expect(validateRoute(q).some((p) => p.message.includes('Branching needs'))).toBe(true);
	});
	it('makes unambiguous codes', () => expect(randomCode()).toMatch(/^[2-9A-HJKMNP-Z]{8}$/));
});

describe('engine', () => {
	const play = async (events: HuntEvent[], over = {}, c = ctx) => {
		const pkg = await compileRoute(route());
		return computeTeam(pkg, { ...pkg.settings, ...over }, c, events);
	};
	const toCrossroads = () => [ev('start', 0), ok('a1c1', 1), leave('a1', 2), ok('a2g', 3)];

	it('waits for start', async () => expect((await play([])).current).toBeNull());
	it('holds the next stop until its gate is solved', async () => {
		const s = await play([ev('start', 0), ok('a1c1', 1), leave('a1', 2)]);
		expect(s.current!.stop.id).toBe('a2');
		expect(s.current!.revealed).toBe(false);
	});
	it('ignores leaving before the required challenges are done', async () => {
		expect((await play([ev('start', 0), leave('a1', 1)])).current!.stop.id).toBe('a1');
	});
	it('gives the same result in any order, with duplicates', async () => {
		const e = [...toCrossroads(), ok('a2c1', 4, 'forest'), leave('a2', 5), ok('a3c1', 6), leave('a3', 7), ok('a5c1', 8), leave('a5', 9)];
		const a = await play(e);
		const b = await play([...e].reverse().concat(e));
		expect(b).toEqual(a);
		expect(a.finishedAt).not.toBeNull();
		expect(a.score).toBe(10 + 15 + 0 + 15 + 10);
		expect(a.path.map((p) => p.stop.id)).toEqual(['a1', 'a2', 'a3', 'a5']);
	});
	it('earliest branch choice wins when offline teammates disagree', async () => {
		const e = [...toCrossroads(), ok('a2c1', 5, 'forest'), ok('a2c1', 4, 'hill'), leave('a2', 6)];
		expect((await play(e)).current!.stop.id).toBe('a4');
	});
	it('counts hints and wrong answers once, not after solving', async () => {
		const wrong = (m: number) => ev('answer', m, { ch: 'a1c1' }, { correct: false, value: '3' });
		const h = (m: number) => ev('hint', m, { ch: 'a1c1' }, { hintId: 'h1' });
		const s = await play([ev('start', 0), wrong(1), h(1), h(2), ok('a1c1', 3), wrong(4), ok('a1c1', 5)]);
		expect(s.score).toBe(10 - 1 - 2);
	});
	it('ignores play after the end, but not organiser decisions', async () => {
		const e = [ev('start', 0), ok('a1c1', 11), ev('org_score', 20, {}, { delta: 5 })];
		expect((await play(e, {}, { startOffset: 0, huntEndedAt: new Date(T0 + 600_000).toISOString() })).score).toBe(5);
		expect((await play(e)).score).toBe(15);
	});
	it('photos progress immediately and reviews change points, even with skewed clocks', async () => {
		const photo = ev('photo', 5, { ch: 'a1c2' }, { path: 'x' }, 'ph');
		const review = (status: 'approved' | 'rejected', points?: number) => ev('org_review', 1, { ch: 'a1c2' }, { photoId: 'ph', status, points });
		const base = [ev('start', 0), photo];
		expect((await play(base)).score).toBe(5);
		expect((await play([...base, review('rejected')])).score).toBe(0);
		expect((await play([...base, review('approved', 20)])).score).toBe(20);
	});
	it('organiser can unlock a gate or skip a stop', async () => {
		const e = [ev('start', 0), ok('a1c1', 1), leave('a1', 2)];
		expect((await play([...e, ev('org_complete', 3, { ch: 'a2g' })])).current!.revealed).toBe(true);
		expect((await play([...e, ev('org_skip_stop', 3, { stop: 'a2' })])).current!.stop.id).toBe('a3');
	});
	it('skips only when allowed', async () => {
		const e = [ev('start', 0), ev('skip', 1, { ch: 'a1c1' })];
		expect((await play(e)).current!.ready).toBe(true);
		expect((await play(e, { allowSkip: false })).current!.ready).toBe(false);
	});
	it('rotates starts, keeps the last stop last and finishes', async () => {
		const pkg = await compileRoute(parseRouteFile(town));
		const order = (offset: number) => {
			const e = [ev('start', 0), ...pkg.stops.map((s) => ev('org_skip_stop', 1, { stop: s.id }))];
			const st = computeTeam(pkg, pkg.settings, { startOffset: offset, huntEndedAt: null }, e);
			expect(st.finishedAt).not.toBeNull();
			return st.path.map((p) => p.stop.id);
		};
		expect(order(0)).toEqual(['b1', 'b2', 'b3', 'b4']);
		expect(order(1)).toEqual(['b2', 'b3', 'b1', 'b4']);
		expect(order(4)).toEqual(order(1));
	});
	it('ranks with ties', async () => {
		const a = await play([ev('start', 0), ok('a1c1', 1)]);
		const b = await play([ev('start', 0)]);
		const ranked = rankTeams([{ entry: 'b', state: b }, { entry: 'a', state: a }, { entry: 'b2', state: b }], (await compileRoute(route())).settings);
		expect(ranked.map((r) => [r.entry, r.rank])).toEqual([['a', 1], ['b', 2], ['b2', 2]]);
	});
});

describe('personalised stops', () => {
	const make = async (stopCount: number | null, over = {}) => {
		const base = parseRouteFile(town);
		const s = (id: string, x: object) => ({ ...base.stops[0], id, title: id, gate: null, challenges: [{ ...newChallenge('text'), id: `${id}c`, title: id, answers: ['x'] }], next: { type: 'next' as const }, region: '', durationMin: null, mustDo: false, interests: [], needs: [], ...x });
		base.stops = [
			s('pub', { interests: ['Drink', 'Food'], needs: ['Low walking'], region: 'Freo' }),
			s('zoo', { interests: ['Animals'], needs: ['Child friendly'], region: 'City' }),
			s('cafe', { interests: ['food'], needs: ['Child friendly', 'Low walking'], region: 'Freo' }),
			s('hill', { interests: ['Walking'], region: 'Hills' }),
			s('finish', { mustDo: true, needs: ['Child friendly', 'Low walking'] }),
		];
		base.settings = { ...base.settings, flow: 'fixed', personalise: 'auto', stopCount, ...over };
		return compileRoute(base);
	};
	const plan = async (count: number | null, choices: object, over = {}) => {
		const pkg = await make(count, over);
		return buildPlan(pkg, pkg.settings, { ...noChoices(), driving: true, ...choices }).stops;
	};
	const ids = (p: { id: string }[]) => p.map((x) => x.id);

	it('ranks by shared interests, ignoring case, and keeps must-dos', async () => {
		expect(ids(await plan(3, { interests: { Food: 2, Animals: 1 } }))).toEqual(['pub', 'cafe', 'finish']);
		expect(ids(await plan(2, { interests: { Animals: 1 } }))).toEqual(['zoo', 'finish']);
	});
	it('leaves out unsuitable stops when there are enough', async () => {
		const p = await plan(3, { needs: ['Child friendly'], interests: { Drink: 5 } });
		expect(p).toEqual([{ id: 'zoo' }, { id: 'cafe' }, { id: 'finish' }]);
	});
	it('tops up with flagged optional stops when there aren’t', async () => {
		const p = await plan(4, { needs: ['Child friendly', 'Low walking'] });
		expect(p.filter((x) => !x.optional).map((x) => x.id)).toEqual(['cafe', 'finish']);
		expect(p.find((x) => x.id === 'pub')).toEqual({ id: 'pub', optional: true, flags: ['May not suit: child friendly'] });
		expect(p.find((x) => x.id === 'zoo')?.flags).toEqual(['May not suit: low walking']);
	});
	it('never makes an unsuitable must-do compulsory', async () => {
		expect((await plan(3, { needs: ['Dog friendly'] })).every((x) => x.optional)).toBe(true);
	});
	it('stays in one region unless everyone drives', async () => {
		expect(ids(await plan(3, { driving: false }))).toEqual(['pub', 'cafe', 'finish']);
		const far = await plan(4, { driving: false });
		expect(far.filter((x) => x.optional)).toEqual([expect.objectContaining({ flags: [expect.stringContaining('Further away')] })]);
	});
	it('groups regions together and keeps the finish last', async () => {
		expect(ids(await plan(null, {}))).toEqual(['pub', 'cafe', 'zoo', 'hill', 'finish']);
	});
	it('adds this phone’s unsent choices', () => {
		expect(withOwn({ interests: { Food: 2 }, needs: ['A'], driving: true }, { interests: ['Food', 'Art'], needs: ['B'], driving: false })).toEqual({ interests: { Food: 2, Art: 1 }, needs: ['A', 'B'], driving: false });
	});

	const play = async (events: HuntEvent[], c = ctx) => { const pkg = await make(4); return computeTeam(pkg, pkg.settings, c, events); };
	const made = { stops: [{ id: 'cafe' }, { id: 'pub', optional: true, flags: ['May not suit: child friendly'] }, { id: 'finish' }] };
	const opt = (take: boolean, min: number) => ev('opt', min, { stop: 'pub' }, { take });
	const begin = () => [ev('start', 0, {}, { plan: made }), ok('cafec', 1), leave('cafe', 2)];

	it('waits for the team to decide on an optional stop', async () => {
		const s = await play(begin());
		expect(s.current).toMatchObject({ stop: { id: 'pub' }, taken: null, revealed: false });
		expect(s.percent).toBe(50);
	});
	it('passing costs nothing and moves on', async () => {
		const s = await play([...begin(), opt(false, 3), ok('finishc', 4), leave('finish', 5)]);
		expect(s).toMatchObject({ score: 20, possible: 20, percent: 100, totalStops: 2 });
		expect(s.finishedAt).not.toBeNull();
	});
	it('taking it adds its points to the total', async () => {
		const s = await play([...begin(), opt(true, 3)]);
		expect(s.current).toMatchObject({ stop: { id: 'pub' }, taken: true, revealed: true });
		expect(s).toMatchObject({ possible: 30, percent: 33.3, totalStops: 3 });
	});
	it('earliest decision wins, and earliest start fixes the list', async () => {
		expect((await play([...begin(), opt(true, 4), opt(false, 3)])).current!.stop.id).toBe('finish');
		const s = await play([ev('start', 1, {}, { plan: { stops: [{ id: 'hill' }] } }), ...begin()]);
		expect(s.current!.stop.id).toBe('pub');
	});
	it('an organiser’s list wins over the phone’s', async () => {
		expect((await play(begin(), { ...ctx, plan: { stops: [{ id: 'hill' }] } })).current!.stop.id).toBe('hill');
	});
	it('organiser skipping an undecided optional stop counts as passing', async () => {
		expect((await play([...begin(), ev('org_skip_stop', 3, { stop: 'pub' })])).current!.stop.id).toBe('finish');
	});
	it('ranks teams with different stops by percentage', async () => {
		const pkg = await make(4);
		const small = computeTeam(pkg, pkg.settings, { ...ctx, plan: { stops: [{ id: 'cafe' }] } }, [ev('start', 0), ok('cafec', 1)]);
		const big = computeTeam(pkg, pkg.settings, { ...ctx, plan: { stops: ['pub', 'zoo', 'cafe', 'hill'].map((id) => ({ id })) } }, [ev('start', 0), ok('pubc', 1), leave('pub', 2), ok('zooc', 3)]);
		expect(big.score).toBeGreaterThan(small.score);
		expect(rankTeams([{ entry: 'big', state: big }, { entry: 'small', state: small }], pkg.settings).map((x) => x.entry)).toEqual(['small', 'big']);
	});
	it('ignores plans on branching routes', async () => {
		const pkg = await make(4, { flow: 'branching' });
		expect(computeTeam(pkg, pkg.settings, ctx, begin()).plan).toBeNull();
	});
});
