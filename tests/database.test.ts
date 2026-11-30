import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

// Runs only against a local database (npm run db:start), never a hosted one.
const env = existsSync('.env.local') ? Object.fromEntries(readFileSync('.env.local', 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])) : {};
const url = env.VITE_SUPABASE_URL ?? '';
const local = /127\.0\.0\.1|localhost/.test(url) && await fetch(`${url}/auth/v1/health`, { headers: { apikey: env.VITE_SUPABASE_KEY } }).then((r) => r.ok, () => false);
const client = () => createClient(url, env.VITE_SUPABASE_KEY, { auth: { persistSession: false } });

describe.skipIf(!local)('database permissions', () => {
	let org: ReturnType<typeof client>, a: typeof org, b: typeof org, stranger: typeof org;
	let hunt: string, teamA: any, teamB: any, joinA: any, route: string, version: string;
	const event = (over = {}) => ({ id: randomUUID(), hunt_id: hunt, team_id: teamA.id, player_id: joinA.player_id, type: 'start', payload: {}, at: new Date().toISOString(), ...over });

	beforeAll(async () => {
		[org, a, b, stranger] = [client(), client(), client(), client()];
		const creds = { email: 'owner@example.com', password: 'local-test-password' };
		if ((await org.auth.signInWithPassword(creds)).error) await org.auth.signUp(creds);
		expect((await org.rpc('claim_organiser')).data).toMatch(/owner/);
		route = (await org.from('routes').insert({ name: 'DB test', draft: { secret: 1 } }).select().single()).data.id;
		version = (await org.rpc('publish_route', { rid: route, src: { secret: 1 }, pkg: { open: 1 } })).data;
		hunt = (await org.from('hunts').insert({ name: 'DB test', route_id: route, version_id: version }).select().single()).data.id;
		const team = async (name: string) => (await org.from('teams').insert({ hunt_id: hunt, name, join_code: randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase() }).select().single()).data;
		teamA = await team('A');
		teamB = await team('B');
		for (const c of [a, b, stranger]) expect((await c.auth.signInAnonymously()).error).toBeNull();
		joinA = (await a.rpc('join_team', { code: teamA.join_code.toLowerCase(), player_name: 'Ann' })).data;
		await b.rpc('join_team', { code: teamB.join_code, player_name: 'Bob' });
	});

	it('hides the route and refuses play until the hunt opens', async () => {
		expect((await a.from('route_packages').select()).data).toEqual([]);
		expect((await a.from('events').insert(event())).error?.code).toBe('42501');
		await org.from('hunts').update({ status: 'live' }).eq('id', hunt);
		expect((await a.from('route_packages').select()).data).toHaveLength(1);
	});
	it('never shows players the answers, drafts, other teams or organisers', async () => {
		for (const t of ['route_versions', 'routes', 'locations', 'organisers', 'organiser_invites', 'team_locations']) expect((await a.from(t).select()).data ?? [], t).toEqual([]);
		expect((await a.from('teams').select()).data?.map((t) => t.id)).toEqual([teamA.id]);
		expect((await a.from('players').select()).data).toHaveLength(1);
	});
	it('shows strangers nothing', async () => {
		for (const t of ['hunts', 'teams', 'players', 'events', 'messages', 'route_packages']) expect((await stranger.from(t).select()).data ?? [], t).toEqual([]);
		const signedOut = client();
		for (const t of ['hunts', 'teams', 'routes']) expect((await signedOut.from(t).select()).error, t).not.toBeNull();
	});
	it('accepts own events once, even if resent', async () => {
		const e = event();
		for (let i = 0; i < 2; i++) expect((await a.from('events').upsert(e, { onConflict: 'id', ignoreDuplicates: true })).error).toBeNull();
		expect((await a.from('events').select().eq('id', e.id)).data).toHaveLength(1);
	});
	it('clamps times from the future', async () => {
		const e = event({ at: '2099-01-01T00:00:00Z' });
		await a.from('events').insert(e);
		expect(Date.parse((await a.from('events').select().eq('id', e.id).single()).data.at)).toBeLessThan(Date.now() + 5000);
	});
	it('stops players acting as other teams, players or organisers', async () => {
		expect((await b.from('events').insert(event())).error).not.toBeNull();
		expect((await a.from('events').insert(event({ team_id: teamB.id }))).error).not.toBeNull();
		expect((await a.from('events').insert(event({ type: 'org_score', player_id: null, payload: { delta: 999 } }))).error).not.toBeNull();
		expect((await a.from('events').insert(event({ type: 'org_score' }))).error).not.toBeNull();
		expect((await a.from('events').insert(event({ player_id: null }))).error).not.toBeNull();
		expect((await a.from('events').update({ payload: {} }).eq('team_id', teamA.id)).error).not.toBeNull();
		await a.from('hunts').update({ status: 'ended' }).eq('id', hunt);
		expect((await org.from('hunts').select('status').eq('id', hunt).single()).data?.status).toBe('live');
		expect((await a.from('messages').insert({ hunt_id: hunt, body: 'hi' })).error).not.toBeNull();
		expect((await a.rpc('publish_route', { rid: route, src: {}, pkg: {} })).error).not.toBeNull();
	});
	it('doesn’t make anonymous or uninvited people organisers', async () => {
		expect((await a.rpc('claim_organiser')).data).toBeNull();
		const c = client();
		await c.auth.signUp({ email: `${randomUUID()}@example.com`, password: 'local-test-password' });
		expect((await c.rpc('claim_organiser')).data).toBeNull();
		expect((await c.from('routes').insert({ name: 'x', draft: {} })).error).not.toBeNull();
		expect((await c.from('organisers').insert({ user_id: randomUUID(), email: 'x', role: 'owner' })).error).not.toBeNull();
	});
	it('sends messages only to the right team', async () => {
		await org.from('messages').insert([{ hunt_id: hunt, body: 'all' }, { hunt_id: hunt, team_id: teamB.id, body: 'just B' }]);
		expect((await a.from('messages').select('body')).data?.map((m) => m.body)).toEqual(['all']);
	});
	it('keeps photos within the team', async () => {
		const blob = new Blob([new Uint8Array([255, 216, 255])], { type: 'image/jpeg' });
		const path = `${hunt}/${teamA.id}/${randomUUID()}.jpg`;
		const up = (c: typeof a, p: string) => c.storage.from('photos').upload(p, blob, { contentType: 'image/jpeg' });
		expect((await up(b, path)).error).not.toBeNull();
		expect((await up(a, path)).error).toBeNull();
		expect((await b.storage.from('photos').download(path)).error).not.toBeNull();
		expect((await stranger.storage.from('photos').download(path)).error).not.toBeNull();
		expect((await a.storage.from('photos').download(path)).error).toBeNull();
		expect((await org.storage.from('photos').createSignedUrl(path, 60)).error).toBeNull();
		expect((await a.storage.from('shares').upload('x.json', '{}', { contentType: 'application/json' })).error).not.toBeNull();
	});
	it('lets players share only their own location', async () => {
		expect((await a.from('team_locations').upsert({ player_id: joinA.player_id, team_id: teamA.id, lat: 1, lng: 1 })).error).toBeNull();
		expect((await b.from('team_locations').upsert({ player_id: joinA.player_id, team_id: teamB.id, lat: 2, lng: 2 })).error).not.toBeNull();
		expect((await org.from('team_locations').select().eq('player_id', joinA.player_id)).data).toHaveLength(1);
	});
	it('resent photos report the status the sync code expects', async () => {
		const blob = new Blob([new Uint8Array([255, 216, 255])], { type: 'image/jpeg' });
		const path = `${hunt}/${teamA.id}/${randomUUID()}.jpg`;
		await a.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' });
		const { error } = await a.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' });
		expect(Number((error as any).statusCode)).toBe(409);
	});
	it('keeps each player’s choices private, sharing only the team’s combined', async () => {
		const a2 = client();
		await a2.auth.signInAnonymously();
		const mate = (await a2.rpc('join_team', { code: teamA.join_code, player_name: 'Al' })).data;
		const mine = { player_id: joinA.player_id, team_id: teamA.id, interests: ['Food'], needs: ['Low walking'], driving: true };
		expect((await a.from('player_choices').upsert(mine)).error).toBeNull();
		expect((await a2.from('player_choices').upsert({ ...mine, needs: [] })).error).not.toBeNull();
		expect((await a.from('player_choices').upsert({ ...mine, team_id: teamB.id })).error).not.toBeNull();
		expect((await a2.from('player_choices').select()).data).toEqual([]);
		// The mate hasn't said they'll drive
		expect((await a2.rpc('team_choices', { tid: teamA.id })).data).toEqual({ interests: { Food: 1 }, needs: ['Low walking'], driving: false });
		await a2.from('player_choices').upsert({ player_id: mate.player_id, team_id: teamA.id, interests: ['Food', 'Art'], driving: true });
		expect((await a.rpc('team_choices', { tid: teamA.id })).data).toEqual({ interests: { Food: 2, Art: 1 }, needs: ['Low walking'], driving: true });
		expect((await b.rpc('team_choices', { tid: teamA.id })).error).not.toBeNull();
		expect((await org.from('player_choices').select().eq('team_id', teamA.id)).data).toHaveLength(2);
		await org.from('players').delete().eq('id', mate.player_id);
	});
	it('shows choice options to players only, and nothing else about the route', async () => {
		expect((await a.rpc('hunt_options', { hid: hunt })).data).toEqual({ personalise: 'off', interests: [], needs: [], travel: false });
		expect((await stranger.rpc('hunt_options', { hid: hunt })).error).not.toBeNull();
	});
	it('hides where stops are until the hunt opens', async () => {
		expect((await org.from('hunt_places').upsert({ hunt_id: hunt, places: { s: { name: 'Secret' } } })).error).toBeNull();
		expect((await a.from('hunt_places').select()).data).toHaveLength(1);
		await org.from('hunts').update({ status: 'draft' }).eq('id', hunt);
		expect((await a.from('hunt_places').select()).data).toEqual([]);
		await org.from('hunts').update({ status: 'live' }).eq('id', hunt);
		expect((await stranger.from('hunt_places').select()).data).toEqual([]);
		expect((await a.from('hunt_places').upsert({ hunt_id: hunt, places: {} })).error).not.toBeNull();
	});
	it('stops players setting their team’s stops', async () => {
		await a.from('teams').update({ plan: { stops: [] } }).eq('id', teamA.id);
		expect((await org.from('teams').select('plan').eq('id', teamA.id).single()).data?.plan).toBeNull();
	});
	it('lets teams sign up only with the code', async () => {
		const c = client();
		await c.auth.signInAnonymously();
		const go = (code: string, team_name: string, who = c) => who.rpc('register_team', { code, team_name, player_name: 'Cat' });
		const code = randomUUID().slice(0, 8).toUpperCase();
		expect((await go(code, 'New')).error).not.toBeNull();
		await org.from('hunts').update({ signup_code: code }).eq('id', hunt);
		expect((await go(code, '   ')).error).not.toBeNull();
		expect((await go(code, ' a ')).error?.message).toContain('already a team');
		const made = await go(code.toLowerCase(), 'Cats');
		expect(made.error).toBeNull();
		const team = (await c.from('teams').select().single()).data;
		expect(team).toMatchObject({ id: made.data.team_id, name: 'Cats', hunt_id: hunt });
		expect(team.join_code).toMatch(/^[2-9A-H]{10}$/);
		expect((await go(code, 'More cats')).error?.message).toContain('already on a team');
		await org.from('hunts').update({ signup_code: null }).eq('id', hunt);
		expect((await go(code, 'Late', stranger)).error).not.toBeNull();
	});
	it('cleans up photos, locations and messages but keeps names and progress', async () => {
		expect((await a.rpc('clean_hunt', { hid: hunt })).error).not.toBeNull();
		expect((await org.rpc('clean_hunt', { hid: hunt })).error?.message).toContain('End the hunt');
		const path = `${hunt}/${teamA.id}/${randomUUID()}.jpg`;
		await a.storage.from('photos').upload(path, new Blob([new Uint8Array([255, 216, 255])], { type: 'image/jpeg' }), { contentType: 'image/jpeg' });
		await a.storage.from('photos').remove([path]);
		expect((await org.storage.from('photos').download(path)).error).toBeNull();
		expect((await org.storage.from('photos').remove([path])).data).toHaveLength(1);
		const before = (await org.from('events').select('id').eq('hunt_id', hunt)).data!.length;
		await org.from('hunts').update({ status: 'ended', ended_at: new Date().toISOString() }).eq('id', hunt);
		expect((await org.rpc('clean_hunt', { hid: hunt })).error).toBeNull();
		expect((await org.from('players').select('name').in('team_id', [teamA.id, teamB.id]).order('name')).data?.map((p) => p.name)).toEqual(['Ann', 'Bob']);
		expect((await org.from('team_locations').select().eq('team_id', teamA.id)).data).toEqual([]);
		expect((await org.from('messages').select().eq('hunt_id', hunt)).data).toEqual([]);
		expect((await org.from('player_choices').select().eq('team_id', teamA.id)).data).toEqual([]);
		const events = (await org.from('events').select('id').eq('hunt_id', hunt)).data!;
		expect(events).toHaveLength(before);
	});
});
