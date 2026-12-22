import {
  createServer,
  request as sendRequest,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type Server,
  type ServerResponse,
} from 'node:http';
import { readdir, readFile } from 'node:fs/promises';
import type { Socket } from 'node:net';
import { extname, join, sep } from 'node:path';
import type { Duplex } from 'node:stream';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

/**
 * The only door to the outside during an online playtest. It answers with the files of the
 * finished client, which it holds in memory, and passes /api on to the game server. Nothing in
 * a request is ever used as a path on the disk, so there is no way to anything else.
 */

const TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};
const SMALL_ALREADY = new Set(['.jpg', '.png', '.woff', '.woff2']);
/** The game's own source code, for debugging. Nobody outside needs it. */
const PRIVATE = '.map';

interface SiteFile {
  headers: OutgoingHttpHeaders;
  body: Buffer;
  br?: Buffer;
  gzip?: Buffer;
}
export type Site = ReadonlyMap<string, SiteFile>;

const toBrotli = promisify(brotliCompress);
const toGzip = promisify(gzip);

/** Reads and compresses the finished client. */
export async function readSite(dir: string): Promise<Site> {
  const site = new Map<string, SiteFile>();
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  await Promise.all(
    entries.map(async (entry) => {
      const type = extname(entry.name);
      if (!entry.isFile() || type === PRIVATE) return;
      const file = join(entry.parentPath, entry.name);
      const path = file.slice(join(dir, sep).length - 1).replaceAll(sep, '/');
      const contentType = TYPES[type];
      // Better no playtest than one with a hole in it.
      if (!contentType) throw new Error(`${path}: the gateway doesn't know this type of file`);
      const body = await readFile(file);
      const cache = path.startsWith('/assets/')
        ? 'public, max-age=31536000, immutable' // their names change with their contents
        : type === '.html'
          ? 'no-cache'
          : 'public, max-age=3600';
      const compress = !SMALL_ALREADY.has(type);
      const quality = { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } };
      const [br, zipped] = compress
        ? await Promise.all([toBrotli(body, quality), toGzip(body)])
        : [undefined, undefined];
      site.set(path, {
        headers: { 'content-type': contentType, 'cache-control': cache },
        body,
        ...(br && { br }),
        ...(zipped && { gzip: zipped }),
      });
    }),
  );
  if (!site.has('/index.html')) throw new Error(`There is no finished client in ${dir}`);
  return site;
}

const SAFETY: OutgoingHttpHeaders = {
  'content-security-policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  'permissions-policy': 'microphone=(self), camera=(), geolocation=()',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-content-type-options': 'nosniff',
  // A link for friends, not for search engines.
  'x-robots-tag': 'noindex, nofollow',
};

/** Only between two neighbours, never passed on (RFC 9110). */
const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-connection', 'te', 'trailer'];

/** The path of a request, with every ".." already resolved, or null for nonsense. */
function target(request: IncomingMessage): URL | null {
  return URL.parse(request.url ?? '', 'http://gateway');
}

/** Where /api/… leads on the game server, or null when it isn't for the game server. */
function apiPath({ pathname, search }: URL): string | null {
  return pathname.startsWith('/api/') ? pathname.slice('/api'.length) + search : null;
}

/** A page of the game: the client itself knows what to show. The rest does not exist. */
function isPage(pathname: string): boolean {
  return !/\.|^\/@|^\/(?:api|dev|src)(?:\/|$)/i.test(pathname);
}

/**
 * The game server limits attempts per address, so it has to learn the visitor's. Cloudflare
 * writes it into its own header; what the visitor claims in the others is thrown away.
 */
function forward(request: IncomingMessage): OutgoingHttpHeaders {
  const visitor = request.headers['cf-connecting-ip'];
  const headers: OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(request.headers)) {
    if (/^(?:cf-|x-forwarded-|x-real-ip$|forwarded$)/.test(name)) continue;
    if (!HOP_BY_HOP.includes(name)) headers[name] = value;
  }
  return {
    ...headers,
    'x-forwarded-for': typeof visitor === 'string' ? visitor : request.socket.remoteAddress,
    'x-forwarded-proto': 'https',
  };
}

export interface GatewayOptions {
  site: Site;
  /** Of the game server, on this computer. */
  serverPort: number;
  onError?: (error: Error) => void;
}

export interface Gateway {
  server: Server;
  stop: () => Promise<void>;
}

export function createGateway({ site, serverPort, onError }: GatewayOptions): Gateway {
  const open = new Set<Duplex>();
  // A new connection each time: on the same computer that costs nothing, and none can be stale.
  const upstream = { host: '127.0.0.1', port: serverPort, agent: false } as const;

  function say(response: ServerResponse, status: number, text: string, more = {}) {
    response.writeHead(status, { ...SAFETY, 'content-type': 'text/plain; charset=utf-8', ...more });
    response.end(text);
  }

  function sendFile(request: IncomingMessage, response: ServerResponse, file: SiteFile) {
    const accepted = String(request.headers['accept-encoding'] ?? '');
    const [encoding, body] =
      file.br && /\bbr\b/.test(accepted)
        ? (['br', file.br] as const)
        : file.gzip && /\bgzip\b/.test(accepted)
          ? (['gzip', file.gzip] as const)
          : ([null, file.body] as const);
    response.writeHead(200, {
      ...SAFETY,
      ...file.headers,
      'content-length': body.length,
      vary: 'accept-encoding',
      ...(encoding && { 'content-encoding': encoding }),
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  }

  function askServer(request: IncomingMessage, response: ServerResponse, path: string) {
    const question = sendRequest(
      { ...upstream, path, method: request.method, headers: forward(request) },
      (answer) => {
        const headers: OutgoingHttpHeaders = { 'cache-control': 'no-store', ...answer.headers };
        for (const name of [...HOP_BY_HOP, 'transfer-encoding']) delete headers[name];
        response.writeHead(answer.statusCode ?? 502, { ...headers, ...SAFETY });
        answer.pipe(response);
      },
    );
    question.on('error', (error) => {
      if (response.destroyed) return; // the visitor has left
      onError?.(error);
      if (response.headersSent) return void response.destroy();
      const body = { error: { code: 'INTERNAL_ERROR', message: 'The game server is restarting.' } };
      say(response, 502, JSON.stringify(body), { 'content-type': 'application/json' });
    });
    response.on('close', () => question.destroy());
    request.pipe(question);
  }

  const server = createServer((request, response) => {
    const url = target(request);
    if (!url) return say(response, 400, 'Bad request');
    // Cloudflare answers at http:// as well, but there neither the login nor the microphone works.
    if (request.headers['x-forwarded-proto'] === 'http') {
      const location = `https://${request.headers.host}${url.pathname}${url.search}`;
      return say(response, 308, 'Moved to https', { location });
    }
    const path = apiPath(url);
    if (path) return askServer(request, response, path);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return say(response, 405, 'Method not allowed', { allow: 'GET, HEAD' });
    }
    const file =
      site.get(url.pathname) ?? (isPage(url.pathname) ? site.get('/index.html') : undefined);
    if (file) sendFile(request, response, file);
    else say(response, 404, 'Not found');
  });

  // The game itself: a WebSocket from the browser to its room.
  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = target(request);
    const path = url && apiPath(url);
    const refuse = (status: string) => {
      socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    open.add(socket);
    socket.on('close', () => open.delete(socket));
    socket.on('error', () => socket.destroy());
    if (!path) return refuse('404 Not Found');

    const { upgrade } = request.headers;
    const question = sendRequest({
      ...{ ...upstream, path, method: 'GET' },
      headers: { ...forward(request), connection: 'Upgrade', upgrade },
    });
    question.on('upgrade', (answer: IncomingMessage, peer: Socket, first: Buffer) => {
      const lines: string[] = [];
      for (let i = 0; i < answer.rawHeaders.length; i += 2) {
        lines.push(`${answer.rawHeaders[i]!}: ${answer.rawHeaders[i + 1]!}\r\n`);
      }
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.join('')}\r\n`);
      if (first.length > 0) socket.write(first);
      if (head.length > 0) peer.write(head);
      // Every step of a player at once, not collected into bigger packets.
      (socket as Socket).setNoDelay(true);
      peer.setNoDelay(true);
      peer.on('error', () => peer.destroy());
      peer.on('close', () => socket.destroy());
      socket.on('close', () => peer.destroy());
      socket.pipe(peer);
      peer.pipe(socket);
    });
    // The server says no, for example to another website.
    question.on('response', (answer) => {
      answer.resume();
      refuse(`${answer.statusCode ?? 502} ${answer.statusMessage ?? ''}`);
    });
    question.on('error', (error) => {
      if (socket.destroyed) return;
      onError?.(error);
      refuse('502 Bad Gateway');
    });
    socket.on('close', () => question.destroy());
    question.end();
  });

  // cloudflared keeps its connections for 90 seconds. It must be the one that closes them, or a
  // request now and then would meet a closed door.
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 125_000;

  return {
    server,
    stop: async () => {
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      server.closeAllConnections();
      for (const socket of open) socket.destroy();
      await closed;
    },
  };
}
