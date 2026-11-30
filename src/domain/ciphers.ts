import type { CipherKind } from './types';

const MORSE: Record<string, string> = {
	a: '.-', b: '-...', c: '-.-.', d: '-..', e: '.', f: '..-.', g: '--.', h: '....', i: '..', j: '.---', k: '-.-', l: '.-..', m: '--',
	n: '-.', o: '---', p: '.--.', q: '--.-', r: '.-.', s: '...', t: '-', u: '..-', v: '...-', w: '.--', x: '-..-', y: '-.--', z: '--..',
	0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
};

export const CIPHERS: Record<CipherKind, { label: string; keyLabel?: string; help: string }> = {
	caesar: { label: 'Caesar shift', keyLabel: 'Shift (1–25)', help: 'Each letter moves along the alphabet.' },
	vigenere: { label: 'Vigenère', keyLabel: 'Keyword', help: 'Shifted by a repeating keyword. Teams need to find the keyword.' },
	atbash: { label: 'Atbash', help: 'A becomes Z, B becomes Y…' },
	a1z26: { label: 'Numbers (A=1)', help: 'Each letter becomes its place in the alphabet.' },
	morse: { label: 'Morse code', help: 'Dots and dashes, / between words.' },
	reverse: { label: 'Reversed', help: 'Written backwards.' },
	anagram: { label: 'Anagram', help: 'The letters of each word are shuffled.' },
	binary: { label: 'Binary', help: 'Each character as 8 bits.' },
};

const shift = (c: string, by: number) => {
	const base = c >= 'a' && c <= 'z' ? 97 : c >= 'A' && c <= 'Z' ? 65 : 0;
	return base ? String.fromCharCode(((c.charCodeAt(0) - base + by) % 26 + 26) % 26 + base) : c;
};

/** Shuffle that always gives the same result, so republishing doesn't change the puzzle. */
const scramble = (word: string) => {
	const chars = [...word];
	if (new Set(chars).size < 2) return word;
	let seed = [...word].reduce((n, c) => (n * 31 + c.codePointAt(0)!) >>> 0, 7);
	for (let tries = 0; tries < 20; tries++) {
		for (let i = chars.length - 1; i > 0; i--) {
			seed = (seed * 1664525 + 1013904223) >>> 0;
			const j = Math.floor((seed / 2 ** 32) * (i + 1));
			[chars[i], chars[j]] = [chars[j], chars[i]];
		}
		if (chars.join('') !== word) break;
	}
	return chars.join('');
};

export const encipher = (kind: CipherKind, text: string, key = ''): string => {
	const words = text.trim().split(/\s+/);
	switch (kind) {
		case 'caesar': return [...text].map((c) => shift(c, parseInt(key, 10) || 0)).join('');
		case 'vigenere': {
			const k = key.toLowerCase().replace(/[^a-z]/g, '');
			if (!k) return text;
			let i = 0;
			return [...text].map((c) => /[a-z]/i.test(c) ? shift(c, k.charCodeAt(i++ % k.length) - 97) : c).join('');
		}
		case 'atbash': return [...text].map((c) => /[a-z]/.test(c) ? String.fromCharCode(219 - c.charCodeAt(0)) : /[A-Z]/.test(c) ? String.fromCharCode(155 - c.charCodeAt(0)) : c).join('');
		case 'a1z26': return words.map((w) => [...w.toLowerCase()].filter((c) => /[a-z0-9]/.test(c)).map((c) => /[a-z]/.test(c) ? c.charCodeAt(0) - 96 : `(${c})`).join('-')).filter(Boolean).join('  /  ');
		case 'morse': return words.map((w) => [...w.toLowerCase()].map((c) => MORSE[c]).filter(Boolean).join(' ')).filter(Boolean).join(' / ');
		case 'reverse': return [...text].reverse().join('');
		case 'anagram': return words.map((w) => scramble(w.toUpperCase().replace(/[^\p{L}\p{N}]/gu, ''))).join('  ');
		case 'binary': return [...new TextEncoder().encode(text)].map((b) => b.toString(2).padStart(8, '0')).join(' ');
	}
};
