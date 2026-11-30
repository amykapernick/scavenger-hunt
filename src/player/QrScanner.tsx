import { useEffect, useRef, useState } from 'react';

/** Decodes on the phone, so it works with no signal. iOS has no built-in reader, hence jsQR. */
export default function QrScanner({ onCode }: { onCode: (text: string) => void }) {
	const video = useRef<HTMLVideoElement>(null);
	const cb = useRef(onCode);
	cb.current = onCode;
	const [error, setError] = useState('');
	useEffect(() => {
		let stream: MediaStream | null = null;
		let frame = 0;
		let stopped = false;
		let last = '';
		let lastTime = 0;
		void (async () => {
			try {
				const { default: jsQR } = await import('jsqr');
				stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
				if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
				const v = video.current!;
				v.srcObject = stream;
				await v.play();
				const canvas = document.createElement('canvas');
				const g = canvas.getContext('2d', { willReadFrequently: true })!;
				const tick = (t: number) => {
					if (stopped) return;
					frame = requestAnimationFrame(tick);
					if (t - lastTime < 150 || !v.videoWidth) return;
					lastTime = t;
					const k = Math.min(1, 640 / v.videoWidth);
					canvas.width = v.videoWidth * k;
					canvas.height = v.videoHeight * k;
					g.drawImage(v, 0, 0, canvas.width, canvas.height);
					const img = g.getImageData(0, 0, canvas.width, canvas.height);
					const hit = jsQR(img.data, img.width, img.height);
					if (!hit?.data) { last = ''; return; }
					// Held on the same code: report it once.
					if (hit.data !== last) { last = hit.data; cb.current(hit.data); }
				};
				frame = requestAnimationFrame(tick);
			} catch {
				if (!stopped) setError('Couldn’t open the camera. Allow camera access, or type the code printed under the QR code.');
			}
		})();
		return () => { stopped = true; cancelAnimationFrame(frame); stream?.getTracks().forEach((t) => t.stop()); };
	}, []);
	return error ? <p role="alert">{error}</p> : <video ref={video} className="scanner" muted playsInline aria-label="Camera view" />;
}
