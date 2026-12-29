import axios from 'axios';
import type { ElectronLog } from 'electron-log';
import { delay, inject, singleton } from 'tsyringe';
import type { TypedEmitter } from '../../frontend/src/lib/utils/customEventEmitter';
import { NotificationType } from '../../frontend/src/lib/models/enum';
import type {
	StartggActiveSet,
	StartggConfig,
	StartggQueue,
	StartggState,
} from '../../frontend/src/lib/models/types/startgg';
import {
	activeSetOf,
	bestOfForPlacement,
	buildActiveSet,
	parseQueues,
	pickQueue,
	toTournamentSlug,
	type StartggRawSlot,
	type StartggRawTournament,
} from '../../frontend/src/lib/utils/startgg';
import { scopedLog } from '../utils/logger';
import { MessageHandler } from './messageHandler';
import { ElectronSetService } from './setService';
import { ElectronSettingsStore } from './store/storeSettings';

const API_URL = 'https://api.start.gg/gql/alpha';
const POLL_INTERVAL_MS = 30_000;

const TOURNAMENT_QUERY = `query TournamentQuery($slug: String) {
	tournament(slug: $slug) {
		id
		name
		streamQueue {
			stream { streamName }
			sets { id state round lPlacement startedAt }
		}
	}
}`;

const SET_QUERY = `query SetQuery($setId: ID!) {
	set(id: $setId) {
		slots {
			entrant {
				name
				participants { gamerTag prefix }
			}
		}
	}
}`;

@singleton()
export class StartggService {
	private log: ElectronLog;
	private timer: NodeJS.Timeout | undefined;
	private lastAutoSetId: number | null = null;
	private state: StartggState = {
		tokenSet: false,
		slug: '',
		selectedQueue: -1,
		queues: [],
		activeSet: null,
		syncing: false,
		lastSyncAt: null,
		lastError: null,
		autoFollow: false,
		boThreshold: 8,
	};

	constructor(
		@inject('ElectronLog') log: ElectronLog,
		@inject('ClientEmitter') private clientEmitter: TypedEmitter,
		@inject(delay(() => MessageHandler)) private messageHandler: MessageHandler,
		@inject(delay(() => ElectronSettingsStore)) private storeSettings: ElectronSettingsStore,
		@inject(delay(() => ElectronSetService)) private setService: ElectronSetService
	) {
		this.log = scopedLog(log, 'Startgg');
		this.clientEmitter.on('SetStartggConfig', (patch: Partial<StartggConfig>) => {
			this.storeSettings.setStartggConfig(patch);
			this.applyConfig();
		});
		this.clientEmitter.on('StartggRefresh', () => void this.refresh());
		this.clientEmitter.on('StartggApplySet', (bestOf: 3 | 5) => this.applyActiveSet(bestOf));
		this.applyConfig();
	}

	private applyConfig() {
		const config = this.storeSettings.getStartggConfig();
		if (config.slug !== this.state.slug) this.lastAutoSetId = null;
		this.state = {
			...this.state,
			tokenSet: Boolean(config.token),
			slug: config.slug,
			selectedQueue: config.selectedQueue,
			autoFollow: config.autoFollow,
			boThreshold: config.boThreshold,
		};
		clearInterval(this.timer);
		this.timer = undefined;
		if (!config.token || !config.slug) {
			this.state = { ...this.state, queues: [], activeSet: null, lastError: null, syncing: false };
			this.publish();
			return;
		}
		this.timer = setInterval(() => void this.refresh(), POLL_INTERVAL_MS);
		void this.refresh();
	}

	private async query<T>(token: string, query: string, variables: Record<string, unknown>): Promise<T> {
		const response = await axios.post<{ data?: T; errors?: { message: string }[] }>(
			API_URL,
			{ query, variables },
			{
				headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
				timeout: 10_000,
			}
		);
		const firstError = response.data.errors?.[0]?.message;
		if (firstError) throw new Error(firstError);
		if (!response.data.data) throw new Error('Empty start.gg response');
		return response.data.data;
	}

	async refresh() {
		const config = this.storeSettings.getStartggConfig();
		if (!config.token || !config.slug) return;
		this.state = {
			...this.state,
			tokenSet: Boolean(config.token),
			slug: config.slug,
			autoFollow: config.autoFollow,
			boThreshold: config.boThreshold,
			syncing: true,
			lastError: null,
		};
		this.publish();
		try {
			const data = await this.query<{ tournament: StartggRawTournament | null }>(
				config.token,
				TOURNAMENT_QUERY,
				{ slug: toTournamentSlug(config.slug) }
			);
			if (!data.tournament) throw new Error('Tournament not found — check the link');
			const rawQueues = data.tournament.streamQueue ?? [];
			const queues: StartggQueue[] = parseQueues(data.tournament);
			const selectedQueue = pickQueue(queues, this.state.selectedQueue);
			const active = selectedQueue >= 0 ? activeSetOf(rawQueues[selectedQueue]?.sets) : undefined;
			let activeSet: StartggActiveSet | null = null;
			if (active) {
				const setData = await this.query<{ set: { slots?: StartggRawSlot[] } | null }>(
					config.token,
					SET_QUERY,
					{ setId: active.id }
				);
				activeSet = buildActiveSet(active, setData.set?.slots ?? []);
			}
			this.state = {
				...this.state,
				selectedQueue,
				queues,
				activeSet,
				syncing: false,
				lastSyncAt: Date.now(),
				lastError: null,
			};
			if (selectedQueue !== config.selectedQueue) this.storeSettings.setStartggConfig({ selectedQueue });
			this.maybeAutoStart(activeSet);
		} catch (err) {
			const message = axios.isAxiosError(err)
				? (err.response?.data as { errors?: { message?: string }[] } | undefined)?.errors?.[0]
						?.message ?? err.message
				: err instanceof Error
				? err.message
				: String(err);
			this.log.warn('start.gg refresh failed:', message);
			this.state = { ...this.state, syncing: false, lastSyncAt: Date.now(), lastError: message };
		}
		this.publish();
	}

	applyActiveSet(bestOf: 3 | 5) {
		const activeSet = this.state.activeSet;
		if (!activeSet) return;
		this.lastAutoSetId = activeSet.id;
		this.setService.startSet(
			activeSet.p1Name,
			activeSet.p2Name,
			bestOf,
			true,
			activeSet.isDoubles ? 'doubles' : 'singles'
		);
		this.messageHandler.sendMessage(
			'Notification',
			`start.gg: ${activeSet.p1Name} vs ${activeSet.p2Name}`,
			NotificationType.Success,
			3000
		);
	}

	private maybeAutoStart(activeSet: StartggActiveSet | null) {
		if (!this.state.autoFollow || !activeSet || activeSet.id === this.lastAutoSetId) return;
		const phase = this.setService.getState().phase;
		if (phase !== 'lobby' && phase !== 'setComplete') return;
		const bestOf = bestOfForPlacement(activeSet.lPlacement, this.state.boThreshold);
		this.lastAutoSetId = activeSet.id;
		this.setService.startSet(
			activeSet.p1Name,
			activeSet.p2Name,
			bestOf,
			true,
			activeSet.isDoubles ? 'doubles' : 'singles'
		);
		this.log.info(
			`start.gg auto-started set ${activeSet.id}: ${activeSet.p1Name} vs ${activeSet.p2Name} Bo${bestOf}`
		);
		this.messageHandler.sendMessage(
			'Notification',
			`start.gg: started ${activeSet.p1Name} vs ${activeSet.p2Name} (Bo${bestOf})`,
			NotificationType.Success,
			3000
		);
	}

	private publish() {
		this.messageHandler.sendMessage('Startgg', this.state);
	}
}
