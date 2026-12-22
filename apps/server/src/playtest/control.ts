import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { createConnection, createServer, type Socket } from 'node:net';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

/**
 * How the commands talk to the playtest in the background: over a named pipe, which only
 * programs on this computer can open.
 */

export type PlaytestState =
  | { phase: 'starting'; step: string }
  | {
      phase: 'ready';
      url: string;
      inviteCode: string;
      voice: boolean;
      /** Day and commit of the build. */
      version: string;
      /** This computer has opened the public address itself. */
      reached: boolean;
    }
  | { phase: 'stopping' }
  | { phase: 'failed'; message: string };

export function controlPath(home: string): string {
  if (process.platform !== 'win32') return join(home, 'control.sock');
  const id = createHash('sha256').update(resolve(home).toLowerCase()).digest('hex');
  return `\\\\.\\pipe\\deadair-playtest-${id.slice(0, 16)}`;
}

export interface ControlServer {
  /** Somebody is listening. */
  heard: Promise<void>;
  /** Tells everyone who is connected, and those who connect later. */
  publish: (state: PlaytestState) => void;
  close: () => Promise<void>;
}

/** Fails when a playtest with the same home is already there. */
export async function serveControl(
  path: string,
  first: PlaytestState,
  onStop: () => void,
): Promise<ControlServer> {
  let state = first;
  const sockets = new Set<Socket>();
  let hear = () => {};
  const heard = new Promise<void>((done) => {
    hear = done;
  });
  const tell = (socket: Socket) => socket.write(`${JSON.stringify(state)}\n`);
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    createInterface({ input: socket }).on('line', (line) => {
      if (line === 'stop') onStop();
    });
    tell(socket);
    hear();
  });
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(path, done);
  });
  return {
    heard,
    publish: (next) => {
      state = next;
      for (const socket of sockets) tell(socket);
    },
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        for (const socket of sockets) socket.end();
      }),
  };
}

export interface ControlClient {
  /** The state now, and every change until the playtest is gone. */
  states: () => AsyncGenerator<PlaytestState>;
  stop: () => void;
}

/** null when no playtest is running. */
export async function connectControl(path: string): Promise<ControlClient | null> {
  const socket = createConnection(path);
  const connected = await new Promise<boolean>((done) => {
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
  if (!connected) {
    // Elsewhere than on Windows the pipe is a file, which a playtest that crashed leaves behind.
    if (process.platform !== 'win32') rmSync(path, { force: true });
    return null;
  }
  socket.on('error', () => socket.destroy());
  return {
    async *states() {
      for await (const line of createInterface({ input: socket })) {
        yield JSON.parse(line) as PlaytestState;
      }
    },
    stop: () => void socket.write('stop\n'),
  };
}
