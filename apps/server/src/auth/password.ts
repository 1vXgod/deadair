import { hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';
import type { AppConfig } from '../config.js';

type Argon2Options = AppConfig['argon2'];

/** Matches the PHC string both argon2 libraries write: $argon2id$v=19$m=…,t=…,p=…$salt$hash */
const PHC = /^\$(argon2(?:id|i|d))\$v=(\d+)\$m=(\d+),t=(\d+),p=(\d+)\$[^$]+\$[^$]+$/;
const ARGON2_VERSION = 19;

/**
 * True when `hash` is not argon2id v1.3 or uses lower cost parameters than `options`.
 * Throws if `hash` is not a PHC argon2 string.
 */
export function hashNeedsRehash(hash: string, options: Argon2Options): boolean {
  const match = PHC.exec(hash);
  if (!match) throw new Error('Not an argon2 PHC hash');
  const [, type, version, m, t, p] = match;
  return (
    type !== 'argon2id' ||
    Number(version) !== ARGON2_VERSION ||
    Number(m) < options.memoryCost ||
    Number(t) < options.timeCost ||
    Number(p) < options.parallelism
  );
}

export class PasswordHasher {
  private dummyHash: Promise<string> | undefined;

  constructor(private readonly options: Argon2Options) {}

  /** argon2id (the library default), v1.3, 32-byte output, 16-byte random salt. */
  hash(password: string): Promise<string> {
    return argon2Hash(password, { ...this.options, outputLen: 32 });
  }

  async verify(hash: string, password: string): Promise<boolean> {
    try {
      return await argon2Verify(hash, password);
    } catch {
      return false;
    }
  }

  /** True when a stored hash was made with weaker parameters than the current ones. */
  needsRehash(hash: string): boolean {
    try {
      return hashNeedsRehash(hash, this.options);
    } catch {
      return false;
    }
  }

  /**
   * Burns the same time as a real verification. Used when the account does not exist,
   * so response timing does not reveal which emails/usernames are registered.
   */
  async verifyAgainstDummy(password: string): Promise<false> {
    this.dummyHash ??= this.hash('deadair-timing-equalizer');
    await this.verify(await this.dummyHash, password);
    return false;
  }
}
