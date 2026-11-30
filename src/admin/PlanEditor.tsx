import { useEffect, useMemo, useState } from 'react';
import { sayKm, totalKm } from '../domain/distance';
import { buildPlan, orderForTeam, planMinutes } from '../domain/plan';
import type { Plan, PlayerPackage, RouteSettings } from '../domain/types';
import { Button, Check, Notice, useAction } from '../ui/kit';
import * as api from './api';
import { useLoad } from './useLoad';

const move = (p: Plan, i: number, by: number): Plan => { const s = [...p.stops]; const [x] = s.splice(i, 1); s.splice(i + by, 0, x); return { stops: s }; };

export default function PlanEditor({ team, pkg, settings, started, startPlan, onSaved }: { team: api.TeamRow; pkg: PlayerPackage; settings: RouteSettings; started: boolean; startPlan: Plan | null; onSaved: () => Promise<void> }) {
	const { data: choices, error } = useLoad(() => api.teamChoices(team.id), [team.id]);
	const [plan, setPlan] = useState<Plan | null>(team.plan ?? startPlan);
	const act = useAction();
	const suggestion = useMemo(() => choices && buildPlan(pkg, settings, choices), [choices, pkg, settings]);
	useEffect(() => { if (!plan && suggestion) setPlan(suggestion); }, [choices]);
	if (error) return <Notice tone="error">{error}</Notice>;
	if (!choices || !plan || !suggestion) return <p>Loading…</p>;
	const title = (id: string) => pkg.stops.find((s) => s.id === id)?.title ?? 'Removed stop';
	const unused = pkg.stops.filter((s) => !plan.stops.some((p) => p.id === s.id));
	const chosen = plan.stops.map((p) => pkg.stops.find((s) => s.id === p.id)).filter((s) => !!s);
	const distance = totalKm(chosen);
	const needed = plan.stops.filter((p) => !p.optional).length;
	const target = settings.stopCount ?? pkg.stops.length;
	const save = (p: Plan | null) => act.run(async () => { await api.updateTeam(team.id, { plan: p }); await onSaved(); });
	const interests = Object.entries(choices.interests).sort((a, b) => b[1] - a[1]).map(([k, n]) => n > 1 ? `${k} ×${n}` : k).join(', ');
	return (
		<div className="stack">
			<dl className="facts"><dt>Interests</dt><dd>{interests || 'None chosen'}</dd><dt>Needs</dt><dd>{choices.needs.join(', ') || 'None chosen'}</dd><dt>Driving</dt><dd>{choices.driving ? 'Everyone is happy to' : 'Not everyone'}</dd></dl>
			{started && <Notice>This team has started. Changing their stops changes their route and score.</Notice>}
			{needed < target && <Notice>Only {needed} of {target} stops clearly suit this team. They’ll be offered the rest as optional, with the reason shown.</Notice>}
			{act.error && <Notice tone="error">{act.error}</Notice>}
			<ol className="plan">{plan.stops.map((p, i) => (
				<li key={p.id} className="row">
					<span><strong>{title(p.id)}</strong>{p.flags?.length ? <><br /><small>{p.flags.join('. ')}</small></> : null}</span>
					<span className="actions">
						<Check label="Optional" checked={!!p.optional} onChange={(optional) => setPlan({ stops: plan.stops.map((x) => x.id === p.id ? { ...x, optional: optional || undefined } : x) })} />
						<Button tone="plain" aria-label={`Move ${title(p.id)} up`} disabled={i === 0} onClick={() => setPlan(move(plan, i, -1))}>↑</Button>
						<Button tone="plain" aria-label={`Move ${title(p.id)} down`} disabled={i === plan.stops.length - 1} onClick={() => setPlan(move(plan, i, 1))}>↓</Button>
						<Button tone="plain" aria-label={`Remove ${title(p.id)}`} onClick={() => setPlan({ stops: plan.stops.filter((x) => x.id !== p.id) })}>✕</Button>
					</span>
				</li>
			))}</ol>
			{distance > 0 && <p>About {sayKm(distance)} in straight lines, in this order. <button type="button" className="link" onClick={() => { const order = orderForTeam(chosen, pkg.stops, { ...settings, shortestOrder: true }); setPlan({ stops: order.map((s) => plan.stops.find((p) => p.id === s.id)!) }); }}>Put in a short order</button></p>}
			{planMinutes(pkg, plan) > 0 && <p>About {planMinutes(pkg, plan)} minutes at stops, not counting travel or optional ones.</p>}
			{unused.length > 0 && <div><span className="label">Add a stop</span><div className="actions">{unused.map((s) => <Button key={s.id} tone="plain" onClick={() => setPlan({ stops: [...plan.stops, { id: s.id }] })}>+ {s.title}</Button>)}</div></div>}
			<div className="actions">
				<Button disabled={act.busy || !plan.stops.length} onClick={() => save(plan)}>{settings.personalise === 'approve' && !team.plan ? 'Approve these stops' : 'Save these stops'}</Button>
				<Button tone="plain" onClick={() => setPlan(suggestion)}>Use the suggestion</Button>
				{team.plan && !started && <Button tone="plain" disabled={act.busy} onClick={() => save(null)}>{settings.personalise === 'approve' ? 'Withdraw approval' : 'Go back to automatic'}</Button>}
			</div>
		</div>
	);
}
