import { useEffect } from 'react';
import { uid } from '../domain/factory';
import type { EventPayload, HuntEvent, PlayerEventType } from '../domain/types';
import { cacheAssets } from './assets';
import type { TeamChoices } from '../domain/plan';
import { db, type HuntInfo, type HuntOptions, type LocalEvent, type Message, type Session } from './db';
import { ok, playerApi } from './supabase';

const HUNT_COLS = 'id,name,status,started_at,ended_at,settings,results,version_id,starts_at,ends_at';
/** Rows can commit out of sequence order, so always re-read a little way back. */
const OVERLAP = 200;

const ensurePlayer = async () => {
	const { data } = await playerApi.auth.getSession();
	if (!data.session) {
		const { error } = await playerApi.auth.signInAnonymously();
		if (error) throw error;
	}
};

const measureClock = async () => {
	const t0 = Date.now();
	const server = ok(await playerApi.rpc('server_now')) as string;
	return Date.parse(server) - (t0 + Date.now()) / 2;
};

interface Joined { player_id: string; team_id: string; hunt_id: string }
export const join = async (code: string, name: string) => {
	await ensurePlayer();
	return enter(ok(await playerApi.rpc('join_team', { code, player_name: name })) as Joined, name);
};
/** Start a new team with a hunt's sign-up code. */
export const register = async (code: string, team: string, name: string) => {
	await ensurePlayer();
	return enter(ok(await playerApi.rpc('register_team', { code, team_name: team, player_name: name })) as Joined, name);
};
const enter = async (r: Joined, name: string): Promise<string> => {
	const [team, hunt, clockOffset] = await Promise.all([
		playerApi.from('teams').select('name,join_code,start_offset,plan').eq('id', r.team_id).single().then(ok),
		playerApi.from('hunts').select(HUNT_COLS).eq('id', r.hunt_id).single().then(ok),
		measureClock(),
	]);
	const old = await db.sessions.get(r.team_id);
	await db.sessions.put({
		teamId: r.team_id, playerId: r.player_id, playerName: name, joinCode: team.join_code, teamName: team.name, startOffset: team.start_offset,
		hunt: hunt as HuntInfo, pkg: old?.pkg ?? null, mates: old?.mates ?? [], lastSeq: old?.lastSeq ?? 0, clockOffset, lastSync: null,
		messagesSeenAt: old?.messagesSeenAt ?? null, shareLocation: old?.shareLocation ?? false, plan: team.plan, options: old?.options, choices: old?.choices, teamChoices: old?.teamChoices,
	});
	// Keep the browser from clearing the hunt to save space.
	void navigator.storage?.persist?.();
	await syncTeam(r.team_id);
	return r.team_id;
};

export const record = async (s: Session, type: PlayerEventType, ref: { stopId?: string; challengeId?: string }, payload: EventPayload = {}) => {
	const e: LocalEvent = {
		id: uid(), hunt_id: s.hunt.id, team_id: s.teamId, player_id: s.playerId, type, stop_id: ref.stopId ?? null, challenge_id: ref.challengeId ?? null,
		payload, at: new Date(Date.now() + s.clockOffset).toISOString(), state: s.local ? 'synced' : 'queued',
	};
	await db.events.add(e);
	if (!s.local) void syncTeam(s.teamId);
	return e;
};

export const recordPhoto = async (s: Session, ref: { stopId: string; challengeId: string }, blob: Blob) => {
	const id = uid();
	const path = `${s.hunt.id}/${s.teamId}/${id}.jpg`;
	const e: LocalEvent = {
		id, hunt_id: s.hunt.id, team_id: s.teamId, player_id: s.playerId, type: 'photo', stop_id: ref.stopId, challenge_id: ref.challengeId,
		payload: { path }, at: new Date(Date.now() + s.clockOffset).toISOString(), state: s.local ? 'synced' : 'queued',
	};
	await db.transaction('rw', db.events, db.photos, async () => {
		await db.events.add(e);
		await db.photos.add({ id, teamId: s.teamId, path, blob, state: s.local ? 'uploaded' : 'queued' });
	});
	if (!s.local) void syncTeam(s.teamId);
};

const toRow = ({ state: _s, error: _e, seq: _q, ...row }: LocalEvent): Omit<HuntEvent, 'seq'> => row;
/** The server understood and refused, so retrying won't help. Auth and network problems will. */
const permanent = (code?: string) => !!code && /^(22|23|42501)/.test(code);

const pushEvents = async (teamId: string) => {
	const queued = await db.events.where({ team_id: teamId, state: 'queued' }).toArray();
	const send = (rows: LocalEvent[]) => playerApi.from('events').upsert(rows.map(toRow), { onConflict: 'id', ignoreDuplicates: true });
	for (let i = 0; i < queued.length; i += 100) {
		const batch = queued.slice(i, i + 100);
		const { error } = await send(batch);
		if (!error) { await db.events.bulkUpdate(batch.map((e) => ({ key: e.id, changes: { state: 'synced' as const } }))); continue; }
		if (!permanent(error.code)) throw new Error(error.message);
		// One bad row mustn't block the rest.
		for (const e of batch) {
			const r = await send([e]);
			if (!r.error) await db.events.update(e.id, { state: 'synced' });
			else if (permanent(r.error.code)) await db.events.update(e.id, { state: 'rejected', error: r.error.message });
			else throw new Error(r.error.message);
		}
	}
};

const pullEvents = async (s: Session) => {
	let from = Math.max(0, s.lastSeq - OVERLAP);
	let last = s.lastSeq;
	for (;;) {
		const rows = ok(await playerApi.from('events').select('*').eq('team_id', s.teamId).gt('seq', from).order('seq').limit(500)) as HuntEvent[];
		await db.events.bulkPut(rows.map((r) => ({ ...r, state: 'synced' as const })));
		if (rows.length) { from = rows[rows.length - 1].seq!; last = Math.max(last, from); }
		if (rows.length < 500) return last;
	}
};

const pushPhotos = async (teamId: string) => {
	for (const p of await db.photos.where({ teamId, state: 'queued' }).toArray()) {
		const { error } = await playerApi.storage.from('photos').upload(p.path, p.blob, { contentType: 'image/jpeg', upsert: false });
		const status = Number((error as { statusCode?: string; status?: number } | null)?.statusCode ?? (error as { status?: number } | null)?.status ?? 0);
		if (!error || status === 409) await db.photos.update(p.id, { state: 'uploaded' });
		else if (status === 413 || status === 415) await db.photos.update(p.id, { state: 'failed', error: error.message });
		else throw new Error(error.message);
	}
};

const pushLocation = async (s: Session) => {
	if (!s.shareLocation || !navigator.geolocation) return;
	const pos = await new Promise<GeolocationPosition | null>((r) => navigator.geolocation.getCurrentPosition(r, () => r(null), { timeout: 8000, maximumAge: 60_000 }));
	if (!pos) return;
	await playerApi.from('team_locations').upsert({ player_id: s.playerId, team_id: s.teamId, lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy, at: new Date(pos.timestamp).toISOString() });
};

const syncChoices = async (s: Session) => {
	const options = ok(await playerApi.rpc('hunt_options', { hid: s.hunt.id })) as HuntOptions;
	if (options.personalise === 'off') return { options };
	const mine = (await db.sessions.get(s.teamId))?.choices;
	if (mine?.dirty) {
		const { interests, needs, driving } = mine;
		const { error } = await playerApi.from('player_choices').upsert({ player_id: s.playerId, team_id: s.teamId, interests, needs, driving });
		if (error) throw new Error(error.message);
		// Still dirty if they changed something meanwhile.
		await db.transaction('rw', db.sessions, async () => {
			const now = (await db.sessions.get(s.teamId))?.choices;
			if (now && JSON.stringify(now) === JSON.stringify(mine)) await db.sessions.update(s.teamId, { choices: { interests, needs, driving } });
		});
	}
	return { options, teamChoices: ok(await playerApi.rpc('team_choices', { tid: s.teamId })) as TeamChoices };
};

const doSync = async (teamId: string) => {
	const s = await db.sessions.get(teamId);
	if (!s || s.local) return;
	const clockOffset = await measureClock();
	const hunt = ok(await playerApi.from('hunts').select(HUNT_COLS).eq('id', s.hunt.id).single()) as HuntInfo;
	let pkg = s.pkg;
	if (hunt.status !== 'draft' && (!pkg || hunt.version_id !== s.hunt.version_id)) {
		const row = ok(await playerApi.from('route_packages').select('content').eq('version_id', hunt.version_id).single());
		pkg = row.content as Session['pkg'];
	}
	if (hunt.status !== 'draft') await pushEvents(teamId);
	const lastSeq = await pullEvents(s);
	const [mates, messages, team, choices, places] = await Promise.all([
		playerApi.from('players').select('id,name').eq('team_id', teamId).order('name').then(ok),
		playerApi.from('messages').select('*').eq('hunt_id', s.hunt.id).order('created_at').then(ok),
		playerApi.from('teams').select('name,start_offset,plan').eq('id', teamId).single().then(ok),
		syncChoices(s),
		playerApi.from('hunt_places').select('area,places').eq('hunt_id', s.hunt.id).maybeSingle().then((r) => { if (r.error) throw new Error(r.error.message); return r.data as Session['places']; }),
	]);
	await db.messages.bulkPut((messages as Message[]).map((m) => ({ ...m, forTeam: teamId })));
	await db.sessions.update(teamId, { hunt, pkg, lastSeq, clockOffset, mates, teamName: team.name, startOffset: team.start_offset, plan: team.plan, places, ...choices, lastSync: new Date().toISOString() });
	if (pkg) void cacheAssets(pkg);
	void playerApi.rpc('touch_player', { pid: s.playerId }).then(() => undefined, () => undefined);
	// Slowest last, so a big photo never delays progress reaching teammates.
	await pushPhotos(teamId);
	void pushLocation(s);
};

const running = new Map<string, Promise<void>>();
const again = new Set<string>();
/** Safe to call any time. Returns false when it couldn't reach the server. */
export const syncTeam = async (teamId: string): Promise<boolean> => {
	if (!navigator.onLine) return false;
	if (running.has(teamId)) {
		again.add(teamId);
		return running.get(teamId)!.then(() => true, () => false);
	}
	const job = doSync(teamId);
	running.set(teamId, job);
	try {
		await job;
		return true;
	} catch (e) {
		console.warn('Sync failed, will retry', e);
		return false;
	} finally {
		running.delete(teamId);
		if (again.delete(teamId)) void syncTeam(teamId);
	}
};

export const useSync = (teamId: string, local?: boolean) => useEffect(() => {
	if (local) return;
	const go = () => { if (document.visibilityState === 'visible') void syncTeam(teamId); };
	go();
	const timer = setInterval(go, 30_000);
	window.addEventListener('online', go);
	document.addEventListener('visibilitychange', go);
	let channel: ReturnType<typeof playerApi.channel> | null = null;
	let gone = false;
	void db.sessions.get(teamId).then(async (s) => {
		// Reads the stored login first, so live updates are authorised.
		await playerApi.auth.getSession();
		if (!s || gone) return;
		channel = playerApi.channel(`team-${teamId}`)
			.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'events', filter: `team_id=eq.${teamId}` }, go)
			.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `hunt_id=eq.${s.hunt.id}` }, go)
			.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'hunts', filter: `id=eq.${s.hunt.id}` }, go)
			.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'teams', filter: `id=eq.${teamId}` }, go)
			.subscribe();
	});
	return () => {
		gone = true;
		clearInterval(timer);
		window.removeEventListener('online', go);
		document.removeEventListener('visibilitychange', go);
		if (channel) void playerApi.removeChannel(channel);
	};
}, [teamId, local]);
