import { randomInt } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs, parseEnv } from 'node:util';
import { INVITE_CODE_MIN_LENGTH, normalizeInviteCode } from '@deadair/shared';
import type { LiveKitConfig } from '../config.js';

/** Its own ports, so it runs beside the development servers. All of them only on this computer. */
export const PORTS = { gateway: 4273, server: 4101, database: 5632 } as const;

/** The finished build this file belongs to: …/apps/server/dist/playtest/settings.js */
export const BUILD = resolve(import.meta.dirname, '../../../..');

/** Day and commit of this build, written by scripts/playtest.mjs. */
export function buildVersion(): string {
  const file = join(BUILD, 'build.json');
  if (!existsSync(file)) return 'development';
  const { day, commit } = JSON.parse(readFileSync(file, 'utf8')) as { day: string; commit: string };
  return `${day}, commit ${commit}`;
}

/** Something the person at the keyboard can put right. They see the message and nothing else. */
export class PlaytestError extends Error {}

export interface PlaytestOptions {
  /** The folder with everything that stays: the accounts, the logs. */
  home: string;
  /** The file with the keys and the invite code. */
  settings: string;
  /** The program that opens the public address. */
  cloudflared: string;
  /** Without it the playtest runs, but nobody hears anybody. */
  voice: boolean;
}

export function readOptions(args: string[]): PlaytestOptions {
  const { values } = parseArgs({
    args,
    options: {
      home: { type: 'string' },
      settings: { type: 'string' },
      cloudflared: { type: 'string' },
      'no-voice': { type: 'boolean', default: false },
    },
  });
  const path = (name: 'home' | 'settings' | 'cloudflared') => {
    const value = values[name];
    if (!value) throw new PlaytestError(`--${name} is missing. Use: pnpm playtest:start`);
    return resolve(value);
  };
  return {
    home: path('home'),
    settings: path('settings'),
    cloudflared: path('cloudflared'),
    voice: !values['no-voice'],
  };
}

export interface PlaytestSettings {
  /** As the owner wrote it. */
  inviteCode: string;
  livekit: LiveKitConfig | null;
}

/** Without letters and digits that look alike. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function newInviteCode(): string {
  const letter = () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]!;
  const half = () => Array.from({ length: 4 }, letter).join('');
  return `${half()}-${half()}`;
}

const template = (inviteCode: string) => `\
# DEAD AIR online playtest. Private: never share this file. Git ignores it.

# LiveKit Cloud: https://cloud.livekit.io, your project, Settings, API keys.
# The URL starts with wss://
LIVEKIT_URL=
LIVEKIT_API_KEY=
LIVEKIT_API_SECRET=

# Friends need this code to sign up. You can change it: at least 8 letters or digits.
INVITE_CODE=${inviteCode}
`;

const LIVEKIT_KEYS = ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'] as const;

/** Reads the settings file. The first time it creates it, with an invite code. */
export async function readSettings(file: string, voice: boolean): Promise<PlaytestSettings> {
  if (!existsSync(file)) await writeFile(file, template(newInviteCode()), { mode: 0o600 });
  const values = parseEnv(await readFile(file, 'utf8'));
  const value = (name: string) => values[name]?.trim() ?? '';

  const inviteCode = value('INVITE_CODE');
  if (normalizeInviteCode(inviteCode).length < INVITE_CODE_MIN_LENGTH) {
    throw new PlaytestError(
      `INVITE_CODE needs at least ${INVITE_CODE_MIN_LENGTH} letters or digits. It is in\n${file}`,
    );
  }
  if (!voice) return { inviteCode, livekit: null };

  const missing = LIVEKIT_KEYS.filter((name) => !value(name));
  if (missing.length > 0) {
    throw new PlaytestError(
      `The voice keys are missing: ${missing.join(', ')}.\n` +
        `Copy them from your LiveKit Cloud project into\n${file}`,
    );
  }
  // The website of LiveKit shows the same address with https:// as well.
  const url = URL.parse(value('LIVEKIT_URL').replace(/^http(s?):\/\//, 'ws$1://'));
  if (!url || !/^wss?:$/.test(url.protocol)) {
    throw new PlaytestError(
      `LIVEKIT_URL has to look like wss://your-project.livekit.cloud. It is in\n${file}`,
    );
  }
  return {
    inviteCode,
    livekit: {
      url: url.origin,
      apiKey: value('LIVEKIT_API_KEY'),
      apiSecret: value('LIVEKIT_API_SECRET'),
    },
  };
}
