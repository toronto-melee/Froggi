import type { SlippiConnectionSettings } from '../models/types/froggiConfigTypes';

export const DEFAULT_SLIPPI_PORT = 1667;
export const RELAY_HOST = '127.0.0.1';

const isValidPort = (port: unknown): port is number =>
	Number.isInteger(port) && (port as number) > 0 && (port as number) <= 65535;

export const normalizeSlippiConnection = (
	settings: Partial<SlippiConnectionSettings> | undefined,
): SlippiConnectionSettings => ({
	mode: settings?.mode === 'relay' ? 'relay' : 'dolphin',
	port: isValidPort(settings?.port) ? settings.port : DEFAULT_SLIPPI_PORT,
	realtime: settings?.realtime === true,
});
