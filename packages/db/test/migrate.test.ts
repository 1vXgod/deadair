import { OJRO_STARTING_BALANCE } from '@deadair/shared';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate.js';
import {
  createDatabase,
  dropDatabase,
  startTestPostgres,
  uniqueDatabaseName,
  type TestPostgres,
} from '../src/testing/index.js';

let server: TestPostgres;
let dbName: string;
let dbUrl: string;
let client: pg.Client;

beforeAll(async () => {
  server = await startTestPostgres();
  dbName = uniqueDatabaseName('deadair_migrate');
  dbUrl = await createDatabase(server.adminUrl, dbName);
});

afterAll(async () => {
  await client?.end();
  if (dbName) await dropDatabase(server.adminUrl, dbName);
  await server?.stop();
});

async function query<T extends pg.QueryResultRow>(text: string, values: unknown[] = []) {
  return (await client.query<T>(text, values)).rows;
}

describe('migrations', () => {
  it('migrate a fresh database up cleanly, and a second run is a no-op', async () => {
    await runMigrations(dbUrl);
    await expect(runMigrations(dbUrl)).resolves.toBeUndefined();

    client = new pg.Client({ connectionString: dbUrl });
    await client.connect();

    const tables = await query<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = 'public' order by table_name`,
    );
    expect(tables.map((t) => t.table_name)).toEqual([
      'email_verification_tokens',
      'password_reset_tokens',
      'profiles',
      'room_bans',
      'room_members',
      'rooms',
      'sessions',
      'user_blocks',
      'user_settings',
      'users',
    ]);
  });

  it('creates the expected indexes', async () => {
    const indexes = await query<{ indexname: string }>(
      `select indexname from pg_indexes where schemaname = 'public'`,
    );
    expect(indexes.map((i) => i.indexname)).toEqual(
      expect.arrayContaining([
        'users_email_unique',
        'users_username_lower_unique',
        'sessions_user_id_idx',
        'sessions_expires_at_idx',
        'email_verification_tokens_user_id_idx',
        'password_reset_tokens_user_id_idx',
        'rooms_code_open_unique',
        'rooms_code_idx',
        'rooms_visibility_last_active_idx',
        'room_members_user_id_idx',
        'user_blocks_blocked_id_idx',
      ]),
    );
  });

  it('enforces case-insensitive username and lowercase email uniqueness in the database', async () => {
    await query(
      `insert into users (email, username, password_hash) values ('a@example.com', 'Arta', 'x')`,
    );
    await expect(
      query(
        `insert into users (email, username, password_hash) values ('b@example.com', 'ARTA', 'x')`,
      ),
    ).rejects.toMatchObject({ code: '23505', constraint: 'users_username_lower_unique' });
    await expect(
      query(
        `insert into users (email, username, password_hash) values ('a@example.com', 'Other', 'x')`,
      ),
    ).rejects.toMatchObject({ code: '23505', constraint: 'users_email_unique' });
    await expect(
      query(
        `insert into users (email, username, password_hash) values ('Up@Example.com', 'Up', 'x')`,
      ),
    ).rejects.toMatchObject({ code: '23514', constraint: 'users_email_lowercase' });
  });

  it('applies profile and settings defaults and constraints', async () => {
    const [user] = await query<{ id: string }>(`select id from users where username = 'Arta'`);
    await query(`insert into profiles (user_id, display_name) values ($1, 'Arta')`, [user!.id]);
    await query(`insert into user_settings (user_id) values ($1)`, [user!.id]);

    const [profile] = await query<{ ojro_balance: string; bio: string; avatar_config: object }>(
      `select ojro_balance, bio, avatar_config from profiles where user_id = $1`,
      [user!.id],
    );
    expect(Number(profile!.ojro_balance)).toBe(OJRO_STARTING_BALANCE);
    expect(profile!.bio).toBe('');
    expect(profile!.avatar_config).toEqual({});

    const [settings] = await query(`select * from user_settings where user_id = $1`, [user!.id]);
    expect(settings).toMatchObject({
      graphics_quality: 'medium',
      master_volume: 80,
      music_volume: 60,
      sfx_volume: 85,
      voice_volume: 100,
      mouse_sensitivity: 1,
      motion_reduced: false,
      language: 'en',
      voice_open_mic: false,
    });

    await expect(
      query(`update profiles set ojro_balance = -1 where user_id = $1`, [user!.id]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      query(`update user_settings set master_volume = 101 where user_id = $1`, [user!.id]),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('enforces room codes unique among open rooms, capacity and code format', async () => {
    const [user] = await query<{ id: string }>(`select id from users where username = 'Arta'`);
    const insertRoom = (code: string, capacity = 20) =>
      query<{ id: string; visibility: string; capacity: number; password_hash: null }>(
        `insert into rooms (code, name, host_user_id, capacity) values ($1, 'Room', $2, $3)
         returning id, visibility, capacity, password_hash`,
        [code, user!.id, capacity],
      );

    const [room] = await insertRoom('AB2CD');
    expect(room).toMatchObject({ visibility: 'public', capacity: 20, password_hash: null });
    const [byDefault] = await query<{ capacity: number }>(
      `insert into rooms (code, name, host_user_id) values ('DEF23', 'Room', $1) returning capacity`,
      [user!.id],
    );
    expect(byDefault).toEqual({ capacity: 8 });
    await expect(insertRoom('AB2CD')).rejects.toMatchObject({
      code: '23505',
      constraint: 'rooms_code_open_unique',
    });
    // Once closed, the code may be given to a new room.
    await query(`update rooms set closed_at = now() where id = $1`, [room!.id]);
    await expect(insertRoom('AB2CD')).resolves.toHaveLength(1);

    await expect(insertRoom('ZZ2Z9', 1)).rejects.toMatchObject({
      constraint: 'rooms_capacity_range',
    });
    await expect(insertRoom('ZZ2Z9', 21)).rejects.toMatchObject({
      constraint: 'rooms_capacity_range',
    });
    for (const bad of ['AB0CD', 'abcde', 'ABCD', 'ABCDEF', 'ABIDE']) {
      await expect(insertRoom(bad)).rejects.toMatchObject({ constraint: 'rooms_code_format' });
    }
  });

  it('keeps one block per pair and forbids blocking yourself', async () => {
    const [a] = await query<{ id: string }>(`select id from users where username = 'Arta'`);
    const [b] = await query<{ id: string }>(
      `insert into users (email, username, password_hash) values ('blk@example.com', 'Blerta', 'x')
       returning id`,
    );
    await query(`insert into user_blocks (blocker_id, blocked_id) values ($1, $2)`, [a!.id, b!.id]);
    await expect(
      query(`insert into user_blocks (blocker_id, blocked_id) values ($1, $2)`, [a!.id, b!.id]),
    ).rejects.toMatchObject({ code: '23505' });
    // The reverse direction is a separate block.
    await query(`insert into user_blocks (blocker_id, blocked_id) values ($1, $2)`, [b!.id, a!.id]);
    await expect(
      query(`insert into user_blocks (blocker_id, blocked_id) values ($1, $1)`, [a!.id]),
    ).rejects.toMatchObject({ constraint: 'user_blocks_not_self' });
    await query(`delete from users where id = $1`, [b!.id]);
    const [left] = await query<{ n: string }>(`select count(*) as n from user_blocks`);
    expect(Number(left!.n)).toBe(0);
  });

  it('cascades user deletion to dependent rows', async () => {
    const [user] = await query<{ id: string }>(`select id from users where username = 'Arta'`);
    await query(
      `insert into sessions (id, user_id, expires_at) values ('hash', $1, now() + interval '1 day')`,
      [user!.id],
    );
    await query(`delete from users where id = $1`, [user!.id]);
    const counts = await query<{ n: string }>(
      `select (select count(*) from sessions) + (select count(*) from profiles)
            + (select count(*) from user_settings) + (select count(*) from rooms) as n`,
    );
    expect(Number(counts[0]!.n)).toBe(0);
  });
});
