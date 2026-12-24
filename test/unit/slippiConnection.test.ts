import { normalizeSlippiConnection, DEFAULT_SLIPPI_PORT } from '../../frontend/src/lib/utils/slippiConnection';

describe('Slippi connection settings', () => {
	it('defaults to Dolphin on the standard relay port', () => {
		expect(normalizeSlippiConnection(undefined)).toEqual({
			mode: 'dolphin',
			port: DEFAULT_SLIPPI_PORT,
			realtime: false,
		});
		expect(normalizeSlippiConnection({})).toEqual({ mode: 'dolphin', port: 1667, realtime: false });
	});

	it('keeps a relay port and the realtime flag', () => {
		expect(normalizeSlippiConnection({ mode: 'relay', port: 1700, realtime: true })).toEqual({
			mode: 'relay',
			port: 1700,
			realtime: true,
		});
	});

	it('falls back on a bad port or unknown mode', () => {
		expect(normalizeSlippiConnection({ mode: 'relay', port: 0 })).toMatchObject({ port: 1667 });
		expect(normalizeSlippiConnection({ mode: 'relay', port: 70000 })).toMatchObject({ port: 1667 });
		expect(normalizeSlippiConnection({ mode: 'relay', port: 1667.5 })).toMatchObject({ port: 1667 });
		expect(normalizeSlippiConnection({ mode: 'weird' as 'relay' })).toMatchObject({ mode: 'dolphin' });
		expect(normalizeSlippiConnection({ realtime: 'yes' as unknown as boolean })).toMatchObject({ realtime: false });
	});
});
