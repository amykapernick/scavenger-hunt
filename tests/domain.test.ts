import { describe, expect, it } from 'vitest';
import anywhere from '../templates/anywhere.json';
import town from '../templates/town-explorer.json';
import { checkAnswer, normalise } from '../src/domain/answers';
import { encipher } from '../src/domain/ciphers';
import { compileRoute, validateRoute } from '../src/domain/compile';
import { computeTeam, rankTeams, type TeamContext } from '../src/domain/engine';
import { applyPlaces, freeze, noPlaces, settle } from '../src/domain/places';
import { km, sayKm, shortOrder, totalKm } from '../src/domain/distance';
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
		const freo = (d: number) => ({ name: '', lat: -32.056 + d, lng: 115.7496 });
		const s = (id: string, x: object) => ({ ...base.stops[0], id, title: id, gate: null, challenges: [{ ...newChallenge('text'), id: `${id}c`, title: id, answers: ['x'] }], next: { type: 'next' as const }, durationMin: null, mustDo: false, interests: [], needs: [], ...x });
		base.stops = [
			s('pub', { interests: ['Drink', 'Food'], needs: ['Low walking'], location: freo(0) }),
			s('zoo', { interests: ['Animals'], needs: ['Child friendly'], location: { name: '', lat: -31.977, lng: 115.8546 } }),
			s('cafe', { interests: ['food'], needs: ['Child friendly', 'Low walking'], location: freo(0.004) }),
			s('hill', { interests: ['Walking'], location: { name: '', lat: -31.97, lng: 116.06 } }),
			s('finish', { mustDo: true, needs: ['Child friendly', 'Low walking'] }),
		];
		base.settings = { ...base.settings, flow: 'fixed', personalise: 'auto', stopCount, maxKm: 5, driveKm: null, ...over };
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
		expect(p.find((x) => x.id === 'pub')).toEqual({ id: 'pub', optional: true, flags: ['Not marked as child friendly'] });
		expect(p.find((x) => x.id === 'zoo')?.flags).toEqual(['Not marked as low walking']);
	});
	it('never makes an unsuitable must-do compulsory', async () => {
		expect((await plan(3, { needs: ['Dog friendly'] })).every((x) => x.optional)).toBe(true);
	});
	it('keeps stops close unless everyone drives', async () => {
		expect(ids(await plan(3, { driving: false }))).toEqual(['pub', 'cafe', 'finish']);
		const far = (await plan(4, { driving: false })).filter((x) => x.optional);
		expect(far).toEqual([{ id: 'zoo', optional: true, flags: ['Further away, about 13 km from your other stops'] }]);
	});
	it('picks the closest of equally good stops, even when driving', async () => {
		expect(ids(await plan(3, {}))).toEqual(['pub', 'cafe', 'finish']);
	});
	it('a wider limit reaches further', async () => {
		expect((await plan(4, { driving: false }, { maxKm: 20 })).some((x) => x.optional)).toBe(false);
	});
	it('without a set number, leaves far stops out rather than listing them all as optional', async () => {
		expect(ids(await plan(null, { driving: false }))).toEqual(['pub', 'cafe', 'finish']);
	});
	it('starts from the must-dos when choosing an area', async () => {
		const pkg = await make(2);
		pkg.stops[4].location = { name: '', lat: -31.971, lng: 116.061 };
		expect(ids(buildPlan(pkg, pkg.settings, noChoices()).stops)).toEqual(['hill', 'finish']);
	});
	it('puts stops with no coordinates last, and flags them when distance matters', async () => {
		const pkg = await make(3);
		pkg.stops[0].location = { name: '' };
		expect(ids(buildPlan(pkg, pkg.settings, { ...noChoices(), driving: true }).stops)).not.toContain('pub');
		expect(buildPlan(pkg, pkg.settings, noChoices()).stops.find((x) => x.id === 'pub')).toBeUndefined();
		const p = buildPlan(pkg, { ...pkg.settings, stopCount: 5 }, noChoices()).stops;
		expect(p.find((x) => x.id === 'pub')?.flags).toEqual(['We don’t know how far away this is']);
	});
	it('works with no coordinates at all', async () => {
		const pkg = await make(3);
		for (const s of pkg.stops) s.location = { name: '' };
		expect(ids(buildPlan(pkg, pkg.settings, noChoices()).stops)).toEqual(['pub', 'zoo', 'finish']);
	});
	it('puts stops in a short order, keeping the finish last, or leaves them alone', async () => {
		expect(ids(await plan(null, {}))).toEqual(expect.arrayContaining(['pub', 'zoo', 'cafe', 'hill', 'finish']));
		expect((await plan(null, {})).at(-1)!.id).toBe('finish');
		const short = ids(await plan(null, {}));
		expect(Math.abs(short.indexOf('pub') - short.indexOf('cafe'))).toBe(1);
		expect(ids(await plan(null, {}, { shortestOrder: false }))).toEqual(['pub', 'zoo', 'cafe', 'hill', 'finish']);
	});
	it('adds this phone’s unsent choices', () => {
		expect(withOwn({ interests: { Food: 2 }, needs: ['A'], driving: true }, { interests: ['Food', 'Art'], needs: ['B'], driving: false })).toEqual({ interests: { Food: 2, Art: 1 }, needs: ['A', 'B'], driving: false });
	});

	const play = async (events: HuntEvent[], c = ctx) => { const pkg = await make(4); return computeTeam(pkg, pkg.settings, c, events); };
	const made = { stops: [{ id: 'cafe' }, { id: 'pub', optional: true, flags: ['Not marked as child friendly'] }, { id: 'finish' }] };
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

describe('distance', () => {
	const at = (lng: number, id = String(lng)) => ({ id, location: { lat: -32, lng } });
	it('measures', () => {
		expect(km({ lat: -32.0553, lng: 115.7535 }, { lat: -31.9495, lng: 115.8618 })).toBeCloseTo(15.6, 0);
		expect([sayKm(0.012), sayKm(0.43), sayKm(3.14), sayKm(22.6)]).toEqual(['50 m', '450 m', '3.1 km', '23 km']);
	});
	it('untangles a route, and respects fixed ends', () => {
		const mixed = [3, 1, 4, 0, 2].map((n) => at(115 + n / 100));
		const line = shortOrder(mixed, { from: { lat: -32, lng: 114.9 } });
		expect(line.map((s) => s.location.lng)).toEqual([115, 115.01, 115.02, 115.03, 115.04]);
		expect(shortOrder(mixed, { from: { lat: -32, lng: 116 } })[0].location.lng).toBe(115.04);
		expect(totalKm(line)).toBeLessThan(totalKm(mixed));
	});
	it('never loses a stop, with or without coordinates', () => {
		const list = [...Array(40).keys()].map((i) => ({ id: String(i), location: i % 7 ? { lat: -32 + ((i * 37) % 11) / 50, lng: 115 + ((i * 53) % 13) / 50 } : {} }));
		const out = shortOrder(list, { loop: true });
		expect(out.map((s) => s.id).sort()).toEqual(list.map((s) => s.id).sort());
	});
});

describe('places settled per hunt', () => {
	const freo = { name: 'Freo', lat: -32.035, lng: 115.753 };
	const wembley = { name: 'Wembley', lat: -31.94, lng: 115.815 };
	const make = async () => {
		const r = parseRouteFile(town);
		Object.assign(r.stops[0], { choose: true, options: [freo, wembley] });
		Object.assign(r.stops[1], { choose: true, options: [] });
		r.stops[2].location = { name: 'City', lat: -31.953, lng: 115.857 };
		return compileRoute(r);
	};
	const where = (pkg: Awaited<ReturnType<typeof make>>, id = 'b1') => pkg.stops.find((s) => s.id === id)?.location.name;

	it('picks the nearest to the other stops, or to the hunt’s area', async () => {
		const pkg = await make();
		expect(where(applyPlaces(pkg, null))).toBe('Wembley');
		expect(where(applyPlaces(pkg, { area: { ...freo, name: 'x' }, places: {} }))).toBe('Freo');
	});
	it('lets the organiser choose, add somewhere else or leave it out', async () => {
		const pkg = await make();
		expect(where(applyPlaces(pkg, { area: null, places: { b1: freo } }))).toBe('Freo');
		expect(where(applyPlaces(pkg, { area: null, places: { b2: { name: 'Booked room' } } }), 'b2')).toBe('Booked room');
		expect(applyPlaces(pkg, { area: null, places: { b1: 'leave-out' } }).stops.map((s) => s.id)).not.toContain('b1');
	});
	it('drops ideas nobody settled, and reports them', async () => {
		const pkg = await make();
		expect(settle(pkg.stops, noPlaces()).map((x) => x.how)).toEqual(['auto', 'unsettled']);
		expect(applyPlaces(pkg, noPlaces()).stops.map((s) => s.id)).toEqual(['b1', 'b3', 'b4']);
	});
	it('freezes automatic choices so changing the area later moves nothing', async () => {
		const pkg = await make();
		const f = freeze(pkg.stops, noPlaces());
		expect(f.places).toEqual({ b1: wembley });
		expect(where(applyPlaces(pkg, { ...f, area: { ...freo, name: 'x' } }))).toBe('Wembley');
	});
	it('copes with options that have no coordinates', async () => {
		const [s] = (await make()).stops;
		const pick = (options: object[], area: object | null) => settle([{ ...s, options: options as never }], { area: area as never, places: {} })[0].place?.name;
		expect(pick([{ name: 'A' }, freo], { name: 'x', lat: -32, lng: 115.8 })).toBe('Freo');
		expect(pick([{ name: 'A' }, { name: 'B' }], null)).toBe('A');
	});
	it('in a set order, recommends whatever is least out of the way', async () => {
		const pkg = await make();
		const at = (id: string, lat: number, lng: number) => ({ ...pkg.stops[2], id, title: id, choose: false, location: { name: id, lat, lng } });
		const mid = { ...pkg.stops[0], id: 'm', title: 'm' };
		const route = [at('South', -32.056, 115.75), mid, at('North Freo', -32.03, 115.753), at('City', -31.95, 115.86), at('CBD', -31.951, 115.861), at('Subi', -31.945, 115.82)];
		const x = settle(route, noPlaces(), true)[0];
		expect(x.recommended).toMatchObject({ place: { name: 'Freo' }, reason: { kind: 'between', names: ['South', 'North Freo'] } });
		// In any order, it's the option closest to three other stops: here, around Subiaco and the city
		const loose = route.filter((s) => s.id !== 'South' && s.id !== 'North Freo');
		expect(settle(loose, noPlaces())[0].recommended).toMatchObject({ place: { name: 'Wembley' }, reason: { kind: 'near', names: ['Subi'] } });
	});
	it('ignores stops left out, and takes earlier choices into account', async () => {
		const pkg = await make();
		const fixed = { ...pkg.stops[2], id: 'f', location: { name: 'Near Wembley', lat: -31.941, lng: 115.816 } };
		const other = { ...pkg.stops[2], id: 'o', location: { name: 'Near Freo', lat: -32.036, lng: 115.754 } };
		const a = { ...pkg.stops[0], id: 'a' }, b = { ...pkg.stops[0], id: 'b' };
		expect(settle([a, b, fixed, other], { area: null, places: { f: 'leave-out' } }).map((x) => x.place?.name)).toEqual(['Freo', 'Freo']);
		expect(settle([a, b], { area: null, places: { a: wembley } })[1].place?.name).toBe('Wembley');
	});
	it('still recommends when the organiser chose differently, and only ever a listed option', async () => {
		const pkg = await make();
		const x = settle(pkg.stops, { area: null, places: { b1: freo } })[0];
		expect(x).toMatchObject({ how: 'manual', place: freo, recommended: { place: wembley } });
		expect(pkg.stops[0].options).toContainEqual(x.recommended!.place);
	});
	it('survives sharing', async () => {
		const r = parseRouteFile(town);
		Object.assign(r.stops[0], { choose: true, options: [freo] });
		expect(parseRouteFile(JSON.parse(JSON.stringify(toRouteFile(r)))).stops[0]).toMatchObject({ choose: true, options: [freo] });
	});
	it('drivers get their own limit', async () => {
		const pkg = await make();
		const s = { ...pkg.settings, flow: 'fixed' as const, personalise: 'auto' as const, stopCount: 2, maxKm: 0.5, driveKm: 100 };
		const stops = pkg.stops.slice(0, 3).map((x, i) => ({ ...x, mustDo: false, location: { name: '', lat: -32 + i / 10, lng: 115.8 } }));
		const optional = (driving: boolean) => buildPlan({ stops }, s, { ...noChoices(), driving }).stops.filter((x) => x.optional).length;
		expect([optional(false), optional(true)]).toEqual([1, 0]);
	});
});

describe('points and leaving things out', () => {
	const make = async () => {
		const r = parseRouteFile(town);
		r.stops[0].points = [{ id: 'p1', name: 'Lookout', lat: -31.96, lng: 115.84 }, { id: 'p2', name: 'Memorial' }];
		r.stops[0].challenges[0].pointId = 'p1';
		return r;
	};
	it('lets a hunt leave out any stop', async () => {
		const pkg = await compileRoute(await make());
		expect(applyPlaces(pkg, { area: null, places: { b3: 'leave-out' } }).stops.map((s) => s.id)).toEqual(['b1', 'b2', 'b4']);
		expect(applyPlaces(pkg, null).stops).toHaveLength(4);
	});
	it('takes a point’s challenges with it, and leaves the rest', async () => {
		const pkg = await compileRoute(await make());
		const s = applyPlaces(pkg, { area: null, places: { p1: 'leave-out' } }).stops[0];
		expect(s.points.map((p) => p.id)).toEqual(['p2']);
		expect(s.challenges.map((c) => c.id)).toEqual(['b1c2']);
	});
	it('still finishes with stops left out', async () => {
		const pkg = applyPlaces(await compileRoute(await make()), { area: null, places: { b1: 'leave-out', b4: 'leave-out' } });
		const s = computeTeam(pkg, { ...pkg.settings, flow: 'fixed' }, ctx, [ev('start', 0), ...['b2', 'b3'].map((x) => ev('org_skip_stop', 1, { stop: x }))]);
		expect(s.finishedAt).not.toBeNull();
	});
	it('keeps points linked when shared and cloned', async () => {
		const r = await make();
		const shared = parseRouteFile(JSON.parse(JSON.stringify(toRouteFile(r))));
		expect(shared.stops[0].challenges[0].pointId).toBe('p1');
		const c = cloneRoute(r);
		expect(c.stops[0].points[0].id).not.toBe('p1');
		expect(c.stops[0].challenges[0].pointId).toBe(c.stops[0].points[0].id);
	});
	it('uses a point for distance when the stop has no pin', () => {
		expect(totalKm([{ location: {}, points: [{}, { lat: -32, lng: 115.8 }] }, { location: { lat: -32, lng: 115.9 } }])).toBeGreaterThan(5);
	});
});
