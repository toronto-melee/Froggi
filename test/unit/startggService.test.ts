import 'reflect-metadata';
import axios from 'axios';
import type { StartggConfig, StartggState } from '../../frontend/src/lib/models/types/startgg';
import { TypedEmitter } from '../../frontend/src/lib/utils/customEventEmitter';

jest.mock('axios');
jest.mock('../../electron/services/messageHandler', () => ({ MessageHandler: class {} }));
jest.mock('../../electron/services/setService', () => ({ ElectronSetService: class {} }));
jest.mock('../../electron/services/store/storeSettings', () => ({ ElectronSettingsStore: class {} }));

import { StartggService } from '../../electron/services/startggService';

const post = axios.post as jest.Mock;

const tournamentResponse = {
	data: {
		data: {
			tournament: {
				id: 1,
				name: 'Toronto Weekly',
				streamQueue: [
					{ stream: { streamName: 'Main' }, sets: [{ id: 50, state: 1, round: 1, lPlacement: 5 }] },
					{
						stream: { streamName: 'Secondary' },
						sets: [{ id: 51, state: 2, round: 1, lPlacement: 3, startedAt: 1700000000000 }],
					},
				],
			},
		},
	},
};

const setResponse = {
	data: {
		data: {
			set: {
				slots: [
					{ entrant: { name: 'Team A', participants: [{ gamerTag: 'PlayerOne' }] } },
					{ entrant: { name: 'Team B', participants: [{ gamerTag: 'PlayerTwo' }] } },
				],
			},
		},
	},
};

const setup = () => {
	const emitter = new TypedEmitter();
	const log = { info: () => {}, warn: () => {}, error: () => {} };
	const sent: { topic: string; payload: unknown[] }[] = [];
	const messageHandler = { sendMessage: (topic: string, ...payload: unknown[]) => sent.push({ topic, payload }) };
	let stored: StartggConfig = { token: '', slug: '', selectedQueue: -1 };
	const storeSettings = {
		getStartggConfig: () => stored,
		setStartggConfig: (patch: Partial<StartggConfig>) => {
			stored = { ...stored, ...patch };
		},
	};
	const started: unknown[][] = [];
	const setService = {
		startSet: (...args: unknown[]) => started.push(args),
		getState: () => ({ phase: 'lobby' }),
	};
	const service = new StartggService(
		log as never,
		emitter,
		messageHandler as never,
		storeSettings as never,
		setService as never
	);
	const lastState = () => {
		const states = sent.filter((m) => m.topic === 'Startgg').map((m) => m.payload[0] as StartggState);
		return states[states.length - 1];
	};
	return { service, emitter, sent, started, lastState, storeSettings };
};

describe('start.gg service', () => {
	beforeEach(() => {
		post.mockReset();
		jest.useFakeTimers();
	});
	afterEach(() => jest.useRealTimers());

	it('publishes queues and the active set without ever broadcasting the token', async () => {
		post.mockResolvedValueOnce(tournamentResponse).mockResolvedValueOnce(setResponse);
		const { service, lastState, storeSettings } = setup();
		storeSettings.setStartggConfig({ token: 'secret-token', slug: 'https://start.gg/tournament/toronto-weekly' });

		await service.refresh();

		expect(post).toHaveBeenCalledTimes(2);
		expect(post.mock.calls[0][2].headers.Authorization).toBe('Bearer secret-token');
		expect(post.mock.calls[0][1].query).toContain('TournamentQuery');
		expect(post.mock.calls[0][1].variables).toEqual({ slug: 'toronto-weekly' });
		expect(post.mock.calls[1][1].query).toContain('SetQuery');
		expect(post.mock.calls[1][1].variables).toEqual({ setId: 51 });
		expect(JSON.parse(JSON.stringify(lastState()))).toMatchObject({
			tokenSet: true,
			slug: 'https://start.gg/tournament/toronto-weekly',
			selectedQueue: 1,
			queues: [
				{ streamName: 'Main', activeSetId: null },
				{ streamName: 'Secondary', activeSetId: 51 },
			],
			activeSet: {
				id: 51,
				round: 'Winners Finals',
				p1Name: 'PlayerOne',
				p2Name: 'PlayerTwo',
				isDoubles: false,
			},
			syncing: false,
			lastError: null,
		});
		expect(JSON.stringify(lastState())).not.toContain('secret-token');
	});

	it('remembers the queue it picked', async () => {
		post.mockResolvedValueOnce(tournamentResponse).mockResolvedValueOnce(setResponse);
		const { service, storeSettings } = setup();
		storeSettings.setStartggConfig({ token: 't', slug: 'slug' });

		await service.refresh();

		expect(storeSettings.getStartggConfig().selectedQueue).toBe(1);
	});

	it('starts the active set in the dashboard with the chosen best-of', async () => {
		post.mockResolvedValueOnce(tournamentResponse).mockResolvedValueOnce(setResponse);
		const { service, started, sent, storeSettings } = setup();
		storeSettings.setStartggConfig({ token: 't', slug: 'slug' });
		await service.refresh();

		service.applyActiveSet(5);

		expect(started).toEqual([['PlayerOne', 'PlayerTwo', 5, true, 'singles']]);
		expect(sent.some((m) => m.topic === 'Notification')).toBe(true);
	});

	it('reports API errors in the state instead of throwing', async () => {
		post.mockRejectedValueOnce(new Error('Request failed with status code 401'));
		const { service, lastState, storeSettings } = setup();
		storeSettings.setStartggConfig({ token: 'bad', slug: 'slug' });

		await service.refresh();

		expect(lastState()).toMatchObject({
			syncing: false,
			lastError: 'Request failed with status code 401',
			activeSet: null,
		});
	});

	it('reports a missing tournament', async () => {
		post.mockResolvedValueOnce({ data: { data: { tournament: null } } });
		const { service, lastState, storeSettings } = setup();
		storeSettings.setStartggConfig({ token: 't', slug: 'nope' });

		await service.refresh();

		expect(lastState().lastError).toContain('Tournament not found');
	});

	it('does nothing without a token or tournament link', async () => {
		const { service, sent } = setup();
		await service.refresh();
		expect(post).not.toHaveBeenCalled();
		expect(sent.filter((m) => m.topic === 'Startgg').length).toBe(1);
	});

	it('re-arms polling when the config changes', async () => {
		post.mockResolvedValue(tournamentResponse);
		const { emitter, storeSettings } = setup();
		emitter.emit('SetStartggConfig', { token: 't', slug: 'slug' });
		expect(storeSettings.getStartggConfig()).toMatchObject({ token: 't', slug: 'slug' });
		expect(jest.getTimerCount()).toBeGreaterThan(0);
		emitter.emit('SetStartggConfig', { token: '', slug: '' });
		expect(jest.getTimerCount()).toBe(0);
	});
});
