import { Button, Notice, useAction } from '../ui/kit';
import { uploadImage } from './api';

export default function ImageField({ label, value, onChange }: { label: string; value?: string; onChange: (v: string | undefined) => void }) {
	const { busy, error, run } = useAction();
	return (
		<div className="field">
			<span className="label">{label}</span>
			{value && <img className="preview" src={value} alt="" />}
			<span className="actions">
				<label className="btn btn-plain">{busy ? 'Uploading…' : value ? 'Replace' : 'Choose image'}<input type="file" accept="image/*" className="visually-hidden" disabled={busy} aria-label={label} onChange={(e) => { const f = e.target.files?.[0]; if (f) void run(async () => onChange(await uploadImage(f))); e.target.value = ''; }} /></label>
				{value && <Button tone="plain" onClick={() => onChange(undefined)}>Remove</Button>}
			</span>
			{error && <Notice tone="error">{error}</Notice>}
		</div>
	);
}
