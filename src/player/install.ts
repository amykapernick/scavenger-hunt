/** Chrome offers this once, early, so catch it at startup and keep it until the page asks. */
export interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
let saved: InstallEvent | null = null;
const listeners = new Set<() => void>();
const set = (e: InstallEvent | null) => { saved = e; listeners.forEach((f) => f()); };

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); set(e as InstallEvent); });
window.addEventListener('appinstalled', () => set(null));

export const getInstall = () => saved;
export const clearInstall = () => set(null);
export const onInstall = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
