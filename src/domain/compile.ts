import { encipher } from './ciphers';
import { makeHashCheck, makeNumberCheck, normalise } from './answers';
import type { Challenge, Check, PlayerChallenge, PlayerPackage, RouteContent, Stop } from './types';

const compileCheck = async (c: Challenge): Promise<Check> => {
	switch (c.kind) {
		case 'text': return makeHashCheck(c.answers, c.id);
		case 'number': return makeNumberCheck(c.answer, c.tolerance);
		case 'choice': return c.correct === null ? { type: 'any' } : makeHashCheck([c.correct], c.id, true);
		case 'qr': return makeHashCheck([c.code], c.id, true);
		case 'cipher': return makeHashCheck(c.answers.some((a) => normalise(a)) ? c.answers : [c.message], c.id);
		case 'photo': return { type: 'any' };
	}
};

const compileChallenge = async (c: Challenge): Promise<PlayerChallenge> => ({
	id: c.id, kind: c.kind, title: c.title, prompt: c.prompt, image: c.image, points: c.points, required: c.required, hints: c.hints, pointId: c.pointId,
	...(c.kind === 'choice' && { options: c.options }),
	...(c.kind === 'cipher' && { cipherText: encipher(c.cipher, c.message, c.key) }),
	check: await compileCheck(c),
});

/** Turn an editable route into what players download: no plain answers. */
export const compileRoute = async (route: RouteContent): Promise<PlayerPackage> => ({
	...route,
	stops: await Promise.all(route.stops.map(async (s) => ({
		...s,
		gate: s.gate && await compileChallenge(s.gate),
		challenges: await Promise.all(s.challenges.map(compileChallenge)),
	}))),
});

export interface Problem { stopId: string | null; message: string }

const challengeProblems = (c: Challenge): string[] => {
	const out: string[] = [];
	const name = c.title || 'Untitled challenge';
	if (!c.title.trim()) out.push('A challenge has no title');
	if (c.kind === 'text' && !c.answers.some((a) => normalise(a))) out.push(`${name}: add at least one answer`);
	if (c.kind === 'number' && !Number.isFinite(c.answer)) out.push(`${name}: the answer must be a number`);
	if (c.kind === 'qr' && !c.code.trim()) out.push(`${name}: the QR code is empty`);
	if (c.kind === 'cipher') {
		if (!normalise(c.message)) out.push(`${name}: add a message to encode`);
		if (c.cipher === 'caesar' && !((parseInt(c.key, 10) || 0) % 26)) out.push(`${name}: choose a shift from 1 to 25`);
		if (c.cipher === 'vigenere' && !/[a-z]/i.test(c.key)) out.push(`${name}: add a keyword`);
		if (normalise(encipher(c.cipher, c.message, c.key)) === normalise(c.message)) out.push(`${name}: the encoded message is the same as the original`);
	}
	if (c.kind === 'choice') {
		if (c.options.filter((o) => o.label.trim()).length < 2) out.push(`${name}: add at least two options`);
		if (c.correct !== null && !c.options.some((o) => o.id === c.correct)) out.push(`${name}: mark the correct option`);
	}
	return out;
};

const targets = (s: Stop): string[] => s.next.type === 'goto' ? [s.next.stopId]
	: s.next.type === 'branch' ? [...Object.values(s.next.cases), ...(s.next.fallback ? [s.next.fallback] : [])].filter(Boolean) : [];

export const validateRoute = (r: RouteContent): Problem[] => {
	const out: Problem[] = [];
	if (!r.name.trim()) out.push({ stopId: null, message: 'Give the route a name' });
	if (!r.stops.length) out.push({ stopId: null, message: 'Add at least one stop' });
	const ids = new Set(r.stops.map((s) => s.id));
	if (r.settings.flow === 'branching' && r.settings.personalise !== 'off') out.push({ stopId: null, message: 'Branching routes can’t be personalised. Choose a fixed or rotated order, or turn personalising off' });
	r.stops.forEach((s, i) => {
		const add = (message: string) => out.push({ stopId: s.id, message });
		if (!s.title.trim()) add('Give the stop a title');
		[...(s.gate ? [s.gate] : []), ...s.challenges].flatMap(challengeProblems).forEach(add);
		if (s.gate && s.gate.kind === 'photo') add('A photo can’t unlock a stop, as any photo would pass');
		if (r.settings.flow !== 'branching') return;
		if (targets(s).some((t) => !ids.has(t))) add('The next stop it points to no longer exists');
		if (s.next.type === 'branch') {
			const { challengeId } = s.next;
			const c = s.challenges.find((x) => x.id === challengeId);
			if (!c || c.kind !== 'choice') add('Branching needs a multiple choice challenge at this stop');
			else if (!c.required) add(`${c.title || 'The branching choice'} must be required`);
		}
		const next = s.next.type === 'next' ? (r.stops[i + 1] ? [r.stops[i + 1].id] : []) : targets(s);
		const seen = new Set<string>();
		const stack = [...next];
		while (stack.length) {
			const id = stack.pop()!;
			if (id === s.id) { add('This stop loops back to itself, so teams could never finish'); break; }
			if (seen.has(id)) continue;
			seen.add(id);
			const j = r.stops.findIndex((x) => x.id === id);
			if (j >= 0) stack.push(...(r.stops[j].next.type === 'next' ? (r.stops[j + 1] ? [r.stops[j + 1].id] : []) : targets(r.stops[j])));
		}
	});
	return out;
};
