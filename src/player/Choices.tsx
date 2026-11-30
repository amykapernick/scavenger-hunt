import { useState } from 'react';
import type { PlayerChoices } from '../domain/plan';
import { db, type Session } from '../lib/db';
import { syncTeam } from '../lib/sync';
import { Check } from '../ui/kit';

const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** Saved on the phone straight away, and sent when there's signal. */
export default function Choices({ s }: { s: Session }) {
	const o = s.options;
	// Shown straight away; the saved copy follows a moment later.
	const [mine, setMine] = useState<PlayerChoices>({ interests: s.choices?.interests ?? [], needs: s.choices?.needs ?? [], driving: s.choices?.driving ?? false });
	if (!o || o.personalise === 'off') return null;
	const change = (patch: Partial<PlayerChoices>) => {
		const next = { ...mine, ...patch };
		setMine(next);
		void db.sessions.update(s.teamId, { choices: { ...next, dirty: true } });
		clearTimeout(timers.get(s.teamId));
		if (!s.local) timers.set(s.teamId, setTimeout(() => void syncTeam(s.teamId), 600));
	};
	const group = (k: 'interests' | 'needs', legend: string, help: string) => o[k].length > 0 && (
		<fieldset className="choices">
			<legend>{legend}</legend>
			<small>{help}</small>
			<div className="pills">{o[k].map((name) => (
				<label key={name} className="pill"><input type="checkbox" checked={mine[k].includes(name)} onChange={() => change({ [k]: mine[k].includes(name) ? mine[k].filter((x) => x !== name) : [...mine[k], name] })} /><span>{name}</span></label>
			))}</div>
		</fieldset>
	);
	return (
		<section className="card stack">
			<h2>Make it yours</h2>
			<p>Your team’s stops are chosen from everyone’s answers. The organiser can see yours. Teammates only see the result.</p>
			{group('interests', 'What do you enjoy?', 'Stops that match more of you come first.')}
			{group('needs', 'What does your team need?', 'Stops that may not suit are left out, or offered as optional.')}
			{o.regions && <Check label="I don’t mind driving" help="If everyone ticks this, your stops can be further apart." checked={mine.driving} onChange={(driving) => change({ driving })} />}
		</section>
	);
}
