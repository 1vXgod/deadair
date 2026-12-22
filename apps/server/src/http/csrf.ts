/**
 * CSRF protection: strict Origin check.
 *
 * Every state-changing request (anything but GET/HEAD/OPTIONS) must carry an
 * `Origin` header — or, failing that, a `Referer` — whose origin is in
 * ALLOWED_ORIGINS. Browsers always attach Origin to cross-site POST/PATCH/DELETE
 * requests and cannot forge it, so a forged form or fetch from another site is
 * rejected before any handler runs. This applies to unauthenticated endpoints too
 * (blocking login CSRF). Defense in depth: session cookies are SameSite=Lax, and the
 * API only accepts application/json bodies, which cross-site HTML forms cannot send.
 */
import type { FastifyInstance } from 'fastify';
import { AppError } from '../errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function requestOrigin(headers: {
  origin?: string | null | undefined;
  referer?: string | null | undefined;
}): string | undefined {
  if (headers.origin && headers.origin !== 'null') return headers.origin.replace(/\/+$/, '');
  if (headers.referer) {
    try {
      return new URL(headers.referer).origin;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function isOriginAllowed(origin: string | undefined, allowed: readonly string[]): boolean {
  return origin !== undefined && allowed.includes(origin);
}

export function registerCsrfProtection(app: FastifyInstance, allowedOrigins: readonly string[]) {
  app.addHook('onRequest', (request, _reply, done) => {
    if (SAFE_METHODS.has(request.method)) return done();
    const origin = requestOrigin({
      origin: request.headers.origin,
      referer: request.headers.referer,
    });
    if (!isOriginAllowed(origin, allowedOrigins)) {
      return done(new AppError(403, 'CSRF_REJECTED', 'Request origin is not allowed.'));
    }
    done();
  });
}
