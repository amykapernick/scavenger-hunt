import type { FlowMode, RouteSettings, ScoringMode } from '../domain/types';
import { Check, Num, Select } from '../ui/kit';

/** Shared by routes (defaults) and hunts (overrides). */
export default function SettingsForm({ value: s, onChange }: { value: RouteSettings; onChange: (patch: Partial<RouteSettings>) => void }) {
	return (
		<div className="stack">
			<div className="grid">
				<Select label="Order of stops" value={s.flow} onChange={(flow: FlowMode) => onChange({ flow })} options={[['fixed', 'Fixed: everyone goes in order'], ['rotated', 'Rotated: teams start at different stops'], ['branching', 'Branching: choices decide what’s next']]} />
				<Select label="Winner" value={s.scoring} onChange={(scoring: ScoringMode) => onChange({ scoring })} options={[['points', 'Most points'], ['time', 'Fastest time'], ['none', 'Just for fun']]} />
			</div>
			{s.flow === 'rotated' && <Check label="Everyone finishes at the last stop" checked={s.pinLastStop} onChange={(pinLastStop) => onChange({ pinLastStop })} />}
			{s.scoring === 'points' && <Num label="Points lost per wrong answer" min={0} value={s.wrongPenalty} onChange={(v) => onChange({ wrongPenalty: v ?? 0 })} />}
			{s.scoring === 'time' && <div className="grid"><Num label="Seconds added per hint" min={0} value={s.hintPenaltySec} onChange={(v) => onChange({ hintPenaltySec: v ?? 0 })} /><Num label="Seconds added per skip" min={0} value={s.skipPenaltySec} onChange={(v) => onChange({ skipPenaltySec: v ?? 0 })} /></div>}
			{s.flow !== 'branching' && (
				<div className="grid">
					<Select label="Match stops to players" help={s.personalise === 'off' ? 'Every team gets the same stops.' : 'Teams are compared by percentage of their own possible points.'} value={s.personalise} onChange={(personalise: RouteSettings['personalise']) => onChange({ personalise })} options={[['off', 'No'], ['auto', 'Yes, settled when each team starts'], ['approve', 'Yes, and I approve each team’s stops']]} />
					{s.personalise !== 'off' && <Num label="Stops per team" help="Including must-dos. Empty for all of them." min={1} value={s.stopCount} onChange={(v) => onChange({ stopCount: v && v >= 1 ? Math.floor(v) : null })} />}
				</div>
			)}
			{s.flow !== 'branching' && s.personalise !== 'off' && <>
				<div className="grid"><Num label="Keep stops within, on foot (km)" help="Of a middle stop, in a straight line. Empty for any distance." min={0.1} step="any" value={s.maxKm} onChange={(v) => onChange({ maxKm: v && v > 0 ? v : null })} /><Num label="If everyone’s happy to drive (km)" help="Empty for any distance." min={0.1} step="any" value={s.driveKm} onChange={(v) => onChange({ driveKm: v && v > 0 ? v : null })} /></div>
				<Check label="Put each team’s stops in a short order" help="A must-do first or last stop stays where it is. Untick if your stops need to be done in your order." checked={s.shortestOrder} onChange={(shortestOrder) => onChange({ shortestOrder })} />
			</>}
			{s.flow !== 'branching' && s.personalise !== 'off' && s.scoring === 'time' && <p>Teams will have different stops, so fastest time may not be fair.</p>}
			<Check label="Teams can skip challenges" checked={s.allowSkip} onChange={(allowSkip) => onChange({ allowSkip })} />
			<Check label="Ask players to share their location" help="Each player chooses, and can stop any time." checked={s.askLocation} onChange={(askLocation) => onChange({ askLocation })} />
		</div>
	);
}
