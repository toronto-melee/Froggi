import fs from 'fs';
import net from 'net';
import path from 'path';
import {
	Command,
	ConnectionEvent,
	ConnectionStatus,
	ConsoleConnection,
	SlpStream,
	SlpStreamEvent,
} from '@slippi/slippi-js/node';

const SAMPLE_DIR = path.join(__dirname, '../sample-games/direct-set-1');
const sampleFile = () => path.join(SAMPLE_DIR, fs.readdirSync(SAMPLE_DIR).sort()[0]);

const streamBytes = (server: net.Server, bytes: Buffer, sockets: Set<net.Socket>) => {
	server.on('connection', (socket) => {
		sockets.add(socket);
		socket.on('close', () => sockets.delete(socket));
		socket.on('error', () => {});
		let offset = 0;
		const pump = () => {
			if (offset >= bytes.length || socket.destroyed) return;
			socket.write(bytes.subarray(offset, offset + 16384));
			offset += 16384;
			setImmediate(pump);
		};
		pump();
	});
};

describe('console relay stream', () => {
	it('parses a game streamed as raw Slippi bytes over a local TCP port', async () => {
		const bytes = fs.readFileSync(sampleFile());
		const sockets = new Set<net.Socket>();
		const server = net.createServer();
		streamBytes(server, bytes, sockets);
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const { port } = server.address() as net.AddressInfo;

		const slpStream = new SlpStream();
		const commands: number[] = [];
		const gameEnded = new Promise<void>((resolve) => {
			slpStream.on(SlpStreamEvent.COMMAND, (event: { command: number }) => {
				commands.push(event.command);
				if (event.command === Command.GAME_END) resolve();
			});
		});

		const connection = new ConsoleConnection();
		const statuses: ConnectionStatus[] = [];
		connection.on(ConnectionEvent.STATUS_CHANGE, (status) => statuses.push(status));
		connection.on(ConnectionEvent.DATA, (data) => slpStream.process(data));
		connection.on(ConnectionEvent.ERROR, () => {});
		await connection.connect('127.0.0.1', port);
		await gameEnded;
		connection.disconnect();
		for (const socket of sockets) socket.destroy();
		await new Promise<void>((resolve) => server.close(() => resolve()));

		expect(commands).toContain(Command.GAME_START);
		expect(commands.indexOf(Command.GAME_START)).toBeLessThan(commands.indexOf(Command.GAME_END));
		expect(statuses).toContain(ConnectionStatus.CONNECTED);
	}, 20000);
});
