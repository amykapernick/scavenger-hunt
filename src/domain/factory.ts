import type { Challenge, ChallengeKind, RouteContent, RouteFile, RouteSettings, Stop, StopLocation } from './types';

export const uid = () => crypto.randomUUID();
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const randomCode = (n = 8) => {
	let out = '';
	while (out.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n))) if (b < 248 && out.length < n) out += ALPHABET[b % 31];
	return out;
};

export const defaultSettings = (): RouteSettings => ({
	flow: 'fixed', pinLastStop: true, scoring: 'points', wrongPenalty: 0, hintPenaltySec: 120, skipPenaltySec: 600, allowSkip: true, askLocation: false, personalise: 'off', stopCount: null, maxKm: 2, driveKm: 5, shortestOrder: true,
});

export const INTERESTS = ['Sightseeing', 'Food', 'Drink', 'Exploring', 'Activities', 'Walking', 'History', 'Nature', 'Art', 'Animals', 'Shopping', 'Photo spots'];
export const NEEDS = ['Child friendly', 'Low walking', 'Step-free', 'Dog friendly', 'Alcohol-free', 'Free entry', 'Toilets nearby', 'Indoors'];

export const newChallenge = (kind: ChallengeKind = 'text'): Challenge => {
	const base = { id: uid(), title: '', prompt: '', points: 10, required: true, hints: [] };
	switch (kind) {
		case 'text': return { ...base, kind, answers: [''] };
		case 'number': return { ...base, kind, answer: 0, tolerance: 0 };
		case 'choice': { const options = [{ id: uid(), label: '' }, { id: uid(), label: '' }]; return { ...base, kind, options, correct: options[0].id }; }
		case 'qr': return { ...base, kind, code: randomCode(10) };
		case 'photo': return { ...base, kind };
		case 'cipher': return { ...base, kind, cipher: 'caesar', key: '3', message: '', answers: [] };
	}
};

export const newStop = (): Stop => ({
	id: uid(), title: '', clue: '', gate: null, location: { name: '' }, choose: false, options: [], points: [], body: '', challenges: [], outro: '', next: { type: 'next' }, durationMin: null, mustDo: false, interests: [], needs: [],
});

export const newRoute = (name = 'New route'): RouteContent => ({
	name, description: '', theme: { primary: '#275942', accent: '#ffb52e', background: '#f6f3e9', emoji: '🧭' },
	settings: defaultSettings(), interests: [...INTERESTS], needs: [...NEEDS], stops: [], finishMessage: 'You made it! Well played.',
});

/** Copy with new ids throughout, so QR codes and progress never clash with the original. */
export const cloneRoute = (r: RouteContent, name?: string, newCodes = false): RouteContent => {
	const copy = structuredClone(r);
	const map = new Map<string, string>();
	const swap = (id: string) => { if (!map.has(id)) map.set(id, uid()); return map.get(id)!; };
	const challenge = (c: Challenge) => {
		c.id = swap(c.id);
		if (c.pointId) c.pointId = swap(c.pointId);
		c.hints.forEach((h) => { h.id = uid(); });
		if (c.kind === 'choice') { c.options.forEach((o) => { o.id = swap(o.id); }); if (c.correct) c.correct = swap(c.correct); }
		if (c.kind === 'qr' && newCodes) c.code = randomCode(10);
	};
	for (const s of copy.stops) { s.id = swap(s.id); for (const p of s.points ?? []) p.id = p.id ? swap(p.id) : uid(); if (s.gate) challenge(s.gate); s.challenges.forEach(challenge); }
	for (const s of copy.stops) {
		const n = s.next;
		if (n.type === 'goto') n.stopId = swap(n.stopId);
		if (n.type === 'branch') {
			n.challengeId = swap(n.challengeId);
			n.cases = Object.fromEntries(Object.entries(n.cases).filter(([, v]) => v).map(([k, v]) => [swap(k), swap(v)]));
			if (n.fallback) n.fallback = swap(n.fallback);
		}
	}
	if (name) copy.name = name;
	return copy;
};

const str = (v: unknown, d = '') => typeof v === 'string' ? v : d;
const num = (v: unknown, d = 0) => typeof v === 'number' && Number.isFinite(v) ? v : d;
const arr = (v: unknown): any[] => Array.isArray(v) ? v : [];
const texts = (v: unknown) => [...new Set(arr(v).filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, 40)).filter(Boolean))].slice(0, 40);
const colour = (v: unknown, d: string) => /^#[0-9a-f]{6}$/i.test(str(v)) ? str(v) : d;
const image = (v: unknown) => /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/]|data:image\/(png|jpeg|webp|gif);base64,)/.test(str(v)) ? str(v) : undefined;

export const readPlace = (l: any): StopLocation => ({ ...(typeof l?.id === 'string' && l.id && { id: l.id }), ...(Array.isArray(l?.tags) && l.tags.length && { tags: texts(l.tags) }), name: str(l?.name), address: str(l?.address) || undefined, lat: typeof l?.lat === 'number' ? l.lat : null, lng: typeof l?.lng === 'number' ? l.lng : null });

const readChallenge = (c: any): Challenge => {
	if (!['text', 'number', 'choice', 'qr', 'photo', 'cipher'].includes(c?.kind)) throw new Error(`Unknown challenge type “${String(c?.kind)}”`);
	const base = {
		id: str(c.id) || uid(), title: str(c.title), prompt: str(c.prompt), image: image(c.image), points: num(c.points), required: c.required !== false,
		hints: arr(c.hints).map((h) => ({ id: str(h?.id) || uid(), text: str(h?.text), cost: num(h?.cost) })),
		...(typeof c.pointId === 'string' && c.pointId && { pointId: c.pointId }),
	};
	const strings = (v: unknown) => arr(v).filter((x): x is string => typeof x === 'string');
	switch (c.kind as ChallengeKind) {
		case 'text': return { ...base, kind: 'text', answers: strings(c.answers) };
		case 'number': return { ...base, kind: 'number', answer: num(c.answer), tolerance: num(c.tolerance) };
		case 'choice': return { ...base, kind: 'choice', options: arr(c.options).map((o) => ({ id: str(o?.id) || uid(), label: str(o?.label) })), correct: typeof c.correct === 'string' ? c.correct : null };
		case 'qr': return { ...base, kind: 'qr', code: str(c.code) || randomCode(10) };
		case 'photo': return { ...base, kind: 'photo' };
		case 'cipher': {
			const kinds = ['caesar', 'vigenere', 'atbash', 'a1z26', 'morse', 'reverse', 'anagram', 'binary'];
			if (!kinds.includes(c.cipher)) throw new Error(`Unknown cipher “${String(c.cipher)}”`);
			return { ...base, kind: 'cipher', cipher: c.cipher, key: str(c.key), message: str(c.message), answers: strings(c.answers) };
		}
	}
};

/** Files and links come from other people, so rebuild field by field rather than trusting them. */
export const parseRouteFile = (input: unknown): RouteContent => {
	const f = input as Partial<RouteFile> | null;
	if (!f || f.format !== 'scavenger-hunt-route') throw new Error('That isn’t a scavenger hunt route');
	if (f.formatVersion !== 1) throw new Error('That route was made with a newer version of the app. Update your install first.');
	const r = f.route as any;
	if (!r || !Array.isArray(r.stops)) throw new Error('That route file is incomplete');
	const base = newRoute(str(r.name, 'Imported route'));
	const t = r.theme ?? {};
	const s = r.settings ?? {};
	return {
		...base,
		description: str(r.description),
		finishMessage: str(r.finishMessage, base.finishMessage),
		theme: { primary: colour(t.primary, base.theme.primary), accent: colour(t.accent, base.theme.accent), background: colour(t.background, base.theme.background), emoji: str(t.emoji, '🧭').slice(0, 8), logo: image(t.logo), cover: image(t.cover) },
		settings: {
			flow: ['fixed', 'rotated', 'branching'].includes(s.flow) ? s.flow : 'fixed',
			scoring: ['points', 'time', 'none'].includes(s.scoring) ? s.scoring : 'points',
			pinLastStop: s.pinLastStop !== false, allowSkip: s.allowSkip !== false, askLocation: s.askLocation === true,
			personalise: ['auto', 'approve'].includes(s.personalise) ? s.personalise : 'off',
			stopCount: Number.isInteger(s.stopCount) && s.stopCount > 0 ? s.stopCount : null,
			maxKm: s.maxKm === undefined ? base.settings.maxKm : typeof s.maxKm === 'number' && s.maxKm > 0 ? s.maxKm : null,
			driveKm: s.driveKm === undefined ? base.settings.driveKm : typeof s.driveKm === 'number' && s.driveKm > 0 ? s.driveKm : null,
			shortestOrder: s.shortestOrder !== false,
			wrongPenalty: num(s.wrongPenalty), hintPenaltySec: num(s.hintPenaltySec, 120), skipPenaltySec: num(s.skipPenaltySec, 600),
		},
		interests: Array.isArray(r.interests) ? texts(r.interests) : base.interests,
		needs: Array.isArray(r.needs) ? texts(r.needs) : base.needs,
		stops: r.stops.map((x: any): Stop => {
			const n = x?.next ?? {};
			const next: Stop['next'] = n.type === 'goto' ? { type: 'goto', stopId: str(n.stopId) }
				: n.type === 'finish' ? { type: 'finish' }
					: n.type === 'branch' ? { type: 'branch', challengeId: str(n.challengeId), cases: Object.fromEntries(Object.entries(n.cases ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string')), fallback: str(n.fallback) || null }
						: { type: 'next' };
			return {
				id: str(x?.id) || uid(), title: str(x?.title), clue: str(x?.clue), clueImage: image(x?.clueImage), gate: x?.gate ? readChallenge(x.gate) : null,
				location: readPlace(x?.location), choose: x?.choose === true, options: arr(x?.options).map(readPlace).slice(0, 30), points: arr(x?.points).map((p) => ({ ...readPlace(p), id: str(p?.id) || uid() })).slice(0, 30),
				body: str(x?.body), image: image(x?.image), challenges: arr(x?.challenges).map(readChallenge), outro: str(x?.outro), next,
				durationMin: typeof x?.durationMin === 'number' && x.durationMin > 0 ? x.durationMin : null, mustDo: x?.mustDo === true, interests: texts(x?.interests), needs: texts(x?.needs),
			};
		}),
	};
};

export const toRouteFile = (route: RouteContent): RouteFile => ({ format: 'scavenger-hunt-route', formatVersion: 1, route });

/** Visit every image field, replacing it with the callback's result. */
export const mapImages = async (route: RouteContent, fn: (src: string) => Promise<string | undefined>): Promise<RouteContent> => {
	const r = structuredClone(route);
	const on = async <K extends string>(o: { [k in K]?: string }, k: K) => { if (o[k]) o[k] = await fn(o[k]!) as any; };
	await on(r.theme, 'logo');
	await on(r.theme, 'cover');
	for (const s of r.stops) {
		await on(s, 'clueImage');
		await on(s, 'image');
		for (const c of [...(s.gate ? [s.gate] : []), ...s.challenges]) await on(c, 'image');
	}
	return r;
};
