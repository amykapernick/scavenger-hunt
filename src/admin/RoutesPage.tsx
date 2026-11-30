import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { templates } from '../lib/templates';
import { Button, Check, Modal, Notice, Text, useAction } from '../ui/kit';
import * as api from './api';
import { useLoad } from './useLoad';

export default function RoutesPage() {
	const { data, error, reload } = useLoad(api.listRoutes, []);
	const [adding, setAdding] = useState(false);
	const [archived, setArchived] = useState(false);
	const [url, setUrl] = useState('');
	const act = useAction();
	const go = useNavigate();
	const make = (fn: () => Promise<string>) => act.run(async () => { go(`/admin/routes/${await fn()}`); });
	const list = data?.filter((r) => archived || !r.archived_at) ?? [];
	return (
		<>
			<header className="row"><h1>Routes</h1><Button onClick={() => setAdding(true)}>Add a route</Button></header>
			<p>A route is a reusable set of stops, challenges and settings. Run it as many times as you like by creating hunts from it.</p>
			{error && <Notice tone="error">{error}</Notice>}
			{act.error && <Notice tone="error">{act.error}</Notice>}
			<ul className="list">{list.map((r) => (
				<li key={r.id} className="card row">
					<Link to={`/admin/routes/${r.id}`}><strong>{r.name}</strong>{r.archived_at && ' (archived)'}</Link>
					<span className="actions">
						<Button tone="plain" disabled={act.busy} onClick={() => make(() => api.duplicateRoute(r.id))}>Duplicate</Button>
						<Button tone="plain" disabled={act.busy} onClick={() => act.run(async () => { await api.archiveRoute(r.id, !r.archived_at); await reload(); })}>{r.archived_at ? 'Restore' : 'Archive'}</Button>
					</span>
				</li>
			))}</ul>
			{data && !list.length && <p>No routes yet.</p>}
			<Check label="Show archived routes" checked={archived} onChange={setArchived} />
			{adding && (
				<Modal title="Add a route" onClose={() => setAdding(false)}>
					{act.error && <Notice tone="error">{act.error}</Notice>}
					<Button disabled={act.busy} onClick={() => make(api.createBlank)}>Start from scratch</Button>
					<h3>Start from a template</h3>
					{templates.map((t) => <div key={t.file} className="card row"><div><strong>{t.data.route.name}</strong><p>{t.data.route.description}</p></div><Button tone="plain" disabled={act.busy} onClick={() => make(() => api.importRoute(t.data))}>Use</Button></div>)}
					<h3>Import a shared route</h3>
					<form className="answer" onSubmit={(e) => { e.preventDefault(); void make(() => api.importFromUrl(url)); }}>
						<Text label="Share link" type="url" value={url} onChange={setUrl} placeholder="https://…" /><Button type="submit" disabled={act.busy || !url.trim()}>Import</Button>
					</form>
					<label className="btn btn-plain">Import a file<input className="visually-hidden" type="file" accept=".json,application/json" onChange={(e) => { const f = e.target.files?.[0]; if (f) void make(async () => { let d: unknown; try { d = JSON.parse(await f.text()); } catch { throw new Error('That file isn’t a route'); } return api.importRoute(d); }); e.target.value = ''; }} /></label>
				</Modal>
			)}
		</>
	);
}
