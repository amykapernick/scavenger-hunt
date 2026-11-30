import { useState, useSyncExternalStore } from 'react';
import { Button } from '../ui/kit';
import { clearInstall, getInstall, onInstall } from './install';

const KEY = 'hunt-install-dismissed';
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
// iPads say they're Macs, but Macs have no touch screen.
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/**
 * An app on the iPhone home screen has its own storage, separate from Safari, so it
 * starts signed out. Players need their team code to join again there.
 */
export default function InstallPrompt() {
	const event = useSyncExternalStore(onInstall, getInstall);
	const [hidden, setHidden] = useState(() => localStorage.getItem(KEY) === '1');
	const ios = isIos();
	if (hidden || standalone() || (!event && !ios)) return null;
	const dismiss = () => { localStorage.setItem(KEY, '1'); setHidden(true); };
	return (
		<section className="notice" aria-label="Add to home screen">
			<strong>📲 Add this to your home screen</strong>
			{ios
				? <p>Do this before you start, so your phone keeps the hunt. Tap Share, then <b>Add to Home Screen</b>. Open it from there and join again with your team code.</p>
				: <p>It opens like an app and is safer to use without signal.</p>}
			<div className="actions">
				{event && <Button onClick={() => void event.prompt().then(() => event.userChoice).then(clearInstall, clearInstall)}>Add it</Button>}
				<Button tone="plain" onClick={dismiss}>Not now</Button>
			</div>
		</section>
	);
}
