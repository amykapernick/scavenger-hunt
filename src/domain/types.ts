/** Route content as the organiser edits it, and the stripped-down package players download. */

export type CipherKind = 'caesar' | 'vigenere' | 'atbash' | 'a1z26' | 'morse' | 'reverse' | 'anagram' | 'binary';
export type FlowMode = 'fixed' | 'rotated' | 'branching';
export type ScoringMode = 'points' | 'time' | 'none';

export interface Theme {
	primary: string;
	accent: string;
	background: string;
	emoji: string;
	logo?: string;
	cover?: string;
}

export interface RouteSettings {
	flow: FlowMode;
	/** Rotated flow: everyone still ends at the last stop. */
	pinLastStop: boolean;
	scoring: ScoringMode;
	wrongPenalty: number;
	/** Time scoring: seconds added per hint / skip. */
	hintPenaltySec: number;
	skipPenaltySec: number;
	allowSkip: boolean;
	askLocation: boolean;
	/** Build each team's stops from their interests and needs. */
	personalise: 'off' | 'auto' | 'approve';
	/** Personalised: how many stops each team gets. null = all of them. */
	stopCount: number | null;
	/** Personalised: how far stops can be from the middle one, on foot. null = any distance. */
	maxKm: number | null;
	/** The same, for teams who are all happy to drive. */
	driveKm: number | null;
	/** Personalised: put each team's stops in a short order. */
	shortestOrder: boolean;
}

export interface Hint { id: string; text: string; cost: number }
export interface Option { id: string; label: string }

interface ChallengeBase {
	id: string;
	title: string;
	prompt: string;
	image?: string;
	points: number;
	required: boolean;
	hints: Hint[];
	/** Which of the stop's points it's at. */
	pointId?: string;
}
export type Challenge = ChallengeBase & (
	| { kind: 'text'; answers: string[] }
	| { kind: 'number'; answer: number; tolerance: number }
	/** correct = null means any choice is accepted (use it to branch). */
	| { kind: 'choice'; options: Option[]; correct: string | null }
	| { kind: 'qr'; code: string }
	| { kind: 'photo' }
	/** answers empty = the decoded message itself is the answer. */
	| { kind: 'cipher'; cipher: CipherKind; key: string; message: string; answers: string[] }
);
export type ChallengeKind = Challenge['kind'];

export type NextRule =
	| { type: 'next' }
	| { type: 'goto'; stopId: string }
	| { type: 'branch'; challengeId: string; cases: Record<string, string>; fallback: string | null }
	| { type: 'finish' };

export interface StopLocation {
	id?: string;
	/** Interests and needs of just this spot, when it's used as its own stop. */
	tags?: string[];
	name: string;
	address?: string;
	lat?: number | null;
	lng?: number | null;
}

export interface Stop {
	id: string;
	title: string;
	/** Shown before the stop is revealed. */
	clue: string;
	clueImage?: string;
	/** Must be solved to reveal the stop. */
	gate: Challenge | null;
	location: StopLocation;
	/** An idea or one of several places: each hunt settles where. */
	choose: boolean;
	options: StopLocation[];
	/** Several points within the stop, all part of it. */
	points: StopLocation[];
	/** Story / instructions once revealed. */
	body: string;
	image?: string;
	challenges: Challenge[];
	outro: string;
	next: NextRule;
	durationMin: number | null;
	/** Always included when stops are personalised. */
	mustDo: boolean;
	interests: string[];
	/** Needs this stop suits. Anything not listed counts as possibly unsuitable. */
	needs: string[];
}

export interface RouteContent {
	name: string;
	description: string;
	theme: Theme;
	settings: RouteSettings;
	/** What players can choose from. */
	interests: string[];
	needs: string[];
	stops: Stop[];
	finishMessage: string;
}

/** The portable file/link format. */
export interface RouteFile {
	format: 'scavenger-hunt-route';
	formatVersion: 1;
	/** Bundled templates only: add to a brand new install automatically. */
	autoInstall?: boolean;
	route: RouteContent;
}

export type Check =
	| { type: 'hash'; salt: string; hashes: string[] }
	| { type: 'number'; enc: string }
	| { type: 'any' };

export interface PlayerChallenge {
	id: string;
	kind: ChallengeKind;
	title: string;
	prompt: string;
	image?: string;
	points: number;
	required: boolean;
	hints: Hint[];
	pointId?: string;
	options?: Option[];
	cipherText?: string;
	check: Check;
}
export type PlayerStop = Omit<Stop, 'gate' | 'challenges'> & {
	gate: PlayerChallenge | null;
	challenges: PlayerChallenge[];
};
export interface PlayerPackage extends Omit<RouteContent, 'stops'> { stops: PlayerStop[] }

export interface HuntPlaces {
	/** Automatic choices pick the option nearest this. */
	area: { name: string; lat: number; lng: number } | null;
	/** By stop id, or by point id for points left out. */
	places: Record<string, StopLocation | 'leave-out'>;
}
export interface PlanStop { id: string; optional?: boolean; flags?: string[] }
export interface Plan { stops: PlanStop[] }

export type PlayerEventType = 'start' | 'opt' | 'answer' | 'hint' | 'photo' | 'skip' | 'leave';
export type OrganiserEventType = 'org_complete' | 'org_skip_stop' | 'org_score' | 'org_review' | 'org_hint';
export interface HuntEvent {
	id: string;
	hunt_id: string;
	team_id: string;
	player_id: string | null;
	type: PlayerEventType | OrganiserEventType;
	stop_id: string | null;
	challenge_id: string | null;
	payload: EventPayload;
	at: string;
	seq?: number;
}
export interface EventPayload {
	correct?: boolean;
	value?: string;
	hintId?: string;
	path?: string;
	delta?: number;
	reason?: string;
	photoId?: string;
	status?: 'approved' | 'rejected';
	points?: number;
	text?: string;
	/** start: the stops this team settled on. */
	plan?: Plan;
	/** opt: taking on an optional stop, or passing. */
	take?: boolean;
}
