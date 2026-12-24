import fs from 'fs';
import path from 'path';
import { Command, SlpStream, SlpStreamEvent } from '@slippi/slippi-js/node';
import { tryProcessSlpData } from '../../electron/utils/slpStreamGuard';

const SAMPLE_DIR = path.join(__dirname, '../sample-games/direct-set-1');
const sampleFile = () => path.join(SAMPLE_DIR, fs.readdirSync(SAMPLE_DIR).sort()[0]);

describe('Slippi stream recovery', () => {
	it('returns the parse error instead of throwing on malformed data', () => {
		const slpStream = new SlpStream();
		const error = tryProcessSlpData(slpStream, Buffer.from([0x35, 0x10, 0x36]));
		expect(error).toBeInstanceOf(Error);
	});

	it('accepts good data and keeps parsing a game after a corrupt chunk', () => {
		const slpStream = new SlpStream();
		const commands: number[] = [];
		slpStream.on(SlpStreamEvent.COMMAND, (event: { command: number }) => commands.push(event.command));

		expect(tryProcessSlpData(slpStream, Buffer.from([0x35, 0x10, 0x36]))).toBeInstanceOf(Error);

		const bytes = fs.readFileSync(sampleFile());
		for (let offset = 0; offset < bytes.length; offset += 16384) {
			expect(tryProcessSlpData(slpStream, bytes.subarray(offset, offset + 16384))).toBeNull();
		}

		expect(commands).toContain(Command.GAME_START);
		expect(commands).toContain(Command.GAME_END);
	});
});
