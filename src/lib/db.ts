import Dexie, { type Table } from 'dexie';
import type { PlayerChoices, TeamChoices } from '../domain/plan';
import type { HuntEvent, HuntPlaces, Plan, PlayerPackage, RouteSettings } from '../domain/types';

export interface HuntInfo {
	id: string;
	name: string;
	status: 'draft' | 'live' | 'ended';
	started_at: string | null;
	ended_at: string | null;
	/** Nothing shows before this. */
	starts_at: string | null;
	/** When to be back. A guide, not a cut-off. */
	ends_at: string | null;
	settings: Partial<RouteSettings>;
	results: ResultRow[] | null;
	version_id: string;
}
export interface ResultRow { team_id: string; name: string; rank: number | null; score: number; seconds: number | null; percent?: number | null }
export interface HuntOptions { personalise: 'off' | 'auto' | 'approve'; interests: string[]; needs: string[]; travel: boolean }
export interface Mate { id: string; name: string }

/** Everything a phone needs to play with no signal. */
export interface Session {
	teamId: string;
	playerId: string;
	playerName: string;
	joinCode: string;
	teamName: string;
	startOffset: number;
	hunt: HuntInfo;
	pkg: PlayerPackage | null;
	mates: Mate[];
	lastSeq: number;
	/** Server time minus phone time, ms. */
	clockOffset: number;
	lastSync: string | null;
	messagesSeenAt: string | null;
	shareLocation: boolean;
	/** The organiser's list of stops for this team. */
	plan?: Plan | null;
	/** Where this hunt put stops that could be in several places. */
	places?: HuntPlaces | null;
	options?: HuntOptions;
	/** This player's choices; dirty until sent. */
	choices?: PlayerChoices & { dirty?: boolean };
	teamChoices?: TeamChoices;
	/** Practice and preview: never leaves the device. */
	local?: boolean;
}
export interface LocalEvent extends HuntEvent { state: 'queued' | 'synced' | 'rejected'; error?: string }
export interface LocalPhoto { id: string; teamId: string; path: string; blob: Blob; state: 'queued' | 'uploaded' | 'failed'; error?: string }
export interface Message { id: string; hunt_id: string; team_id: string | null; body: string; created_at: string; forTeam: string }

class HuntDb extends Dexie {
	sessions!: Table<Session, string>;
	events!: Table<LocalEvent, string>;
	photos!: Table<LocalPhoto, string>;
	messages!: Table<Message, [string, string]>;
	constructor() {
		super('scavenger-hunt');
		this.version(1).stores({
			sessions: 'teamId',
			events: 'id, team_id, [team_id+state]',
			photos: 'id, teamId, [teamId+state]',
			messages: '[forTeam+id], forTeam',
		});
	}
}
export const db = new HuntDb();
