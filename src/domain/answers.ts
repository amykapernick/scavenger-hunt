import type { Check, PlayerChallenge } from './types';

/**
 * Answers have to be checkable with no signal, so they ship to the phone. Hashing
 * stops casual peeking; someone determined could still brute force a short answer.
 */
export const normalise = (s: string) => {
	const flat = s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
	return flat.replace(/^\s*(the|an|a)\s+(?=\S)/, '').replace(/[^\p{L}\p{N}]/gu, '');
};

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((n) => n.toString(16).padStart(2, '0')).join('');

export const hashAnswer = async (value: string, salt: string) => {
	const enc = new TextEncoder();
	const key = await crypto.subtle.importKey('raw', enc.encode(value), 'PBKDF2', false, ['deriveBits']);
	return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 20_000 }, key, 256));
};

export const makeHashCheck = async (answers: string[], salt: string, exact = false): Promise<Check> => {
	const values = [...new Set(answers.map((a) => exact ? a.trim() : normalise(a)).filter(Boolean))];
	return { type: 'hash', salt, hashes: await Promise.all(values.map((v) => hashAnswer(v, salt))) };
};

export const makeNumberCheck = (answer: number, tolerance: number): Check => ({ type: 'number', enc: btoa(JSON.stringify([answer, tolerance])) });

export const parseNumber = (s: string) => {
	const cleaned = s.replace(/[\s,]/g, '');
	return cleaned === '' ? NaN : Number(cleaned);
};

export const checkAnswer = async (challenge: PlayerChallenge, value: string): Promise<boolean> => {
	const c = challenge.check;
	if (c.type === 'any') return true;
	if (c.type === 'number') {
		const [answer, tolerance] = JSON.parse(atob(c.enc)) as [number, number];
		const n = parseNumber(value);
		return Number.isFinite(n) && Math.abs(n - answer) <= tolerance + 1e-9;
	}
	const v = challenge.kind === 'qr' || challenge.kind === 'choice' ? value.trim() : normalise(value);
	return v !== '' && c.hashes.includes(await hashAnswer(v, c.salt));
};
