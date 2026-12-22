import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { PlaytestError } from './settings.js';

/** cloudflared also names the address of its own service, which starts with "api". */
const ADDRESS = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/;
const CONNECTED = /Registered tunnel connection/;
const PATIENCE_MS = 60_000;

/** The public address in what cloudflared has printed so far, once the tunnel carries traffic. */
export function findAddress(output: string): string | null {
  return CONNECTED.test(output) ? (output.match(ADDRESS)?.[0] ?? null) : null;
}

/** Why there is no address, in words that help. */
export function tunnelProblem(output: string): string {
  if (/429|too many requests|error code: 1015/i.test(output)) {
    return 'Cloudflare gives no new address right now: too many were asked for. Try again in a few minutes.';
  }
  const lines = output.split('\n').filter((line) => /\bERR\b|failed|error/i.test(line));
  const reason = lines.at(-1)?.trim();
  return `Cloudflare gave no public address. Is this computer online?${reason ? `\n${reason}` : ''}`;
}

export interface TunnelOptions {
  /** The program. */
  cloudflared: string;
  /** What the public address leads to: this port of this computer, and nothing else. */
  port: number;
  onLog: (text: string) => void;
  /** It ended although nobody stopped it. The address is gone for good. */
  onLost: () => void;
  /** Ends the waiting for an address. */
  signal: AbortSignal;
}

export interface Tunnel {
  url: string;
  stop: () => Promise<void>;
}

/** A Cloudflare quick tunnel: a public https address, new every time, without an account. */
export async function openTunnel(options: TunnelOptions): Promise<Tunnel> {
  const { cloudflared, port, onLog, onLost, signal } = options;
  const child = spawn(
    cloudflared,
    ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const gone = once(child, 'exit').catch((error: unknown) => onLog(String(error)));
  const stop = async () => {
    child.off('exit', onLost);
    child.kill();
    await gone;
  };

  let output = '';
  const url = await new Promise<string | null>((done) => {
    const listen = (chunk: Buffer) => {
      const text = chunk.toString();
      onLog(text);
      output += text;
      const address = findAddress(output);
      if (address) done(address);
    };
    child.stdout.on('data', listen);
    child.stderr.on('data', listen);
    void gone.then(() => done(null));
    signal.addEventListener('abort', () => done(null));
    setTimeout(() => done(null), PATIENCE_MS).unref();
  });
  if (!url) {
    await stop();
    throw new PlaytestError(tunnelProblem(output));
  }
  child.on('exit', onLost);
  return { url, stop };
}
