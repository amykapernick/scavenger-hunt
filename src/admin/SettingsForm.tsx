import type { FlowMode, RouteSettings, ScoringMode } from '../domain/types';
import { Check, Num, Select } from '../ui/kit';

/** Shared by routes (defaults) and hunts (overrides). */
export default function SettingsForm({ value: s, onChange }: { value: RouteSettings; onChange: (patch: Partial<RouteSettings>) => void }) {
	return (
		<div className="stack">
			<div className="grid">
				<Select label="Order of stops" value={s.flow} onChange={(flow: FlowMode) => onChange({ flow })} options={[['fixed', 'Fixed: everyone goes in order'], ['rotated', 'Rotated: teams start at different stops'], ['branching', 'Branching: choices decide what’s next']]} />
				<Select label="Winner" value={s.scoring} onChange={(scoring: ScoringMode) => onChange({ scoring })} options={[['points', 'Most points'], ['time', 'Fastest time'], ['none', 'Just for fun']]} />
				<Num label="Time limit (minutes)" help="From when each team starts. Empty for none." min={1} value={s.timeLimitMin} onChange={(v) => onChange({ timeLimitMin: v && v > 0 ? v : null })} />
			</div>
			{s.flow === 'rotated' && <Check label="Everyone finishes at the last stop" checked={s.pinLastStop} onChange={(pinLastStop) => onChange({ pinLastStop })} />}
			{s.scoring === 'points' && <Num label="Points lost per wrong answer" min={0} value={s.wrongPenalty} onChange={(v) => onChange({ wrongPenalty: v ?? 0 })} />}
			{s.scoring === 'time' && <div className="grid"><Num label="Seconds added per hint" min={0} value={s.hintPenaltySec} onChange={(v) => onChange({ hintPenaltySec: v ?? 0 })} /><Num label="Seconds added per skip" min={0} value={s.skipPenaltySec} onChange={(v) => onChange({ skipPenaltySec: v ?? 0 })} /></div>}
			<Check label="Teams can skip challenges" checked={s.allowSkip} onChange={(allowSkip) => onChange({ allowSkip })} />
			<Check label="Ask players to share their location" help="Each player chooses, and can stop any time." checked={s.askLocation} onChange={(askLocation) => onChange({ askLocation })} />
		</div>
	);
}
