import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { parseRouteFile } from '../domain/factory';
import { db } from '../lib/db';
import { configured } from '../lib/supabase';
import { join } from '../lib/sync';
import { templates } from '../lib/templates';
import { Button, Notice, Text, useAction } from '../ui/kit';
import { startLocal } from './local';

const NAME_KEY = 'hunt-player-name';

export default function Home() {
	const { code: given } = useParams();
	const [code, setCode] = useState(given ?? '');
	const [name, setName] = useState(localStorage.getItem(NAME_KEY) ?? '');
	const { busy, error, run } = useAction();
	const go = useNavigate();
	const sessions = useLiveQuery(() => db.sessions.filter((s) => !s.local).toArray(), []) ?? [];
	const live = sessions.filter((s) => s.hunt.status !== 'ended');
	const past = sessions.filter((s) => s.hunt.status === 'ended');

	return (
		<main className="page home">
			<span className="emoji" aria-hidden>🧭</span>
			<h1>{(import.meta.env.VITE_APP_NAME as string) || 'Scavenger Hunt'}</h1>
			{!configured && <Notice>This install isn’t connected to a database yet, so you can only play the practice hunt. The README has setup steps.</Notice>}
			{live.length > 0 && <section className="card"><h2>Keep playing</h2>{live.map((s) => <Link key={s.teamId} className="btn btn-accent" to={`/play/${s.teamId}`}>{s.hunt.name} · {s.teamName}</Link>)}</section>}
			{configured && (
				<form className="card" onSubmit={(e) => {
					e.preventDefault();
					void run(async () => {
						localStorage.setItem(NAME_KEY, name.trim());
						go(`/play/${await join(code, name.trim())}`);
					});
				}}>
					<h2>Join a team</h2>
					<Text label="Team code" value={code} onChange={(v) => setCode(v.toUpperCase())} required autoComplete="off" />
					<Text label="Your name" value={name} onChange={setName} required maxLength={40} autoComplete="nickname" />
					{error && <Notice tone="error">{error}</Notice>}
					<Button type="submit" disabled={busy || !code.trim() || !name.trim()}>{busy ? 'Joining…' : 'Join team'}</Button>
				</form>
			)}
			<section className="card">
				<h2>Practice</h2>
				<p>Learn how it works with a short hunt. No code or signal needed.</p>
				<Button tone="plain" onClick={() => void run(async () => go(`/play/${await startLocal('practice', parseRouteFile(templates.find((t) => t.file.includes('anywhere'))!.data))}`))}>Play the practice hunt</Button>
			</section>
			{past.length > 0 && <section className="card"><h2>Past hunts</h2><ul>{past.map((s) => <li key={s.teamId}><Link to={`/play/${s.teamId}`}>{s.hunt.name} · {s.teamName}</Link></li>)}</ul></section>}
			{configured && <p><Link to="/admin">Organise a hunt</Link></p>}
		</main>
	);
}
