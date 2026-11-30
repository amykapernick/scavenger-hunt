import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';

export const Button = ({ tone = 'primary', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'accent' | 'plain' | 'danger' }) =>
	<button type="button" {...p} className={`btn btn-${tone} ${className}`} />;

export const Field = ({ label, help, children }: { label: string; help?: string; children: (p: { id: string; 'aria-describedby'?: string }) => ReactNode }) => {
	const id = useId();
	return (
		<div className="field">
			<label htmlFor={id}>{label}</label>
			{children({ id, 'aria-describedby': help ? `${id}-h` : undefined })}
			{help && <small id={`${id}-h`}>{help}</small>}
		</div>
	);
};

export const Text = ({ label, help, value, onChange, area, ...p }: { label: string; help?: string; value: string; onChange: (v: string) => void; area?: boolean; type?: string; placeholder?: string; required?: boolean; autoComplete?: string; maxLength?: number; minLength?: number }) => (
	<Field label={label} help={help}>
		{(f) => area
			? <textarea {...f} rows={3} value={value} placeholder={p.placeholder} onChange={(e) => onChange(e.target.value)} />
			: <input {...f} {...p} value={value} onChange={(e) => onChange(e.target.value)} />}
	</Field>
);

/** Keeps what's typed as text, so "-", "" and "1." don't fight the user. */
export const Num = ({ label, help, value, onChange, step, min }: { label: string; help?: string; value: number | null; onChange: (v: number | null) => void; step?: number | 'any'; min?: number }) => {
	const [text, setText] = useState(value === null ? '' : String(value));
	useEffect(() => { setText((t) => (t === '' ? null : Number(t)) === value ? t : value === null ? '' : String(value)); }, [value]);
	return (
		<Field label={label} help={help}>
			{(f) => <input {...f} type="number" inputMode="decimal" step={step} min={min} value={text} onChange={(e) => {
				setText(e.target.value);
				onChange(e.target.value === '' || !Number.isFinite(Number(e.target.value)) ? null : Number(e.target.value));
			}} />}
		</Field>
	);
};

export const Select = <T extends string>({ label, help, value, onChange, options }: { label: string; help?: string; value: T; onChange: (v: T) => void; options: [T, string][] }) => (
	<Field label={label} help={help}>
		{(f) => <select {...f} value={value} onChange={(e) => onChange(e.target.value as T)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
	</Field>
);

export const Check = ({ label, help, checked, onChange }: { label: string; help?: string; checked: boolean; onChange: (v: boolean) => void }) => {
	const id = useId();
	return (
		<div className="check">
			<input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby={help ? `${id}-h` : undefined} />
			<label htmlFor={id}>{label}</label>
			{help && <small id={`${id}-h`}>{help}</small>}
		</div>
	);
};

export const Modal = ({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) => {
	const ref = useRef<HTMLDialogElement>(null);
	useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
	return (
		<dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
			<header className="row"><h2>{title}</h2><Button tone="plain" onClick={onClose}>Close</Button></header>
			{children}
		</dialog>
	);
};

export const Notice = ({ tone = 'info', children }: { tone?: 'info' | 'error' | 'good'; children: ReactNode }) => <div className={`notice notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>;

/** Plain text with paragraphs, line breaks and tappable links. Never HTML. */
export const Prose = ({ text }: { text: string }) => <>{text.split(/\n{2,}/).filter((p) => p.trim()).map((p, i) => (
	<p key={i} className="prose">{p.split(/(https?:\/\/[^\s<>"')]+)/).map((bit, j) => j % 2 ? <a key={j} href={bit} target="_blank" rel="noreferrer">{bit}</a> : bit)}</p>
))}</>;

export const formatTime = (sec: number) => {
	const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = Math.floor(sec % 60);
	return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(s).padStart(2, '0')}s`;
};

export const errorText = (e: unknown) => {
	const m = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
	return /fetch|network/i.test(m) ? 'Couldn’t reach the server. Check your connection and try again.' : m;
};

/** Run an async action with busy and error state. */
export const useAction = () => {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const run = async (fn: () => Promise<unknown>) => {
		setBusy(true);
		setError(null);
		try { await fn(); return true; } catch (e) { setError(errorText(e)); return false; } finally { setBusy(false); }
	};
	return { busy, error, run, setError };
};
