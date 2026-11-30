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
	timeLimitMin: number | null;
	askLocation: boolean;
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
	/** Story / instructions once revealed. */
	body: string;
	image?: string;
	challenges: Challenge[];
	outro: string;
	next: NextRule;
}

export interface RouteContent {
	name: string;
	description: string;
	theme: Theme;
	settings: RouteSettings;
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
	options?: Option[];
	cipherText?: string;
	check: Check;
}
export type PlayerStop = Omit<Stop, 'gate' | 'challenges'> & {
	gate: PlayerChallenge | null;
	challenges: PlayerChallenge[];
};
export interface PlayerPackage extends Omit<RouteContent, 'stops'> { stops: PlayerStop[] }

export type PlayerEventType = 'start' | 'answer' | 'hint' | 'photo' | 'skip' | 'leave';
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
}
