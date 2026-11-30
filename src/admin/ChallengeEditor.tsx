import { CIPHERS, encipher } from '../domain/ciphers';
import { newChallenge, randomCode, uid } from '../domain/factory';
import type { Challenge, ChallengeKind, CipherKind } from '../domain/types';
import { Button, Check, Field, Num, Select, Text } from '../ui/kit';
import ImageField from './ImageField';

export const KINDS: [ChallengeKind, string][] = [['text', 'Text answer'], ['number', 'Number'], ['choice', 'Multiple choice'], ['cipher', 'Cipher or puzzle'], ['qr', 'Scan a QR code'], ['photo', 'Photo upload']];

const Answers = ({ label, help, value, onChange }: { label: string; help: string; value: string[]; onChange: (v: string[]) => void }) => (
	<Field label={label} help={help}>{(f) => <textarea {...f} rows={2} value={value.join('\n')} onChange={(e) => onChange(e.target.value.split('\n'))} />}</Field>
);

export default function ChallengeEditor({ value: c, onChange, gate }: { value: Challenge; onChange: (c: Challenge) => void; gate?: boolean }) {
	const set = (patch: Record<string, unknown>) => onChange({ ...c, ...patch } as Challenge);
	// Keep the shared fields (and id) when switching type.
	const setKind = (kind: ChallengeKind) => { const { id: _i, title: _t, prompt: _p, points: _o, required: _r, hints: _h, pointId: _w, ...rest } = newChallenge(kind); onChange({ id: c.id, title: c.title, prompt: c.prompt, image: c.image, points: c.points, required: c.required, hints: c.hints, pointId: c.pointId, ...rest } as Challenge); };
	return (
		<div className="stack">
			<div className="grid">
				<Select label="Type" value={c.kind} onChange={setKind} options={gate ? KINDS.filter(([k]) => k !== 'photo') : KINDS} />
				<Text label="Title" value={c.title} onChange={(title) => set({ title })} />
				<Num label="Points" value={c.points} onChange={(v) => set({ points: v ?? 0 })} />
			</div>
			<Text label="Instructions" area value={c.prompt} onChange={(prompt) => set({ prompt })} />
			{c.kind === 'text' && <Answers label="Accepted answers" help="One per line. Capitals, punctuation, accents and a leading “the” or “a” are ignored." value={c.answers} onChange={(answers) => set({ answers })} />}
			{c.kind === 'number' && <div className="grid"><Num label="Answer" step="any" value={Number.isFinite(c.answer) ? c.answer : null} onChange={(v) => set({ answer: v ?? NaN })} /><Num label="Allow within ±" step="any" min={0} value={c.tolerance} onChange={(v) => set({ tolerance: v ?? 0 })} /></div>}
			{c.kind === 'choice' && (
				<fieldset>
					<legend>Options</legend>
					{c.options.map((o, i) => (
						<div key={o.id} className="row">
							<label className="radio"><input type="radio" name={`correct-${c.id}`} checked={c.correct === o.id} onChange={() => set({ correct: o.id })} /> Correct</label>
							<input aria-label={`Option ${i + 1}`} value={o.label} onChange={(e) => set({ options: c.options.map((x) => x.id === o.id ? { ...x, label: e.target.value } : x) })} />
							<Button tone="plain" aria-label={`Remove option ${i + 1}`} disabled={c.options.length <= 2} onClick={() => set({ options: c.options.filter((x) => x.id !== o.id), correct: c.correct === o.id ? null : c.correct })}>✕</Button>
						</div>
					))}
					<Button tone="plain" onClick={() => set({ options: [...c.options, { id: uid(), label: '' }] })}>Add option</Button>
					{!gate && <Check label="Any choice is fine" help="Use this to let teams choose which way to go next." checked={c.correct === null} onChange={(v) => set({ correct: v ? null : c.options[0].id })} />}
				</fieldset>
			)}
			{c.kind === 'cipher' && (
				<>
					<div className="grid">
						<Select label="Cipher" help={CIPHERS[c.cipher].help} value={c.cipher} onChange={(cipher: CipherKind) => set({ cipher, key: cipher === 'caesar' ? '3' : '' })} options={Object.entries(CIPHERS).map(([k, v]) => [k as CipherKind, v.label])} />
						{CIPHERS[c.cipher].keyLabel && <Text label={CIPHERS[c.cipher].keyLabel!} value={c.key} onChange={(key) => set({ key })} />}
					</div>
					<Text label="Message to encode" area value={c.message} onChange={(message) => set({ message })} />
					{c.message && <div><span className="label">Teams see</span><pre className="cipher">{encipher(c.cipher, c.message, c.key)}</pre></div>}
					<Answers label="Accepted answers (optional)" help="Leave empty if the decoded message is the answer. Fill in if the message asks a question." value={c.answers} onChange={(answers) => set({ answers: answers.every((a) => !a) ? [] : answers })} />
				</>
			)}
			{c.kind === 'qr' && <div className="row"><Text label="Code in the QR" help="Print it from the hunt’s Print page." value={c.code} onChange={(code) => set({ code: code.toUpperCase().replace(/[^A-Z0-9-]/g, '') })} /><Button tone="plain" onClick={() => set({ code: randomCode(10) })}>New code</Button></div>}
			<ImageField label="Image" value={c.image} onChange={(image) => set({ image })} />
			{!gate && <Check label="Required to move on" help="Untick to make it a bonus." checked={c.required} onChange={(required) => set({ required })} />}
			<fieldset>
				<legend>Hints</legend>
				{c.hints.map((h, i) => (
					<div key={h.id} className="row">
						<input aria-label={`Hint ${i + 1}`} value={h.text} onChange={(e) => set({ hints: c.hints.map((x) => x.id === h.id ? { ...x, text: e.target.value } : x) })} />
						<label className="cost">Costs <input type="number" min={0} value={h.cost} onChange={(e) => set({ hints: c.hints.map((x) => x.id === h.id ? { ...x, cost: Number(e.target.value) || 0 } : x) })} /></label>
						<Button tone="plain" aria-label={`Remove hint ${i + 1}`} onClick={() => set({ hints: c.hints.filter((x) => x.id !== h.id) })}>✕</Button>
					</div>
				))}
				<Button tone="plain" onClick={() => set({ hints: [...c.hints, { id: uid(), text: '', cost: 2 }] })}>Add hint</Button>
			</fieldset>
		</div>
	);
}
