import type { Session as Auth } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router';
import { adminApi, configured } from '../lib/supabase';
import { Button, errorText, Notice, Text, useAction } from '../ui/kit';
import { installTemplates } from './api';
import HuntPage from './HuntPage';
import HuntsPage from './HuntsPage';
import LocationsPage from './LocationsPage';
import PeoplePage from './PeoplePage';
import RouteEditor from './RouteEditor';
import RoutesPage from './RoutesPage';

const SignIn = () => {
	const [mode, setMode] = useState<'in' | 'up'>('in');
	const [email, setEmail] = useState('');
	const [password, setPassword] = useState('');
	const [sent, setSent] = useState(false);
	const { busy, error, run } = useAction();
	return (
		<main className="page">
			<h1>Organise a hunt</h1>
			{sent && <Notice tone="good">Check your email to confirm your account, then sign in.</Notice>}
			<form className="card" onSubmit={(e) => {
				e.preventDefault();
				void run(async () => {
					const r = mode === 'in' ? await adminApi.auth.signInWithPassword({ email, password }) : await adminApi.auth.signUp({ email, password, options: { emailRedirectTo: `${location.origin}/admin` } });
					if (r.error) throw r.error;
					if (mode === 'up' && !r.data.session) { setSent(true); setMode('in'); }
				});
			}}>
				<h2>{mode === 'in' ? 'Sign in' : 'Create an account'}</h2>
				{mode === 'up' && <p>The first account on a new install becomes the owner. After that, the owner needs to invite your email.</p>}
				<Text label="Email" type="email" value={email} onChange={setEmail} required autoComplete="email" />
				<Text label="Password" type="password" value={password} onChange={setPassword} required minLength={10} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} help={mode === 'up' ? 'At least 10 characters' : undefined} />
				{error && <Notice tone="error">{error}</Notice>}
				<Button type="submit" disabled={busy}>{mode === 'in' ? 'Sign in' : 'Create account'}</Button>
				<button type="button" className="link" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>{mode === 'in' ? 'Create an account instead' : 'I already have an account'}</button>
			</form>
		</main>
	);
};

export default function Admin() {
	const [auth, setAuth] = useState<Auth | null | undefined>(undefined);
	const [role, setRole] = useState<string | null | undefined>(undefined);
	const [error, setError] = useState('');
	useEffect(() => {
		void adminApi.auth.getSession().then(({ data }) => setAuth(data.session));
		const { data } = adminApi.auth.onAuthStateChange((_e, s) => setAuth(s));
		return () => data.subscription.unsubscribe();
	}, []);
	const userId = auth?.user.id;
	useEffect(() => {
		setRole(undefined);
		setError('');
		if (!userId) return;
		let gone = false;
		void (async () => {
			try {
				const { data, error: err } = await adminApi.rpc('claim_organiser');
				if (err) throw err;
				if (data === 'owner:new') await installTemplates();
				if (!gone) setRole(data === 'owner:new' ? 'owner' : data);
			} catch (e) { if (!gone) setError(errorText(e)); }
		})();
		return () => { gone = true; };
	}, [userId]);

	if (!configured) return <main className="page"><h1>Not set up yet</h1><p>Add your Supabase details to this install first. See the README.</p></main>;
	if (auth === undefined) return <main className="page"><p>Loading…</p></main>;
	if (!auth) return <SignIn />;
	if (error) return <main className="page"><Notice tone="error">{error}</Notice><Button onClick={() => location.reload()}>Try again</Button></main>;
	if (role === undefined) return <main className="page"><p>Setting things up…</p></main>;
	if (role === null) return <main className="page"><h1>No access yet</h1><p>Ask the owner of this install to invite {auth.user.email}, then reload.</p><Button onClick={() => void adminApi.auth.signOut()}>Sign out</Button></main>;
	return (
		<div className="admin">
			<nav aria-label="Organiser">
				<strong>🧭 Organiser</strong>
				<NavLink to="/admin" end>Hunts</NavLink><NavLink to="/admin/routes">Routes</NavLink><NavLink to="/admin/locations">Locations</NavLink>
				{role === 'owner' && <NavLink to="/admin/people">People</NavLink>}
				<button type="button" className="link" onClick={() => void adminApi.auth.signOut()}>Sign out</button>
			</nav>
			<main>
				<Routes>
					<Route index element={<HuntsPage />} />
					<Route path="hunts/:id" element={<HuntPage />} />
					<Route path="routes" element={<RoutesPage />} />
					<Route path="routes/:id" element={<RouteEditor />} />
					<Route path="locations" element={<LocationsPage />} />
					<Route path="people" element={<PeoplePage />} />
				</Routes>
			</main>
		</div>
	);
}
