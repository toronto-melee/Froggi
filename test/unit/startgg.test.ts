import {
	activeSetOf,
	bestOfForPlacement,
	buildActiveSet,
	parseQueues,
	pickQueue,
	roundLabel,
	toTournamentSlug,
} from '../../frontend/src/lib/utils/startgg';

describe('start.gg mapping', () => {
	it('reads the tournament slug from a link or a bare slug', () => {
		expect(toTournamentSlug('https://start.gg/tournament/toronto-weekly-42/event/melee-singles')).toBe(
			'toronto-weekly-42'
		);
		expect(toTournamentSlug('https://www.start.gg/tournament/Toronto-Weekly-42?x=1')).toBe('toronto-weekly-42');
		expect(toTournamentSlug('https://smash.gg/tournament/old-link')).toBe('old-link');
		expect(toTournamentSlug('  Toronto-Weekly-42 ')).toBe('toronto-weekly-42');
	});

	it('labels rounds from round and loser placement', () => {
		expect(roundLabel(1, 2)).toBe('Grand Finals');
		expect(roundLabel(1, 3)).toBe('Winners Finals');
		expect(roundLabel(1, 5)).toBe('Winners Semis');
		expect(roundLabel(-1, 3)).toBe('Losers Finals');
		expect(roundLabel(-1, 4)).toBe('Losers Semis');
		expect(roundLabel(-1, 5)).toBe('Losers Top 6');
		expect(roundLabel(-1, 7)).toBe('Losers Top 8');
		expect(roundLabel(3, 17)).toBe('Winners Round 3');
		expect(roundLabel(-4, 17)).toBe('Losers Round 2');
		expect(roundLabel(1, 9)).toBe('Winners Round 1');
		expect(roundLabel(NaN, 3)).toBe('');
	});

	it('finds the active set and lists stream queues', () => {
		const tournament = {
			streamQueue: [
				{ stream: { streamName: 'Main' }, sets: [{ id: 10, state: 1, round: 1, lPlacement: 5 }] },
				{
					stream: { streamName: 'Secondary' },
					sets: [
						{ id: 11, state: 1, round: 1, lPlacement: 5 },
						{ id: 12, state: 2, round: 1, lPlacement: 3, startedAt: 1700000000000 },
					],
				},
			],
		};
		expect(parseQueues(tournament)).toEqual([
			{ streamName: 'Main', activeSetId: null },
			{ streamName: 'Secondary', activeSetId: 12 },
		]);
		expect(activeSetOf(tournament.streamQueue[1].sets)?.id).toBe(12);
		expect(activeSetOf(undefined)).toBeUndefined();
	});

	it('keeps the chosen queue, else the one with an active set, else the first', () => {
		const queues = [
			{ streamName: 'Main', activeSetId: null },
			{ streamName: 'Secondary', activeSetId: 12 },
		];
		expect(pickQueue(queues, 0)).toBe(0);
		expect(pickQueue(queues, -1)).toBe(1);
		expect(pickQueue(queues, 5)).toBe(1);
		expect(pickQueue([{ streamName: 'Main', activeSetId: null }], -1)).toBe(0);
		expect(pickQueue([], -1)).toBe(-1);
	});

	it('picks best-of from the loser placement and the cutoff', () => {
		expect(bestOfForPlacement(3, 8)).toBe(5);
		expect(bestOfForPlacement(8, 8)).toBe(5);
		expect(bestOfForPlacement(9, 8)).toBe(3);
		expect(bestOfForPlacement(17, 8)).toBe(3);
		expect(bestOfForPlacement(3, -1)).toBe(3);
	});

	it('builds a singles set from gamer tags, falling back to entrant names', () => {
		const set = { id: 12, state: 2, round: 1, lPlacement: 3, startedAt: 1700000000000 };
		expect(
			buildActiveSet(set, [
				{ entrant: { name: 'Team A', participants: [{ gamerTag: 'Mango', prefix: 'C9' }] } },
				{ entrant: { name: 'FallbackName', participants: [{ gamerTag: null }] } },
			])
		).toEqual({
			id: 12,
			round: 'Winners Finals',
			p1Name: 'Mango',
			p2Name: 'FallbackName',
			isDoubles: false,
			lPlacement: 3,
			startedAt: 1700000000000,
		});
	});

	it('builds a doubles set from team names and fills missing slots', () => {
		const set = { id: 13, state: 2, round: -1, lPlacement: 3 };
		expect(
			buildActiveSet(set, [
				{ entrant: { name: 'Team One', participants: [{ gamerTag: 'A' }, { gamerTag: 'B' }] } },
				{ entrant: { name: 'Team Two', participants: [{ gamerTag: 'C' }, { gamerTag: 'D' }] } },
			])
		).toMatchObject({ p1Name: 'Team One', p2Name: 'Team Two', isDoubles: true, round: 'Losers Finals', startedAt: null });
		expect(buildActiveSet(set, [])).toMatchObject({ p1Name: 'Player 1', p2Name: 'Player 2', isDoubles: false });
	});
});
