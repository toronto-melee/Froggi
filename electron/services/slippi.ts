import { ConsoleConnection, DolphinConnection, Ports, ConnectionEvent, DolphinMessageType, ConnectionStatus, SlpStream } from '@slippi/slippi-js/node';
import { inject, singleton } from 'tsyringe';
import type { ElectronLog } from 'electron-log';
import { ConnectionState, NotificationType } from '../../frontend/src/lib/models/enum';
import { ElectronDolphinStore } from './store/storeDolphin';
import { Api } from './api';
import { ElectronSettingsStore } from './store/storeSettings';
import { findPlayKey } from '../utils/playkey';
import { scopedLog } from '../utils/logger';
import { ElectronCurrentPlayerStore } from './store/storeCurrentPlayer';
import { MemoryRead } from './memoryRead';
import { isDolphinRunning } from '../utils/dolphinProcess';
import { MessageHandler } from './messageHandler';
import { SqliteCurrentPlayer } from './sqlite/sqliteCurrentPlayer';
import { dateTimeNow } from './../utils/functions';
import { ElectronSessionStore } from './store/storeSession';
import { OverlayInjector } from './injectOverlay';
import { ElectronFroggiStore } from './store/storeFroggi';
import type { TypedEmitter } from '../../frontend/src/lib/utils/customEventEmitter';
import type { SlippiConnectionSettings } from '../../frontend/src/lib/models/types/froggiConfigTypes';
import { RELAY_HOST } from '../../frontend/src/lib/utils/slippiConnection';
import { tryProcessSlpData } from '../utils/slpStreamGuard';

@singleton()
export class SlippiJs {
	dolphinConnection = new DolphinConnection();
	relayConnection: ConsoleConnection | null = null;
	private dolphinProcessInterval: NodeJS.Timeout;
	private slpErrorNotified = false;
	constructor(
		@inject('ElectronLog') private log: ElectronLog,
		@inject('SlpStream') private slpStream: SlpStream,
		@inject(Api) private api: Api,
		@inject(SqliteCurrentPlayer) private sqliteCurrentPlayer: SqliteCurrentPlayer,
		@inject(ElectronCurrentPlayerStore) private storeCurrentPlayer: ElectronCurrentPlayerStore,
		@inject(ElectronDolphinStore) private storeDolphin: ElectronDolphinStore,
		@inject(ElectronSessionStore) private storeSession: ElectronSessionStore,
		@inject(ElectronSettingsStore) private storeSettings: ElectronSettingsStore,
		@inject(MessageHandler) private messageHandler: MessageHandler,
		@inject(MemoryRead) private memoryRead: MemoryRead,
		@inject(OverlayInjector) private overlayInjection: OverlayInjector,
		@inject(ElectronFroggiStore) private storeFroggi: ElectronFroggiStore,
		@inject('ClientEmitter') private clientEmitter: TypedEmitter
	) {
		this.initSlippiJs();
	}

	initSlippiJs() {
		this.log = scopedLog(this.log, 'Slippi');
		this.log.info('Initializing SlippiJs');
		this.clientEmitter.on('SetSlippiConnection', () =>
			setTimeout(() => this.applyConnectionSettings(), 0)
		);
		const settings = this.connectionSettings;
		if (settings.mode === 'relay') this.connectRelay(settings);
		else this.startProcessSearchInterval();

		this.dolphinConnection.on(ConnectionEvent.STATUS_CHANGE, async (status) => {
			this.log.info('Dolphin Connection State:', ConnectionStatus[status]);
			if (status === ConnectionStatus.DISCONNECTED) {
				this.handleDisconnected();
			}
			if (status === ConnectionStatus.CONNECTED) {
				this.messageHandler.sendMessage('Notification', 'Dolphin connected', NotificationType.Success);
				await this.handleConnected();
			}
			if (status === ConnectionStatus.CONNECTING) {
				this.handleConnecting();
			}
		});

		this.dolphinConnection.on(ConnectionEvent.MESSAGE, (raw) => {
			const message = raw as { type: DolphinMessageType; payload?: string };
			switch (message.type) {
				case DolphinMessageType.CONNECT_REPLY:
					this.log.info('Connected: ', message);
					break;
				case DolphinMessageType.GAME_EVENT:
					{
						const decoded = Buffer.from(message.payload ?? '', 'base64');
						this.handleSlpData(decoded);
						break;
					}
			}
		});

		this.dolphinConnection.on(ConnectionEvent.ERROR, (err) => {
			// Log the error messages we get from Dolphin
			this.log.error('Dolphin connection error', err);
			if (String(err instanceof Error ? err.message : err).includes('Unexpected game data cursor')) {
				this.messageHandler.sendMessage('Notification', "Dolphin connection seems unstable, consider restarting.", NotificationType.Danger, 5000);
			}
		});
	}

	private get connectionSettings(): SlippiConnectionSettings {
		return this.storeFroggi.getSlippiConnection();
	}

	private applyConnectionSettings() {
		const settings = this.connectionSettings;
		this.stopProcessSearchInterval();
		this.relayConnection?.disconnect();
		this.relayConnection = null;
		this.dolphinConnection.disconnect();
		this.slpErrorNotified = false;
		this.storeDolphin.setDolphinConnectionState(ConnectionState.Disconnected);
		if (settings.mode === 'relay') this.connectRelay(settings);
		else this.startProcessSearchInterval();
	}

	private connectRelay(settings: SlippiConnectionSettings) {
		const relay = new ConsoleConnection();
		this.relayConnection = relay;
		let everConnected = false;
		const retry = () => {
			if (everConnected || this.relayConnection !== relay) return;
			setTimeout(() => {
				if (this.relayConnection !== relay) return;
				this.connectRelay(settings);
			}, 3000);
		};
		this.storeDolphin.setDolphinConnectionState(ConnectionState.Connecting);
		this.log.info(`Connecting to console relay on port ${settings.port} (realtime=${settings.realtime})`);
		relay.on(ConnectionEvent.DATA, (data) => this.handleSlpData(data));
		relay.on(ConnectionEvent.HANDSHAKE, (details) =>
			this.log.info('Console relay handshake:', details.consoleNick)
		);
		relay.on(ConnectionEvent.STATUS_CHANGE, (status) => {
			if (status === ConnectionStatus.CONNECTED) {
				everConnected = true;
				this.messageHandler.sendMessage('Notification', 'Console relay connected', NotificationType.Success);
				void this.handleRelayConnected();
			} else if (status === ConnectionStatus.DISCONNECTED) {
				this.storeDolphin.setDolphinConnectionState(ConnectionState.Disconnected);
				retry();
			} else {
				this.storeDolphin.setDolphinConnectionState(ConnectionState.Connecting);
			}
		});
		relay.on(ConnectionEvent.ERROR, (err) => this.log.warn('Console relay error:', err));
		relay.connect(RELAY_HOST, settings.port, settings.realtime).catch((err) => {
			this.log.warn(`Console relay on port ${settings.port} failed:`, err);
			this.storeDolphin.setDolphinConnectionState(ConnectionState.Disconnected);
			retry();
		});
	}

	private handleSlpData(data: Uint8Array) {
		const error = tryProcessSlpData(this.slpStream, data);
		if (!error) return;
		this.log.warn('Dropped unreadable Slippi data:', error);
		if (this.slpErrorNotified) return;
		this.slpErrorNotified = true;
		this.messageHandler.sendMessage(
			'Notification',
			'Slippi data was corrupted — the stream was kept alive',
			NotificationType.Warning,
			4000
		);
	}

	private async handleRelayConnected() {
		this.storeDolphin.setDolphinConnectionState(ConnectionState.Connected);
		await this.storeSession.checkAndResetSessionStats();
	}

	private handleDisconnected() {
		this.storeDolphin.setDolphinConnectionState(ConnectionState.Disconnected);
		if (this.connectionSettings.mode === 'relay') return;
		this.memoryRead.stopMemoryRead();
		void this.overlayInjection.stopInjection();
		setTimeout(() => {
			if (this.connectionSettings.mode === 'dolphin') this.startProcessSearchInterval();
		}, 1000);
	}

	private handleConnecting() {
		this.storeDolphin.setDolphinConnectionState(ConnectionState.Connecting);
	}

	private async handleConnected() {
		await this.handleUserSlippiData();
		this.storeDolphin.setDolphinConnectionState(ConnectionState.Connected);
		await this.storeSession.checkAndResetSessionStats();
		this.memoryRead.initMemoryRead();
		await this.overlayInjection.injectIntoGame();
		this.stopProcessSearchInterval();
	}

	private async handleUserSlippiData() {
		this.log.info("Fetching logged in slippi user")
		const connectCode = (await findPlayKey()).connectCode;
		this.log.info("User connect code:", connectCode)
		this.storeSettings.setCurrentPlayerConnectCode(connectCode);
		let rankedNetplayProfile = (await this.sqliteCurrentPlayer.getCurrentPlayer(connectCode))?.rank?.current;
		if ((dateTimeNow().getTime() - new Date(rankedNetplayProfile?.timestamp ?? 0).getTime()) > (60 * 60 * 1000)) {
			rankedNetplayProfile = await this.api.getPlayerRankStats(connectCode);
		}
		this.log.info(`Logged in user: ${rankedNetplayProfile?.displayName ?? connectCode} rank=${rankedNetplayProfile?.rank ?? 'unranked'} rating=${rankedNetplayProfile?.rating?.toFixed(1) ?? 'n/a'}`);
		await this.storeCurrentPlayer.setCurrentPlayerCurrentRankStats(rankedNetplayProfile);
	}

	private async startProcessSearchInterval() {
		this.stopProcessSearchInterval();
		if (this.connectionSettings.mode !== 'dolphin') return;
		this.storeDolphin.setDolphinConnectionState(ConnectionState.Searching);
		this.log.info('Looking For Dolphin Process');
		this.dolphinProcessInterval = setInterval(async () => {
			const process = await isDolphinRunning();
			if (process) {
				this.log.info(`Dolphin Found: ${process}`);
				this.dolphinConnection.connect('127.0.0.1', Ports.DEFAULT);
				this.stopProcessSearchInterval();
			}
		}, 5000);
	}

	private stopProcessSearchInterval() {
		clearInterval(this.dolphinProcessInterval);
	}
}
