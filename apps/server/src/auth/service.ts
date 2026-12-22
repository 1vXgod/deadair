import {
  EMAIL_VERIFICATION_TTL_MS,
  PASSWORD_RESET_TTL_MS,
  normalizeEmail,
  normalizeInviteCode,
  type AuthUser,
  type FieldErrors,
  type RegisterData,
} from '@deadair/shared';
import {
  emailVerificationTokens,
  getPgError,
  passwordResetTokens,
  PG_UNIQUE_VIOLATION,
  profiles,
  userSettings,
  users,
  type Database,
  type DbExecutor,
  type User,
} from '@deadair/db';
import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { BackgroundTasks } from '../background.js';
import type { AppConfig } from '../config.js';
import { AppError } from '../errors.js';
import type { Mailer } from '../mail/index.js';
import { passwordResetEmail, verificationEmail } from '../mail/templates.js';
import type { PasswordHasher } from './password.js';
import type { SessionService } from './sessions.js';
import { generateToken, hashToken, sameSecret } from './tokens.js';

export interface ClientMeta {
  userAgent?: string | undefined;
  ip?: string | undefined;
}

export interface SessionResult {
  user: AuthUser;
  session: { token: string; expiresAt: Date };
}

export function toAuthUser(user: User): AuthUser {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    emailVerified: user.emailVerifiedAt !== null,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
  };
}

const CONSTRAINT_FIELDS: Record<string, FieldErrors> = {
  users_email_unique: { email: 'email.taken' },
  users_username_lower_unique: { username: 'username.taken' },
};

const duplicateAccount = (fields: FieldErrors) =>
  new AppError(409, 'DUPLICATE_ACCOUNT', 'An account with these details already exists.', {
    fields,
  });

type TokenTable = typeof emailVerificationTokens | typeof passwordResetTokens;

export class AuthService {
  constructor(
    private readonly deps: {
      db: Database;
      config: AppConfig;
      mailer: Mailer;
      hasher: PasswordHasher;
      sessions: SessionService;
      background: BackgroundTasks;
    },
  ) {}

  // -------------------------------------------------------------------------
  // Registration and login
  // -------------------------------------------------------------------------

  /**
   * With an invite code, on a server that asks for one. The email column is filled with an
   * address that can't exist (".invalid"), and the account may play at once.
   */
  async registerInvited(
    data: { inviteCode: string; username: string; password: string },
    meta: ClientMeta,
  ): Promise<SessionResult> {
    const { inviteCode } = this.deps.config;
    // First the code: without it nobody learns which names are taken.
    if (!inviteCode || !sameSecret(normalizeInviteCode(data.inviteCode), inviteCode)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'This invite code is not right.', {
        fields: { inviteCode: 'invite.wrong' },
      });
    }
    const { username, password } = data;
    const email = `${username.toLowerCase()}@invited.invalid`;
    return this.createAccount({ email, username, password }, meta, new Date());
  }

  register(data: RegisterData, meta: ClientMeta): Promise<SessionResult> {
    return this.createAccount(data, meta, null);
  }

  /** `emailVerifiedAt` null: the address gets a link to confirm it. */
  private async createAccount(
    data: RegisterData,
    meta: ClientMeta,
    emailVerifiedAt: Date | null,
  ): Promise<SessionResult> {
    const { db, hasher, sessions } = this.deps;

    // Fast path that reports both fields at once. The unique indexes below are the
    // real guarantee: concurrent registrations can both pass this check.
    const existing = await db
      .select({ email: users.email, username: users.username })
      .from(users)
      .where(
        or(
          eq(users.email, data.email),
          eq(sql`lower(${users.username})`, data.username.toLowerCase()),
        ),
      );
    if (existing.length > 0) {
      const fields: FieldErrors = {};
      for (const row of existing) {
        if (row.email === data.email) fields.email = 'email.taken';
        if (row.username.toLowerCase() === data.username.toLowerCase()) {
          fields.username = 'username.taken';
        }
      }
      throw duplicateAccount(fields);
    }

    const passwordHash = await hasher.hash(data.password);

    let created: {
      user: User;
      verificationToken: string | null;
      session: SessionResult['session'];
    };
    try {
      created = await db.transaction(async (tx) => {
        const [user] = await tx
          .insert(users)
          .values({ email: data.email, username: data.username, passwordHash, emailVerifiedAt })
          .returning();
        if (!user) throw new Error('Insert returned no user');
        await tx.insert(profiles).values({ userId: user.id, displayName: data.username });
        await tx.insert(userSettings).values({ userId: user.id });
        const verificationToken = emailVerifiedAt
          ? null
          : await this.issueToken(tx, emailVerificationTokens, user.id, EMAIL_VERIFICATION_TTL_MS);
        const session = await sessions.create(user.id, meta, tx);
        return { user, verificationToken, session };
      });
    } catch (error) {
      const pgError = getPgError(error);
      if (pgError?.code === PG_UNIQUE_VIOLATION) {
        throw duplicateAccount(
          CONSTRAINT_FIELDS[pgError.constraint ?? ''] ?? { email: 'email.taken' },
        );
      }
      throw error;
    }

    if (created.verificationToken) {
      this.sendVerificationEmail(created.user, created.verificationToken);
    }
    return { user: toAuthUser(created.user), session: created.session };
  }

  async login(identifier: string, password: string, meta: ClientMeta): Promise<SessionResult> {
    const { db, hasher, sessions } = this.deps;
    const byEmail = identifier.includes('@');
    const [user] = await db
      .select()
      .from(users)
      .where(
        byEmail
          ? eq(users.email, normalizeEmail(identifier))
          : eq(sql`lower(${users.username})`, identifier.toLowerCase()),
      )
      .limit(1);

    const valid = user
      ? await hasher.verify(user.passwordHash, password)
      : await hasher.verifyAgainstDummy(password);
    if (!user || !valid) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Wrong email/username or password.');
    }

    if (hasher.needsRehash(user.passwordHash)) {
      const passwordHash = await hasher.hash(password);
      await db.update(users).set({ passwordHash }).where(eq(users.id, user.id));
    }

    const session = await sessions.create(user.id, meta);
    return { user: toAuthUser(user), session };
  }

  // -------------------------------------------------------------------------
  // Email verification
  // -------------------------------------------------------------------------

  async verifyEmail(token: string): Promise<void> {
    const { db } = this.deps;
    await db.transaction(async (tx) => {
      const row = await this.consumeToken(tx, emailVerificationTokens, token);
      await tx
        .update(users)
        .set({ emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())` })
        .where(eq(users.id, row.userId));
    });
  }

  async resendVerification(user: User): Promise<void> {
    if (user.emailVerifiedAt) {
      throw new AppError(409, 'ALREADY_VERIFIED', 'Your email address is already verified.');
    }
    const token = await this.issueToken(
      this.deps.db,
      emailVerificationTokens,
      user.id,
      EMAIL_VERIFICATION_TTL_MS,
    );
    this.sendVerificationEmail(user, token);
  }

  // -------------------------------------------------------------------------
  // Password reset
  // -------------------------------------------------------------------------

  /**
   * Always succeeds from the caller's point of view. The lookup and the email run in
   * the background so neither the response nor its timing reveals whether the
   * address has an account.
   */
  requestPasswordReset(email: string): void {
    const { db, background, mailer, config } = this.deps;
    background.run('password-reset-email', async () => {
      const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (!user) return;
      const token = await this.issueToken(db, passwordResetTokens, user.id, PASSWORD_RESET_TTL_MS);
      await mailer.send(
        passwordResetEmail({
          to: user.email,
          username: user.username,
          link: `${config.appUrl}/reset-password?token=${encodeURIComponent(token)}`,
        }),
      );
    });
  }

  /**
   * Sets a new password from an emailed token, signs out every other session of the
   * user (the current one survives if it belongs to the same user) and marks the
   * email verified, since receiving the reset email proves ownership.
   */
  async resetPassword(token: string, password: string, currentSessionId?: string): Promise<void> {
    const { db, hasher, sessions } = this.deps;
    // Cheap pre-check so invalid links fail fast without paying for argon2.
    await this.inspectToken(db, passwordResetTokens, token);
    const passwordHash = await hasher.hash(password);

    await db.transaction(async (tx) => {
      const row = await this.consumeToken(tx, passwordResetTokens, token);
      await tx
        .update(users)
        .set({ passwordHash, emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())` })
        .where(eq(users.id, row.userId));
      // Any other outstanding reset links for this user stop working.
      await tx
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(and(eq(passwordResetTokens.userId, row.userId), isNull(passwordResetTokens.usedAt)));
      await sessions.deleteAllForUser(row.userId, {
        executor: tx,
        ...(currentSessionId ? { except: currentSessionId } : {}),
      });
    });
  }

  // -------------------------------------------------------------------------
  // Token helpers
  // -------------------------------------------------------------------------

  /** Creates a single-use token, replacing any unused ones of the same kind. */
  private async issueToken(
    executor: DbExecutor,
    table: TokenTable,
    userId: string,
    ttlMs: number,
  ): Promise<string> {
    const { token, hash } = generateToken();
    await executor.delete(table).where(and(eq(table.userId, userId), isNull(table.usedAt)));
    await executor
      .insert(table)
      .values({ tokenHash: hash, userId, expiresAt: new Date(Date.now() + ttlMs) });
    return token;
  }

  private async inspectToken(executor: DbExecutor, table: TokenTable, token: string, lock = false) {
    const query = executor
      .select()
      .from(table)
      .where(eq(table.tokenHash, hashToken(token)));
    const [row] = lock ? await query.for('update') : await query;
    if (!row) throw new AppError(400, 'TOKEN_INVALID', 'This link is invalid.');
    if (row.usedAt) throw new AppError(400, 'TOKEN_USED', 'This link has already been used.');
    if (row.expiresAt.getTime() <= Date.now()) {
      throw new AppError(400, 'TOKEN_EXPIRED', 'This link has expired.');
    }
    return row;
  }

  /** Locks, validates and marks a token used, inside the caller's transaction. */
  private async consumeToken(tx: DbExecutor, table: TokenTable, token: string) {
    const row = await this.inspectToken(tx, table, token, true);
    await tx.update(table).set({ usedAt: new Date() }).where(eq(table.tokenHash, row.tokenHash));
    return row;
  }

  private sendVerificationEmail(user: User, token: string): void {
    const { background, mailer, config } = this.deps;
    background.run('verification-email', () =>
      mailer.send(
        verificationEmail({
          to: user.email,
          username: user.username,
          link: `${config.appUrl}/verify-email?token=${encodeURIComponent(token)}`,
        }),
      ),
    );
  }
}
