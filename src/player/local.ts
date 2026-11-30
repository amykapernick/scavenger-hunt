import { compileRoute } from '../domain/compile';
import { applyPlaces } from '../domain/places';
import { pointOf } from '../domain/distance';
import { personalised } from '../domain/plan';
import type { RouteContent } from '../domain/types';
import { db } from '../lib/db';

/** Play a route on this device only: practice for players, preview for organisers. */
export const startLocal = async (key: string, route: RouteContent) => {
	const teamId = `local-${key}`;
	await db.transaction('rw', db.sessions, db.events, db.photos, async () => {
		await db.events.where({ team_id: teamId }).delete();
		await db.photos.where({ teamId }).delete();
		await db.sessions.delete(teamId);
	});
	const pkg = applyPlaces(await compileRoute(route), null);
	const travel = route.settings.maxKm !== null && route.settings.driveKm !== route.settings.maxKm && pkg.stops.filter((s) => pointOf(s)).length > 1;
	await db.sessions.put({
		options: { personalise: personalised(route.settings), interests: route.interests, needs: route.needs, travel },
		choices: { interests: [], needs: [], driving: true, dirty: true }, teamChoices: { interests: {}, needs: [], driving: true },
		teamId, playerId: 'local', playerName: 'You', joinCode: '', teamName: 'Practice team', startOffset: 0, pkg, mates: [], lastSeq: 0, clockOffset: 0, lastSync: null, messagesSeenAt: null, shareLocation: false, local: true,
		hunt: { id: 'local', name: route.name, status: 'live', started_at: null, ended_at: null, starts_at: null, ends_at: null, settings: {}, results: null, version_id: 'local' },
	});
	return teamId;
};
