import { SESSION_TTL_MS } from '@deadair/shared';
import { sessions, users, type Database, type DbExecutor, type User } from '@deadair/db';
import { and, eq, lt, ne } from 'drizzle-orm';
import { generateToken, hashToken } from './tokens.js';

/** Sliding expiry is refreshed at most this often, to avoid a write on every request. */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export interface AuthenticatedSession {
  sessionId: string;
  user: User;
  expiresAt: Date;
  /** True when the expiry was just extended and the cookie should be re-sent. */
  refreshed: boolean;
}

export class SessionService {
  constructor(private readonly db: Database) {}

  async create(
    userId: string,
    meta: { userAgent?: string | undefined; ip?: string | undefined },
    executor: DbExecutor = this.db,
  ): Promise<{ token: string; expiresAt: Date }> {
    const { token, hash } = generateToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await executor.insert(sessions).values({
      id: hash,
      userId,
      expiresAt,
      userAgent: meta.userAgent?.slice(0, 512) ?? null,
      ip: meta.ip ?? null,
    });
    return { token, expiresAt };
  }

  /**
   * Resolves a session token to its user. Expired sessions are deleted. With
   * `touch`, the 30-day expiry slides forward (rolling sessions).
   */
  async validate(token: string, { touch = true } = {}): Promise<AuthenticatedSession | null> {
    const sessionId = hashToken(token);
    const [row] = await this.db
      .select({ session: sessions, user: users })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(sessions.id, sessionId))
      .limit(1);
    if (!row) return null;

    const now = Date.now();
    if (row.session.expiresAt.getTime() <= now) {
      await this.db.delete(sessions).where(eq(sessions.id, sessionId));
      return null;
    }

    if (touch && now - row.session.lastSeenAt.getTime() >= TOUCH_INTERVAL_MS) {
      const expiresAt = new Date(now + SESSION_TTL_MS);
      await this.db
        .update(sessions)
        .set({ lastSeenAt: new Date(now), expiresAt })
        .where(eq(sessions.id, sessionId));
      return { sessionId, user: row.user, expiresAt, refreshed: true };
    }

    return { sessionId, user: row.user, expiresAt: row.session.expiresAt, refreshed: false };
  }

  async delete(sessionId: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.id, sessionId));
  }

  /** Deletes every session of a user, optionally keeping one. */
  async deleteAllForUser(
    userId: string,
    { except, executor = this.db }: { except?: string; executor?: DbExecutor } = {},
  ): Promise<void> {
    await executor
      .delete(sessions)
      .where(
        except
          ? and(eq(sessions.userId, userId), ne(sessions.id, except))
          : eq(sessions.userId, userId),
      );
  }

  async deleteExpired(): Promise<number> {
    const deleted = await this.db
      .delete(sessions)
      .where(lt(sessions.expiresAt, new Date()))
      .returning({ id: sessions.id });
    return deleted.length;
  }
}
