import { useState } from 'react';
import { Button, Notice, Text, useAction } from '../ui/kit';
import * as api from './api';
import { useLoad } from './useLoad';

export default function PeoplePage() {
	const { data, error, reload } = useLoad(() => Promise.all([api.listOrganisers(), api.listInvites()]), []);
	const [email, setEmail] = useState('');
	const act = useAction();
	const go = (fn: () => Promise<void>) => act.run(async () => { await fn(); await reload(); });
	return (
		<>
			<h1>People</h1>
			<p>Organisers can edit everything on this install. Players never need an account.</p>
			{(error || act.error) && <Notice tone="error">{error ?? act.error}</Notice>}
			<ul className="list">
				{data?.[0].map((o) => <li key={o.user_id} className="card row"><span>{o.email} <span className="chip">{o.role}</span></span>{o.role !== 'owner' && <Button tone="danger" onClick={() => { if (confirm(`Remove ${o.email}?`)) void go(() => api.removeOrganiser(o.user_id)); }}>Remove</Button>}</li>)}
				{data?.[1].map((i) => <li key={i.email} className="card row"><span>{i.email} <span className="chip">invited</span></span><Button tone="plain" onClick={() => go(() => api.uninvite(i.email))}>Cancel invite</Button></li>)}
			</ul>
			<form className="answer" onSubmit={(e) => { e.preventDefault(); void go(async () => { await api.invite(email); setEmail(''); }); }}><Text label="Invite by email" type="email" required value={email} onChange={setEmail} help="They create an account with this email on the Organise page. No email is sent." /><Button type="submit" disabled={act.busy}>Invite</Button></form>
		</>
	);
}
