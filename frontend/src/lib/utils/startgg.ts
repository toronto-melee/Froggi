import type { StartggActiveSet, StartggQueue } from '../models/types/startgg';

export interface StartggRawSet {
	id: number;
	state: number;
	round: number;
	lPlacement: number;
	startedAt?: number | null;
}

export interface StartggRawQueue {
	stream?: { streamName?: string | null } | null;
	sets?: StartggRawSet[] | null;
}

export interface StartggRawTournament {
	name?: string | null;
	streamQueue?: StartggRawQueue[] | null;
}

export interface StartggRawSlot {
	entrant?: {
		name?: string | null;
		participants?: { gamerTag?: string | null; prefix?: string | null }[] | null;
	} | null;
}

export const STARTGG_ACTIVE_SET_STATE = 2;

const ROUND_WINNERS: Record<number, string> = {
	2: 'Grand Finals',
	3: 'Winners Finals',
	5: 'Winners Semis',
};

const ROUND_LOSERS: Record<number, string> = {
	3: 'Losers Finals',
	4: 'Losers Semis',
	5: 'Losers Top 6',
	7: 'Losers Top 8',
};

export const toTournamentSlug = (input: string): string => {
	const fromUrl = /(?:start\.gg|smash\.gg)\/tournament\/([^/?#]+)/i.exec(input);
	return (fromUrl?.[1] ?? input).trim().toLowerCase();
};

export const roundLabel = (round: number, lPlacement: number): string => {
	if (!Number.isFinite(round) || !Number.isFinite(lPlacement)) return '';
	if (lPlacement > 8) return round >= 0 ? `Winners Round ${round}` : `Losers Round ${Math.abs(round + 2)}`;
	return (round >= 0 ? ROUND_WINNERS : ROUND_LOSERS)[lPlacement] ?? String(round);
};

export const activeSetOf = (sets: StartggRawSet[] | null | undefined): StartggRawSet | undefined =>
	(sets ?? []).find((set) => set.state === STARTGG_ACTIVE_SET_STATE);

export const parseQueues = (tournament: StartggRawTournament): StartggQueue[] =>
	(tournament.streamQueue ?? []).map((queue) => ({
		streamName: queue.stream?.streamName?.trim() || 'Stream',
		activeSetId: activeSetOf(queue.sets)?.id ?? null,
	}));

export const pickQueue = (queues: StartggQueue[], preferred: number): number => {
	if (preferred >= 0 && preferred < queues.length) return preferred;
	const withActive = queues.findIndex((queue) => queue.activeSetId !== null);
	if (withActive >= 0) return withActive;
	return queues.length > 0 ? 0 : -1;
};

export const bestOfForPlacement = (lPlacement: number, threshold: number): 3 | 5 =>
	threshold >= 0 && lPlacement <= threshold ? 5 : 3;

export const buildActiveSet = (set: StartggRawSet, slots: StartggRawSlot[]): StartggActiveSet => {
	const isDoubles = slots.some((slot) => (slot.entrant?.participants?.length ?? 0) > 1);
	const names = slots.map((slot) =>
		isDoubles
			? slot.entrant?.name?.trim() || 'Team'
			: slot.entrant?.participants?.[0]?.gamerTag?.trim() || slot.entrant?.name?.trim() || 'Player'
	);
	return {
		id: set.id,
		round: roundLabel(set.round, set.lPlacement),
		p1Name: names[0] ?? 'Player 1',
		p2Name: names[1] ?? 'Player 2',
		isDoubles,
		lPlacement: set.lPlacement,
		startedAt: set.startedAt ?? null,
	};
};
