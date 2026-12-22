import { updateSettingsSchema, type Settings, type SettingsResponse } from '@deadair/shared';
import { userSettings, type Database, type UserSettingsRow } from '@deadair/db';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../http/session.js';
import { parseBody } from '../http/validation.js';

function toSettings(row: UserSettingsRow): Settings {
  return {
    graphicsQuality: row.graphicsQuality,
    masterVolume: row.masterVolume,
    musicVolume: row.musicVolume,
    sfxVolume: row.sfxVolume,
    voiceVolume: row.voiceVolume,
    mouseSensitivity: row.mouseSensitivity,
    motionReduced: row.motionReduced,
    language: row.language,
    voiceOpenMic: row.voiceOpenMic,
  };
}

/** Returns the user's settings row, creating it with defaults if it is missing. */
async function loadSettings(db: Database, userId: string): Promise<UserSettingsRow> {
  const [existing] = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);
  if (existing) return existing;
  const [created] = await db
    .insert(userSettings)
    .values({ userId })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  const [row] = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
  return row!;
}

export function registerSettingsRoutes(app: FastifyInstance, deps: { db: Database }): void {
  const { db } = deps;

  app.get('/settings', async (request) => {
    const { user } = requireAuth(request);
    return { settings: toSettings(await loadSettings(db, user.id)) } satisfies SettingsResponse;
  });

  app.patch('/settings', async (request) => {
    const { user } = requireAuth(request);
    const changes = parseBody(updateSettingsSchema, request.body);
    await loadSettings(db, user.id);
    const values = Object.fromEntries(
      Object.entries(changes).filter(([, value]) => value !== undefined),
    ) as Partial<Settings>;
    if (Object.keys(values).length > 0) {
      await db.update(userSettings).set(values).where(eq(userSettings.userId, user.id));
    }
    return { settings: toSettings(await loadSettings(db, user.id)) } satisfies SettingsResponse;
  });
}
