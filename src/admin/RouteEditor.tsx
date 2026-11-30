import { useEffect, useRef, useState } from 'react';
import { Link, useBlocker, useParams } from 'react-router';
import { validateRoute } from '../domain/compile';
import { newChallenge, newStop } from '../domain/factory';
import { pointOf, sayKm, shortOrder, totalKm } from '../domain/distance';
import type { NextRule, RouteContent, Stop } from '../domain/types';
import { startLocal } from '../player/local';
import Play from '../player/Play';
import { Button, Check, errorText, Field, Modal, Notice, Num, Select, Text, useAction } from '../ui/kit';
import * as api from './api';
import AddFromLocations, { fromLocation } from './AddFromLocations';
import OptionList from './OptionList';
import PlaceLookup, { MapLink } from './PlaceLookup';
import ChallengeEditor, { KINDS } from './ChallengeEditor';
import ImageField from './ImageField';
import SettingsForm from './SettingsForm';
import { useLoad } from './useLoad';

const move = <T,>(list: T[], i: number, by: number) => { const out = [...list]; const [x] = out.splice(i, 1); out.splice(i + by, 0, x); return out; };
const Reorder = ({ i, n, name, onMove, onRemove }: { i: number; n: number; name: string; onMove: (by: number) => void; onRemove: () => void }) => (
	<span className="actions">
		<Button tone="plain" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => onMove(-1)}>↑</Button>
		<Button tone="plain" aria-label={`Move ${name} down`} disabled={i === n - 1} onClick={() => onMove(1)}>↓</Button>
		<Button tone="plain" aria-label={`Remove ${name}`} onClick={() => { if (confirm(`Remove ${name}?`)) onRemove(); }}>✕</Button>
	</span>
);

const NextEditor = ({ stop, stops, onChange }: { stop: Stop; stops: Stop[]; onChange: (n: NextRule) => void }) => {
	const n = stop.next;
	const choices = stop.challenges.filter((c) => c.kind === 'choice');
	const others: [string, string][] = stops.filter((s) => s.id !== stop.id).map((s) => [s.id, s.title || 'Untitled stop']);
	const branch = n.type === 'branch' ? choices.find((c) => c.id === n.challengeId) : undefined;
	return (
		<fieldset>
			<legend>What’s next</legend>
			<Select label="After this stop" value={n.type} options={[['next', 'The next stop in the list'], ['goto', 'A particular stop'], ['branch', 'Depends on a choice'], ['finish', 'Finish the hunt']]}
				onChange={(type) => onChange(type === 'goto' ? { type, stopId: others[0]?.[0] ?? '' } : type === 'branch' ? { type, challengeId: choices[0]?.id ?? '', cases: {}, fallback: null } : { type } as NextRule)} />
			{n.type === 'goto' && <Select label="Go to" value={n.stopId} onChange={(stopId) => onChange({ ...n, stopId })} options={others} />}
			{n.type === 'branch' && (choices.length ? (
				<>
					<Select label="Choice" value={n.challengeId} onChange={(challengeId) => onChange({ ...n, challengeId, cases: {} })} options={[['', 'Pick a challenge'], ...choices.map((c): [string, string] => [c.id, c.title || 'Untitled'])]} />
					{branch?.kind === 'choice' && branch.options.map((o) => <Select key={o.id} label={`If “${o.label || 'untitled option'}”`} value={n.cases[o.id] ?? ''} onChange={(v) => { const cases = { ...n.cases }; if (v) cases[o.id] = v; else delete cases[o.id]; onChange({ ...n, cases }); }} options={[['', 'Use the fallback'], ...others]} />)}
					<Select label="Fallback (e.g. if they skip)" value={n.fallback ?? ''} onChange={(v) => onChange({ ...n, fallback: v || null })} options={[['', 'The next stop in the list'], ...others]} />
				</>
			) : <p>Add a multiple choice challenge to this stop first.</p>)}
		</fieldset>
	);
};

const Tags = ({ legend, all, value, onChange }: { legend: string; all: string[]; value: string[]; onChange: (v: string[]) => void }) => (
	<fieldset className="choices"><legend>{legend}</legend><div className="pills">{all.map((t) => (
		<label key={t} className="pill"><input type="checkbox" checked={value.includes(t)} onChange={() => onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t])} /><span>{t}</span></label>
	))}</div></fieldset>
);

/** Renaming or removing a choice carries through to every stop. */
const ChoiceList = ({ label, list, onRename, onRemove, onAdd }: { label: string; list: string[]; onRename: (from: string, to: string) => void; onRemove: (t: string) => void; onAdd: (t: string) => void }) => {
	const [text, setText] = useState('');
	const taken = (v: string) => list.some((x) => x.toLowerCase() === v.toLowerCase());
	return (
		<fieldset><legend>{label}</legend>
			{list.map((t, i) => <div key={t} className="row"><input aria-label={`${label} ${i + 1}`} defaultValue={t} maxLength={40} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== t && (v.toLowerCase() === t.toLowerCase() || !taken(v))) onRename(t, v); else e.target.value = t; }} /><Button tone="plain" aria-label={`Remove ${t}`} onClick={() => onRemove(t)}>✕</Button></div>)}
			<form className="answer" onSubmit={(e) => { e.preventDefault(); const v = text.trim(); if (v && !taken(v)) { onAdd(v); setText(''); } }}><Text label="Add another" value={text} onChange={setText} maxLength={40} /><Button type="submit" tone="plain" disabled={!text.trim() || taken(text.trim())}>Add</Button></form>
		</fieldset>
	);
};

const StopEditor = ({ stop: s, route, locations, onChange }: { stop: Stop; route: RouteContent; locations: api.LocationRow[]; onChange: (s: Stop) => void }) => {
	const set = (patch: Partial<Stop>) => onChange({ ...s, ...patch });
	return (
		<div className="stack">
			<Text label="Stop name" value={s.title} onChange={(title) => set({ title })} />
			<fieldset>
				<legend>1. Getting there</legend>
				<Text label="Clue" help="Shown before the stop is revealed." area value={s.clue} onChange={(clue) => set({ clue })} />
				<ImageField label="Clue image" value={s.clueImage} onChange={(clueImage) => set({ clueImage })} />
				<Check label="Teams must solve something to reveal this stop" help="A cipher to decode, a question, or a QR code waiting there." checked={!!s.gate} onChange={(on) => set({ gate: on ? { ...newChallenge('cipher'), title: 'Decode the clue' } : null })} />
				{s.gate && <div className="card inset"><ChallengeEditor gate value={s.gate} onChange={(gate) => set({ gate })} /></div>}
			</fieldset>
			<fieldset>
				<legend>2. At the stop</legend>
				{locations.length > 0 && <Select label="Fill from your locations" value="" onChange={(id) => { const l = locations.find((x) => x.id === id); if (l) onChange(fromLocation(l, s, route)); }} options={[['', 'Choose a location…'], ...locations.map((l): [string, string] => [l.id, l.tags.length ? `${l.name} (${l.tags.join(', ')})` : l.name])]} />}
				<Check label="The place is settled for each hunt" help="For an idea, or somewhere with several places." checked={s.choose} onChange={(choose) => set({ choose })} />
				{s.choose ? <OptionList kind="options" locations={locations} value={s.options} onChange={(options) => set({ options })} query={s.location.name || s.title} near={route.stops.map(pointOf).find((p) => !!p)} /> : <>
				<PlaceLookup query={s.location.name || s.title} near={route.stops.map(pointOf).find((p) => !!p)} onPick={(p) => set({ title: s.title || p.name, location: { name: s.location.name || p.name, address: p.address || s.location.address, lat: p.lat, lng: p.lng } })} />
				<div className="grid">
					<Text label="Place name" value={s.location.name} onChange={(name) => set({ location: { ...s.location, name } })} />
					<Text label="Address" value={s.location.address ?? ''} onChange={(address) => set({ location: { ...s.location, address: address || undefined } })} />
					<Num label="Latitude" step="any" value={s.location.lat ?? null} onChange={(lat) => set({ location: { ...s.location, lat } })} />
					<Num label="Longitude" step="any" value={s.location.lng ?? null} onChange={(lng) => set({ location: { ...s.location, lng } })} />
				</div>
				<MapLink lat={s.location.lat} lng={s.location.lng} />
				<OptionList kind="points" locations={locations} value={s.points} onChange={(points) => set({ points, challenges: s.challenges.map((c) => c.pointId && !points.some((p) => p.id === c.pointId) ? { ...c, pointId: undefined } : c) })} query={s.location.name || s.title} near={pointOf(s)} /></>}
				<Num label="Minutes there" min={1} value={s.durationMin} onChange={(v) => set({ durationMin: v && v > 0 ? Math.round(v) : null })} />
				<Text label="Story or instructions" area value={s.body} onChange={(body) => set({ body })} />
				<ImageField label="Image" value={s.image} onChange={(image) => set({ image })} />
			</fieldset>
			<fieldset>
				<legend>3. Challenges</legend>
				{s.challenges.map((c, i) => (
					<details key={c.id} className="card inset">
						<summary>{c.title || 'Untitled challenge'} <small>{KINDS.find(([k]) => k === c.kind)![1]}{c.required ? '' : ' · bonus'}</small></summary>
						<Reorder i={i} n={s.challenges.length} name={c.title || 'challenge'} onMove={(by) => set({ challenges: move(s.challenges, i, by) })} onRemove={() => set({ challenges: s.challenges.filter((x) => x.id !== c.id) })} />
						{s.points.length > 0 && !s.choose && <Select label="Where" value={c.pointId ?? ''} onChange={(v) => set({ challenges: s.challenges.map((x) => x.id === c.id ? { ...x, pointId: v || undefined } : x) })} options={[['', 'Anywhere at this stop'], ...s.points.map((p): [string, string] => [p.id!, p.name || 'Unnamed point'])]} />}
						<ChallengeEditor value={c} onChange={(v) => set({ challenges: s.challenges.map((x) => x.id === c.id ? v : x) })} />
					</details>
				))}
				<div className="actions">{KINDS.map(([k, label]) => <Button key={k} tone="plain" onClick={() => set({ challenges: [...s.challenges, { ...newChallenge(k), title: label }] })}>+ {label}</Button>)}</div>
			</fieldset>
			<fieldset>
				<legend>Who it suits</legend>
				<p>Used when the hunt matches stops to players.</p>
				<Tags legend="Interests" all={route.interests} value={s.interests} onChange={(interests) => set({ interests })} />
				<Tags legend="Suits people who need" all={route.needs} value={s.needs} onChange={(needs) => set({ needs })} />
				<Check label="Must-do" help="Every team gets it, though it’s optional for teams it may not suit." checked={s.mustDo} onChange={(mustDo) => set({ mustDo })} />
			</fieldset>
			<Text label="After it’s done" help="Shown before they continue." area value={s.outro} onChange={(outro) => set({ outro })} />
			{route.settings.flow === 'branching' && <NextEditor stop={s} stops={route.stops} onChange={(next) => set({ next })} />}
		</div>
	);
};

export default function RouteEditor() {
	const { id } = useParams() as { id: string };
	const { data, error } = useLoad(() => Promise.all([api.getRoute(id), api.listLocations()]), [id]);
	const versions = useLoad(() => api.listVersions(id), [id]);
	const [route, setRoute] = useState<RouteContent | null>(null);
	const [openStop, setOpenStop] = useState<string | null>(null);
	const [saved, setSaved] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
	const [saveError, setSaveError] = useState('');
	const [preview, setPreview] = useState<string | null>(null);
	const [share, setShare] = useState<string | null>(null);
	const [note, setNote] = useState('');
	const [picking, setPicking] = useState(false);
	const act = useAction();
	const stamp = useRef('');
	const latest = useRef<RouteContent | null>(null);
	const chain = useRef<Promise<unknown>>(Promise.resolve());

	useEffect(() => { if (data) { setRoute(data[0].draft); latest.current = data[0].draft; stamp.current = data[0].updated_at; setSaved('saved'); } }, [data]);
	const save = () => {
		chain.current = chain.current.then(async () => {
			const draft = latest.current;
			if (!draft) return;
			setSaved('saving');
			try {
				stamp.current = await api.saveRoute(id, draft, stamp.current);
				setSaved(latest.current === draft ? 'saved' : 'dirty');
			} catch (e) { setSaved('error'); setSaveError(errorText(e)); throw e; }
		});
		const p = chain.current;
		chain.current = p.catch(() => undefined);
		return p;
	};
	useEffect(() => {
		if (saved !== 'dirty') return;
		const t = setTimeout(() => void save().catch(() => undefined), 900);
		return () => clearTimeout(t);
	}, [saved, route]);
	const unsaved = saved !== 'saved';
	useEffect(() => {
		if (!unsaved) return;
		const f = (e: BeforeUnloadEvent) => e.preventDefault();
		window.addEventListener('beforeunload', f);
		return () => window.removeEventListener('beforeunload', f);
	}, [unsaved]);
	const blocker = useBlocker(unsaved);
	useEffect(() => {
		if (blocker.state !== 'blocked') return;
		void save().then(() => blocker.proceed(), () => { if (confirm('Your last changes couldn’t be saved. Leave anyway?')) blocker.proceed(); else blocker.reset(); });
	}, [blocker.state]);

	if (error) return <Notice tone="error">{error}</Notice>;
	if (!route || !data) return <p>Loading…</p>;
	const change = (r: RouteContent) => { latest.current = r; setRoute(r); setSaved('dirty'); };
	const set = (patch: Partial<RouteContent>) => change({ ...route, ...patch });
	const problems = validateRoute(route);
	const theme = (patch: Partial<RouteContent['theme']>) => set({ theme: { ...route.theme, ...patch } });
	const download = async () => {
		const a = document.createElement('a');
		a.href = URL.createObjectURL(new Blob([JSON.stringify(await api.exportRoute(route), null, '\t')], { type: 'application/json' }));
		a.download = `${route.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'route'}.json`;
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
	};
	return (
		<>
			<p><Link to="/admin/routes">← Routes</Link></p>
			<header className="row"><h1>{route.name || 'Untitled route'}</h1><span role="status">{saved === 'saved' ? '✓ Saved' : saved === 'error' ? '⚠ Not saved' : 'Saving…'}</span></header>
			{saved === 'error' && <Notice tone="error">{saveError} <button type="button" className="link" onClick={() => void save().catch(() => undefined)}>Try again</button></Notice>}
			{act.error && <Notice tone="error">{act.error}</Notice>}
			{note && <Notice tone="good">{note}</Notice>}
			<div className="actions">
				<Button disabled={act.busy || problems.length > 0} onClick={() => act.run(async () => { if (unsaved) await save(); await api.publishRoute(id, route); await versions.reload(); setNote('Published. New hunts will use this version; existing hunts keep theirs.'); })}>Publish</Button>
				<Button tone="plain" disabled={problems.length > 0} onClick={() => act.run(async () => setPreview(await startLocal(`preview-${id}`, route)))}>Preview</Button>
				<Button tone="plain" disabled={act.busy} onClick={() => act.run(async () => { if (confirm('Anyone with the link can see the whole route, including its answers. Create a share link?')) setShare(await api.shareLink(route)); })}>Share link</Button>
				<Button tone="plain" disabled={act.busy} onClick={() => act.run(download)}>Download file</Button>
			</div>
			{share && <Notice tone="good">Share link (a copy of the route as it is now): <input aria-label="Share link" readOnly value={share} onFocus={(e) => e.target.select()} /> <Button tone="plain" onClick={() => void navigator.clipboard.writeText(share)}>Copy</Button></Notice>}
			{problems.length > 0 && <Notice><strong>Fix before publishing</strong><ul>{problems.map((p, i) => <li key={i}>{p.stopId && <button type="button" className="link" onClick={() => setOpenStop(p.stopId)}>{route.stops.find((s) => s.id === p.stopId)?.title || 'Untitled stop'}</button>}{p.stopId && ': '}{p.message}</li>)}</ul></Notice>}

			<details className="card"><summary>Details and theme</summary>
				<div className="stack">
					<Text label="Route name" value={route.name} onChange={(name) => set({ name })} />
					<Text label="Introduction" area value={route.description} onChange={(description) => set({ description })} />
					<Text label="Finish message" area value={route.finishMessage} onChange={(finishMessage) => set({ finishMessage })} />
					<div className="grid">
						{(['primary', 'accent', 'background'] as const).map((k) => <Field key={k} label={{ primary: 'Main colour', accent: 'Highlight colour', background: 'Background' }[k]}>{(f) => <input {...f} type="color" value={route.theme[k]} onChange={(e) => theme({ [k]: e.target.value })} />}</Field>)}
						<Text label="Emoji" value={route.theme.emoji} onChange={(emoji) => theme({ emoji })} maxLength={8} />
					</div>
					<ImageField label="Logo" value={route.theme.logo} onChange={(logo) => theme({ logo })} />
					<ImageField label="Cover image" value={route.theme.cover} onChange={(cover) => theme({ cover })} />
				</div>
			</details>
			<details className="card"><summary>Settings</summary><p>Defaults for this route. Each hunt can change them.</p><SettingsForm value={route.settings} onChange={(p) => set({ settings: { ...route.settings, ...p } })} /></details>

			<details className="card"><summary>Interests and needs</summary>
				<p>What players choose from when the hunt matches stops to them.</p>
				<div className="grid">{(['interests', 'needs'] as const).map((k) => (
					<ChoiceList key={k} label={k === 'interests' ? 'Interests' : 'Needs'} list={route[k]}
						onAdd={(t) => set({ [k]: [...route[k], t] })}
						onRemove={(t) => set({ [k]: route[k].filter((x) => x !== t), stops: route.stops.map((s) => ({ ...s, [k]: s[k].filter((x) => x !== t) })) })}
						onRename={(from, to) => set({ [k]: route[k].map((x) => x === from ? to : x), stops: route.stops.map((s) => ({ ...s, [k]: s[k].map((x) => x === from ? to : x) })) })} />
				))}</div>
			</details>

			<header className="row"><h2>Stops</h2>{route.settings.flow !== 'branching' && route.stops.filter((s) => pointOf(s)).length > 3 && <Button tone="plain" onClick={() => {
				const mid = route.stops.slice(1, -1);
				set({ stops: [route.stops[0], ...shortOrder(mid, { from: pointOf(route.stops[0]), to: pointOf(route.stops[route.stops.length - 1]) }), route.stops[route.stops.length - 1]] });
			}}>Shorten the route</Button>}</header>
			{totalKm(route.stops) > 0 && <p>About {sayKm(totalKm(route.stops))} in this order, in straight lines.{route.stops.some((s) => !pointOf(s)) && ` ${route.stops.filter((s) => !pointOf(s)).length} without coordinates aren’t counted.`}</p>}
			{route.stops.map((s, i) => (
				<details key={s.id} className="card" open={openStop === s.id} onToggle={(e) => { if (e.target !== e.currentTarget) return; if (e.currentTarget.open) setOpenStop(s.id); else setOpenStop((o) => o === s.id ? null : o); }}>
					<summary>{i + 1}. {s.title || 'Untitled stop'} <small>{s.choose ? '❓ ' : ''}{s.gate ? '🔒 ' : ''}{s.challenges.length} challenge{s.challenges.length === 1 ? '' : 's'}</small></summary>
					{openStop === s.id && (
						<>
							<Reorder i={i} n={route.stops.length} name={s.title || 'stop'} onMove={(by) => set({ stops: move(route.stops, i, by) })} onRemove={() => set({ stops: route.stops.filter((x) => x.id !== s.id) })} />
							<StopEditor stop={s} route={route} locations={data[1]} onChange={(v) => set({ stops: route.stops.map((x) => x.id === s.id ? v : x) })} />
						</>
					)}
				</details>
			))}
			<div className="actions"><Button onClick={() => { const s = newStop(); set({ stops: [...route.stops, s] }); setOpenStop(s.id); }}>Add a stop</Button>{data[1].length > 0 && <Button tone="plain" onClick={() => setPicking(true)}>Add from your locations</Button>}</div>
			{picking && <AddFromLocations route={route} locations={data[1]} onClose={() => setPicking(false)} onAdd={(stops) => set({ stops: [...route.stops, ...stops] })} />}

			<h2>Versions</h2>
			{versions.data?.length ? <ul className="list">{versions.data.map((v) => <li key={v.id} className="row"><span>Version {v.version} · {new Date(v.created_at).toLocaleString()}</span><Button tone="plain" onClick={() => act.run(async () => { if (confirm(`Replace the current draft with version ${v.version}?`)) change(await api.restoreVersion(v.id)); })}>Restore to draft</Button></li>)}</ul> : <p>Not published yet. Publish to use it in a hunt.</p>}
			{preview && <Modal title="Preview" onClose={() => setPreview(null)}><Play teamId={preview} /></Modal>}
		</>
	);
}
