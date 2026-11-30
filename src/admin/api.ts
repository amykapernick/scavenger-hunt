import { compileRoute, validateRoute } from '../domain/compile';
import { cloneRoute, mapImages, newRoute, parseRouteFile, randomCode, toRouteFile, uid } from '../domain/factory';
import type { TeamChoices } from '../domain/plan';
import { readPlace } from '../domain/factory';
import { noPlaces } from '../domain/places';
import type { EventPayload, HuntEvent, HuntPlaces, OrganiserEventType, Plan, PlayerPackage, RouteContent, RouteFile, RouteSettings, StopLocation } from '../domain/types';
import type { HuntInfo } from '../lib/db';
import { shrinkImage } from '../lib/assets';
import { adminApi as api, ok } from '../lib/supabase';
import { templates } from '../lib/templates';

export interface RouteRow { id: string; name: string; draft: RouteContent; archived_at: string | null; created_at: string; updated_at: string }
export interface VersionRow { id: string; route_id: string; version: number; created_at: string }
export interface HuntRow extends HuntInfo { route_id: string; signup_code: string | null; archived_at: string | null; created_at: string }
export interface TeamRow { id: string; hunt_id: string; name: string; join_code: string; start_offset: number; plan: Plan | null }
export interface PlayerRow { id: string; team_id: string; name: string; last_seen: string }
export interface LocationRow { id: string; name: string; address: string; notes: string; lat: number | null; lng: number | null; tags: string[]; region: string; duration_min: number | null; choose: boolean; options: StopLocation[]; points: StopLocation[] }

// Routes
export const listRoutes = async () => ok(await api.from('routes').select('id,name,archived_at,created_at,updated_at').order('updated_at', { ascending: false })) as Omit<RouteRow, 'draft'>[];
export const getRoute = async (id: string) => ok(await api.from('routes').select('*').eq('id', id).single()) as RouteRow;
export const createRoute = async (draft: RouteContent) => (ok(await api.from('routes').insert({ name: draft.name, draft }).select('id').single()) as { id: string }).id;
export const createBlank = () => createRoute(newRoute());
export const duplicateRoute = async (id: string) => { const r = await getRoute(id); return createRoute(cloneRoute(r.draft, `${r.name} (copy)`, true)); };
export const archiveRoute = async (id: string, on: boolean) => { ok(await api.from('routes').update({ archived_at: on ? new Date().toISOString() : null }).eq('id', id)); };
/** Only saves if nobody else has since you loaded it. */
export const saveRoute = async (id: string, draft: RouteContent, loadedAt: string) => {
	const rows = ok(await api.from('routes').update({ draft, name: draft.name || 'Untitled route' }).eq('id', id).eq('updated_at', loadedAt).select('updated_at')) as { updated_at: string }[];
	if (!rows.length) throw new Error('Someone else has changed this route. Reload to get their version before editing.');
	return rows[0].updated_at;
};
export const listVersions = async (routeId: string) => ok(await api.from('route_versions').select('id,route_id,version,created_at').eq('route_id', routeId).order('version', { ascending: false })) as VersionRow[];
export const publishRoute = async (id: string, draft: RouteContent) => {
	const problems = validateRoute(draft);
	if (problems.length) throw new Error(problems.map((p) => p.message).join('. '));
	return ok(await api.rpc('publish_route', { rid: id, src: draft, pkg: await compileRoute(draft) })) as string;
};
export const restoreVersion = async (versionId: string) => (ok(await api.from('route_versions').select('source').eq('id', versionId).single()) as { source: RouteContent }).source;

// Images
export const uploadImage = async (file: Blob) => {
	const png = file.type === 'image/png' || file.type === 'image/webp';
	const blob = await shrinkImage(file, 1600, png ? 'image/webp' : 'image/jpeg');
	const path = `${uid()}.${blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg'}`;
	ok(await api.storage.from('assets').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' }));
	return api.storage.from('assets').getPublicUrl(path).data.publicUrl;
};
const toDataUrl = async (src: string) => {
	if (src.startsWith('data:')) return src;
	const res = await fetch(src);
	if (!res.ok) throw new Error('Couldn’t include one of the images');
	const blob = await res.blob();
	return new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result as string); r.onerror = reject; r.readAsDataURL(blob); });
};

// Sharing: one self-contained file, images included, so it works on any install.
export const exportRoute = async (route: RouteContent): Promise<RouteFile> => toRouteFile(await mapImages(route, toDataUrl));
export const importRoute = async (data: unknown): Promise<string> => {
	const parsed = cloneRoute(parseRouteFile(data));
	return createRoute(await mapImages(parsed, async (src) => {
		try { return await uploadImage(await (await fetch(src)).blob()); } catch { return undefined; }
	}));
};
export const shareLink = async (route: RouteContent) => {
	const path = `${uid()}.json`;
	ok(await api.storage.from('shares').upload(path, new Blob([JSON.stringify(await exportRoute(route))], { type: 'application/json' }), { contentType: 'application/json' }));
	return api.storage.from('shares').getPublicUrl(path).data.publicUrl;
};
export const importFromUrl = async (url: string) => {
	const u = new URL(url.trim());
	if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') throw new Error('The link must start with https://');
	const res = await fetch(u, { credentials: 'omit' });
	if (!res.ok) throw new Error(`That link didn’t work (${res.status})`);
	return importRoute(await res.json().catch(() => { throw new Error('That link isn’t a route file'); }));
};
/** A brand new install starts with the bundled templates. */
export const installTemplates = async () => { for (const t of templates) if (t.data.autoInstall) await importRoute(t.data); };

// Locations
export const listLocations = async () => ok(await api.from('locations').select('*').order('name')) as LocationRow[];
export const saveLocation = async (l: Partial<LocationRow>) => { ok(await api.from('locations').upsert(l)); };
export const deleteLocation = async (id: string) => { ok(await api.from('locations').delete().eq('id', id)); };
export const importLocations = async (data: unknown) => {
	if (!Array.isArray(data)) throw new Error('Expected a list of locations');
	const text = (v: unknown) => typeof v === 'string' ? v : '';
	// A name can be there more than once on purpose. Only skip as many as are already saved.
	const have = new Map<string, number>();
	for (const l of await listLocations()) { const k = l.name.trim().toLowerCase(); have.set(k, (have.get(k) ?? 0) + 1); }
	const rows: Omit<LocationRow, 'id'>[] = [];
	for (const x of data as Record<string, unknown>[]) {
		const name = text(x?.name).trim();
		if (!name) continue;
		const saved = have.get(name.toLowerCase()) ?? 0;
		if (saved > 0) { have.set(name.toLowerCase(), saved - 1); continue; }
		rows.push({ name, address: text(x.address), notes: text(x.notes), lat: typeof x.lat === 'number' ? x.lat : null, lng: typeof x.lng === 'number' ? x.lng : null, tags: Array.isArray(x.tags) ? x.tags.filter((t): t is string => typeof t === 'string') : [], region: text(x.region), duration_min: typeof x.duration_min === 'number' ? Math.round(x.duration_min) : null, choose: x.choose === true, options: Array.isArray(x.options) ? x.options.map(readPlace) : [], points: Array.isArray(x.points) ? x.points.map((p) => ({ ...readPlace(p), id: uid() })) : [] });
	}
	if (rows.length) ok(await api.from('locations').insert(rows));
	return rows.length;
};

// Hunts (one playing of a route)
export const listHunts = async () => ok(await api.from('hunts').select('*, routes(name)').order('created_at', { ascending: false })) as (HuntRow & { routes: { name: string } })[];
export const createHunt = async (h: { name: string; route_id: string; version_id: string; starts_at: string | null; ends_at: string | null; settings: Partial<RouteSettings> }) => (ok(await api.from('hunts').insert(h).select('id').single()) as { id: string }).id;
export const updateHunt = async (id: string, patch: Partial<HuntRow>) => { ok(await api.from('hunts').update(patch).eq('id', id)); };
/** Same route and settings, fresh teams with new codes and no progress. */
export const duplicateHunt = async (h: HuntRow, withTeams: boolean) => {
	const id = await createHunt({ name: `${h.name} (copy)`, route_id: h.route_id, version_id: h.version_id, starts_at: null, ends_at: null, settings: h.settings });
	if (withTeams) for (const t of await listTeams(h.id)) await addTeam(id, t.name, t.start_offset);
	return id;
};
export const getHunt = async (id: string) => {
	const hunt = ok(await api.from('hunts').select('*').eq('id', id).single()) as HuntRow;
	const [pkg, version, places] = await Promise.all([
		api.from('route_packages').select('content').eq('version_id', hunt.version_id).single().then(ok),
		api.from('route_versions').select('version,source').eq('id', hunt.version_id).single().then(ok),
		api.from('hunt_places').select('area,places').eq('hunt_id', id).maybeSingle().then((r) => { if (r.error) throw new Error(r.error.message); return (r.data as HuntPlaces | null) ?? noPlaces(); }),
	]);
	return { hunt, pkg: pkg.content as PlayerPackage, source: version.source as RouteContent, version: version.version as number, places };
};
const removePhotos = async (paths: string[]) => {
	const gone = ok(await api.storage.from('photos').remove(paths)) as unknown[];
	// Storage reports success even when it deletes nothing.
	if (gone.length < paths.length) throw new Error('Some photos couldn’t be deleted. Try again.');
};
export const deletePhoto = (path: string) => removePhotos([path]);
export const getPhoto = async (path: string) => { const { data, error } = await api.storage.from('photos').download(path); if (error) throw error; return data; };
/** Photos, locations and messages. Names, scores and results stay. */
export const cleanHunt = async (huntId: string) => {
	const folders = ok(await api.storage.from('photos').list(huntId, { limit: 1000 })) as { name: string }[];
	for (const f of folders) {
		for (;;) {
			const files = ok(await api.storage.from('photos').list(`${huntId}/${f.name}`, { limit: 100 })) as { name: string }[];
			if (!files.length) break;
			await removePhotos(files.map((x) => `${huntId}/${f.name}/${x.name}`));
		}
	}
	const { error } = await api.rpc('clean_hunt', { hid: huntId });
	if (error) throw new Error(error.message);
};
export const savePlaces = async (hunt_id: string, p: HuntPlaces) => { const { error } = await api.from('hunt_places').upsert({ hunt_id, area: p.area, places: p.places }); if (error) throw new Error(error.message); };
export const listTeams = async (huntId: string) => ok(await api.from('teams').select('*').eq('hunt_id', huntId).order('created_at')) as TeamRow[];
export const addTeam = async (hunt_id: string, name: string, start_offset: number) => { ok(await api.from('teams').insert({ hunt_id, name, start_offset, join_code: randomCode() })); };
export const teamChoices = async (tid: string) => ok(await api.rpc('team_choices', { tid })) as TeamChoices;
export const updateTeam = async (id: string, patch: Partial<TeamRow>) => { ok(await api.from('teams').update(patch).eq('id', id)); };
export const deleteTeam = async (id: string) => { ok(await api.from('teams').delete().eq('id', id)); };
export const listPlayers = async (teamIds: string[]) => teamIds.length ? ok(await api.from('players').select('id,team_id,name,last_seen').in('team_id', teamIds).order('name')) as PlayerRow[] : [];
export const removePlayer = async (id: string) => { ok(await api.from('players').delete().eq('id', id)); };
export const listEvents = async (huntId: string) => {
	const out: HuntEvent[] = [];
	for (let from = 0; ;) {
		const rows = ok(await api.from('events').select('*').eq('hunt_id', huntId).gt('seq', from).order('seq').limit(1000)) as HuntEvent[];
		out.push(...rows);
		if (rows.length < 1000) return out;
		from = rows[rows.length - 1].seq!;
	}
};
export const organiserEvent = async (team: TeamRow, type: OrganiserEventType, ref: { stopId?: string; challengeId?: string }, payload: EventPayload = {}) => {
	ok(await api.from('events').insert({ id: uid(), hunt_id: team.hunt_id, team_id: team.id, player_id: null, type, stop_id: ref.stopId ?? null, challenge_id: ref.challengeId ?? null, payload, at: new Date().toISOString() }));
};
export const listMessages = async (huntId: string) => ok(await api.from('messages').select('*').eq('hunt_id', huntId).order('created_at', { ascending: false })) as { id: string; team_id: string | null; body: string; created_at: string }[];
export const sendMessage = async (hunt_id: string, team_id: string | null, body: string) => { ok(await api.from('messages').insert({ hunt_id, team_id, body })); };
export const listPositions = async (teamIds: string[]) => teamIds.length ? ok(await api.from('team_locations').select('*').in('team_id', teamIds)) as { player_id: string; team_id: string; lat: number; lng: number; accuracy: number | null; at: string }[] : [];

// People
export const listOrganisers = async () => ok(await api.from('organisers').select('user_id,email,role').order('created_at')) as { user_id: string; email: string; role: string }[];
export const listInvites = async () => ok(await api.from('organiser_invites').select('email')) as { email: string }[];
export const invite = async (email: string) => { ok(await api.from('organiser_invites').insert({ email: email.trim().toLowerCase() })); };
export const uninvite = async (email: string) => { ok(await api.from('organiser_invites').delete().eq('email', email)); };
export const removeOrganiser = async (id: string) => { ok(await api.from('organisers').delete().eq('user_id', id)); };
