import type { CSSProperties } from 'react';
import type { Theme } from '../domain/types';

const lum = (hex: string) => {
	const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
	const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
	return (x + 0.05) / (y + 0.05);
};
/** Whichever of near-black and white reads better on a colour. */
export const textOn = (hex: string) => contrast(hex, '#ffffff') >= contrast(hex, '#17201b') ? '#ffffff' : '#17201b';

export const themeVars = (t: Theme): CSSProperties => ({
	'--primary': t.primary, '--on-primary': textOn(t.primary), '--accent': t.accent, '--on-accent': textOn(t.accent), '--bg': t.background, '--on-bg': textOn(t.background),
	// Used for coloured text on white cards, so it has to be readable there
	'--primary-text': contrast(t.primary, '#ffffff') >= 4.5 ? t.primary : '#17201b',
} as CSSProperties);
