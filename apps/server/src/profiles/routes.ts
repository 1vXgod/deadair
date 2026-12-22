import {
  USERNAME_ALLOWED_CHARS_PATTERN,
  USERNAME_MAX_LENGTH,
  updateProfileSchema,
  type OwnProfile,
  type OwnProfileResponse,
  type PublicProfileResponse,
} from '@deadair/shared';
import { profiles, users, type Database } from '@deadair/db';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { AppError } from '../errors.js';
import { requireAuth } from '../http/session.js';
import { parseBody } from '../http/validation.js';

const notFound = () => new AppError(404, 'NOT_FOUND', 'Profile not found.');

async function loadOwnProfile(db: Database, userId: string): Promise<OwnProfile> {
  const [row] = await db
    .select({ profile: profiles, username: users.username })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.userId))
    .where(eq(profiles.userId, userId))
    .limit(1);
  if (!row) throw notFound();
  return {
    username: row.username,
    displayName: row.profile.displayName,
    bio: row.profile.bio,
    avatarConfig: row.profile.avatarConfig,
    ojroBalance: row.profile.ojroBalance,
    createdAt: row.profile.createdAt.toISOString(),
  };
}

/**
 * Profile endpoints. There is deliberately no way to write `ojro_balance`: the
 * PATCH schema is strict and only maps displayName and bio to columns.
 */
export function registerProfileRoutes(app: FastifyInstance, deps: { db: Database }): void {
  const { db } = deps;

  app.get('/profiles/me', async (request) => {
    const { user } = requireAuth(request);
    return { profile: await loadOwnProfile(db, user.id) } satisfies OwnProfileResponse;
  });

  app.patch('/profiles/me', async (request) => {
    const { user } = requireAuth(request);
    const changes = parseBody(updateProfileSchema, request.body);
    const values: Partial<typeof profiles.$inferInsert> = {};
    if (changes.displayName !== undefined) values.displayName = changes.displayName;
    if (changes.bio !== undefined) values.bio = changes.bio;
    if (Object.keys(values).length > 0) {
      await db.update(profiles).set(values).where(eq(profiles.userId, user.id));
    }
    return { profile: await loadOwnProfile(db, user.id) } satisfies OwnProfileResponse;
  });

  // Visible to signed-in players only; returns public fields (no email, no balance).
  app.get<{ Params: { username: string } }>('/profiles/:username', async (request) => {
    requireAuth(request);
    const { username } = request.params;
    if (username.length > USERNAME_MAX_LENGTH || !USERNAME_ALLOWED_CHARS_PATTERN.test(username)) {
      throw notFound();
    }
    const [row] = await db
      .select({ profile: profiles, username: users.username })
      .from(users)
      .innerJoin(profiles, eq(profiles.userId, users.id))
      .where(eq(sql`lower(${users.username})`, username.toLowerCase()))
      .limit(1);
    if (!row) throw notFound();
    return {
      profile: {
        username: row.username,
        displayName: row.profile.displayName,
        bio: row.profile.bio,
        avatarConfig: row.profile.avatarConfig,
        memberSince: row.profile.createdAt.toISOString(),
      },
    } satisfies PublicProfileResponse;
  });
}
