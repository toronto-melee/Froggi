import type { SlpStream } from '@slippi/slippi-js/node';

export const tryProcessSlpData = (slpStream: SlpStream, data: Uint8Array): Error | null => {
	try {
		slpStream.process(data);
		return null;
	} catch (err) {
		return err instanceof Error ? err : new Error(String(err));
	}
};
