import { createHash, randomBytes } from 'node:crypto';
import { TOKEN_BYTES } from '@deadair/shared';

/** A new random token (32 bytes, base64url) and the SHA-256 hash we store for it. */
export function generateToken(): { token: string; hash: string } {
  const token = randomBytes(TOKEN_BYTES).toString('base64url');
  return { token, hash: hashToken(token) };
}

/** Tokens are stored only as SHA-256 hex digests, so a database leak exposes no usable tokens. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
