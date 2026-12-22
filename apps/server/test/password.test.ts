import { describe, expect, it } from 'vitest';
import { hashNeedsRehash, PasswordHasher } from '../src/auth/password.js';
import { DEFAULT_ARGON2 } from '../src/config.js';

/**
 * Hashes made by the reference argon2 C implementation (phc-winner-argon2, the code
 * the old `argon2` npm package wrapped), generated with argon2-cffi 25.1.0. They stand
 * in for hashes already stored in users.password_hash before the switch to
 * @node-rs/argon2.
 */
const LEGACY_PRODUCTION = {
  password: 'correct horse battery staple',
  hash: '$argon2id$v=19$m=65536,t=3,p=4$pjjfd83PiQ1xo3ee6r30FA$1r4UIPV6H786+TJtito4RhOT+ePaHlMA1ueYhUM/NQE',
};
const LEGACY_CHEAP = {
  password: 'kosgames-demo',
  hash: '$argon2id$v=19$m=4096,t=2,p=1$1lMTFbRC1uxH7MB9PGcziw$3mwwTu5iXTqC3zmdC24nrQrwEhbSZLgZ/GPyYJq5+RY',
};

const CHEAP = { memoryCost: 4096, timeCost: 2, parallelism: 1 };

describe('PasswordHasher', () => {
  it('verifies hashes created by the previous argon2 implementation', async () => {
    const hasher = new PasswordHasher(DEFAULT_ARGON2);
    await expect(hasher.verify(LEGACY_PRODUCTION.hash, LEGACY_PRODUCTION.password)).resolves.toBe(
      true,
    );
    await expect(hasher.verify(LEGACY_PRODUCTION.hash, 'wrong password')).resolves.toBe(false);
    await expect(hasher.verify(LEGACY_CHEAP.hash, LEGACY_CHEAP.password)).resolves.toBe(true);
  });

  it('does not ask to rehash a legacy hash made with the current parameters', () => {
    expect(new PasswordHasher(DEFAULT_ARGON2).needsRehash(LEGACY_PRODUCTION.hash)).toBe(false);
  });

  it('writes argon2id v1.3 hashes with exactly the configured parameters', async () => {
    const hash = await new PasswordHasher(DEFAULT_ARGON2).hash('s3cret-pass');
    expect(hash).toMatch(
      /^\$argon2id\$v=19\$m=65536,t=3,p=4\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
    );
  });

  it('round-trips, salts each hash, and rejects wrong passwords and garbage', async () => {
    const hasher = new PasswordHasher(CHEAP);
    const a = await hasher.hash('s3cret-pass');
    const b = await hasher.hash('s3cret-pass');
    expect(a).not.toBe(b);
    await expect(hasher.verify(a, 's3cret-pass')).resolves.toBe(true);
    await expect(hasher.verify(a, 's3cret-pasS')).resolves.toBe(false);
    await expect(hasher.verify('not-a-hash', 's3cret-pass')).resolves.toBe(false);
    await expect(hasher.verifyAgainstDummy('anything')).resolves.toBe(false);
  });

  it('asks to rehash weaker or non-argon2id hashes', () => {
    const hasher = new PasswordHasher(DEFAULT_ARGON2);
    expect(hasher.needsRehash(LEGACY_CHEAP.hash)).toBe(true);
    expect(hasher.needsRehash(LEGACY_CHEAP.hash.replace('argon2id', 'argon2i'))).toBe(true);
    expect(hasher.needsRehash('not-a-hash')).toBe(false);
    expect(hashNeedsRehash(LEGACY_PRODUCTION.hash, { ...DEFAULT_ARGON2, timeCost: 4 })).toBe(true);
    expect(() => hashNeedsRehash('bcrypt', DEFAULT_ARGON2)).toThrow();
  });
});
