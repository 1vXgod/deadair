/**
 * Players on both floors over real WebSockets and a bad connection: every update arrives late by
 * a changing amount, sometimes several at once after a hang. Nobody may be corrected.
 */
import { LOWER_FLOOR, PLAYER_CENTER_Y, UPPER_FLOOR } from '@deadair/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { type Bot, leaveAll, place, start, team } from './game-bot.js';
import { createTestContext, type TestContext } from './helpers.js';
import { listen, playerOf, q, waitFor } from './rooms-helpers.js';

let ctx: TestContext;
let endpoint: string;

beforeAll(async () => {
  ctx = await createTestContext({
    realtime: true,
    roomTiming: { reconnectSeconds: 5, emptyDisposeMs: 2000 },
  });
  endpoint = await listen(ctx);
});
afterAll(async () => {
  await leaveAll();
  await ctx?.close();
});

/** 50 to 150 milliseconds, and a hang of half a second every now and then. */
function badConnection(seed: number) {
  let s = seed;
  const random = () => (s = (s * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
  return () => 50 + random() * 100 + (random() < 0.03 ? 500 : 0);
}

it('stairs, railing, ladder and hatch work for four players on a bad connection', async () => {
  const { room, bots } = await team(ctx, endpoint, 4);
  await start(bots);
  const [up, down, jumper, climber] = bots as [Bot, Bot, Bot, Bot];
  // Closer than the start: the way from the lift hall is long.
  place(room.id, up, 30, 0, -1);
  place(room.id, down, 33.6, UPPER_FLOOR, -6.5);
  place(room.id, jumper, 31, 0, 1);
  place(room.id, climber, 28, UPPER_FLOOR, 6.5);
  for (const [i, bot] of bots.entries()) bot.lag = badConnection(i + 1);

  const stairsUp: [number, number][] = [
    [33.5, -6.5],
    [43, -6.5],
    [43, -3.5],
    [33.6, -3.5],
  ];
  const stairsDown = [...stairsUp].reverse();
  await Promise.all([
    (async () => {
      await up.path(...stairsUp, ...stairsDown, [31, -1]);
    })(),
    (async () => {
      await down.path(...stairsDown, [33, -4], ...stairsUp, [33.6, -6.6], [31, -6.6]);
    })(),
    (async () => {
      // Up the stairs, over the railing, and limping away from there.
      await jumper.path(...stairsUp, [32.8, 0]);
      await jumper.fall(31, 0, 0);
      await jumper.path([30, 4], [24, 4]);
    })(),
    (async () => {
      await climber.path([27, 7]);
      await climber.openDoor('office');
      await climber.path([27, 10], [21, 18], [21, 24.5]);
      await climber.climb(LOWER_FLOOR);
      await climber.path([21, 25.2]);
      await climber.openDoor('hatch');
      await climber.path([21, 29], [16, 31]);
    })(),
  ]);
  await Promise.all(bots.map((b) => b.settled()));
  const everyone = [...bots];
  await waitFor(() =>
    everyone.every((viewer) =>
      everyone.every((bot) => {
        const seen = playerOf(viewer.joined, bot.joined)!;
        return seen.x === q(bot.position.x) && seen.y === q(bot.position.y);
      }),
    ),
  );
  expect(up.position.y).toBeCloseTo(PLAYER_CENTER_Y);
  expect(down.position.y).toBeCloseTo(UPPER_FLOOR + PLAYER_CENTER_Y);
  expect(jumper.position.y).toBeCloseTo(PLAYER_CENTER_Y);
  expect(climber.position.y).toBeCloseTo(LOWER_FLOOR + PLAYER_CENTER_Y);
  for (const bot of bots) {
    expect(bot.joined.corrections.filter((c) => c.reason !== 'round_start')).toEqual([]);
  }
}, 60_000);
