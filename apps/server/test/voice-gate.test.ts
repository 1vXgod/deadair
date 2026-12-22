import { describe, expect, it } from 'vitest';
import { VoiceGate } from '../src/voice/gate.js';
import type { VoiceAccess } from '../src/voice/livekit.js';

const FREE = { talk: true, hear: true };
const OFF = { talk: false, hear: false };

/** A LiveKit that answers only when told to. */
function setup() {
  const calls: { access: VoiceAccess; done: () => void; fail: () => void }[] = [];
  const errors: unknown[] = [];
  const gate = new VoiceGate(
    {
      setAccess: (_room, _identity, access) =>
        new Promise<void>((done, reject) => {
          calls.push({ access, done, fail: () => reject(new Error('unreachable')) });
        }),
    },
    'room',
    (error) => errors.push(error),
  );
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { gate, calls, errors, settle };
}

describe('voice gate', () => {
  it('says nothing while a player is free, and tells changes at once', async () => {
    const { gate, calls, settle } = setup();
    for (let t = 0; t < 60_000; t += 100) gate.set('u', FREE, t);
    expect(calls).toHaveLength(0);
    gate.set('u', OFF, 60_000);
    expect(calls.map((c) => c.access)).toEqual([OFF]);
    calls[0]!.done();
    await settle();
    gate.set('u', FREE, 60_100);
    expect(calls.map((c) => c.access)).toEqual([OFF, FREE]);
  });

  it('never overlaps two calls for one player, so the last state always wins', async () => {
    const { gate, calls, settle } = setup();
    gate.set('u', OFF, 0);
    gate.set('u', FREE, 100);
    gate.set('other', OFF, 100);
    expect(calls).toHaveLength(2);
    calls[0]!.done();
    await settle();
    gate.set('u', FREE, 200);
    expect(calls.map((c) => c.access)).toEqual([OFF, OFF, FREE]);
  });

  it('repeats a restriction, because a late connection starts with old rights', async () => {
    const { gate, calls, settle } = setup();
    for (let t = 0; t <= 10_000; t += 100) {
      gate.set('u', OFF, t);
      calls.at(-1)?.done();
      await settle();
    }
    expect(calls).toHaveLength(3);
  });

  it('repeats every state for a while after a token was handed out', async () => {
    const { gate, calls, settle } = setup();
    gate.expect('u', 0);
    for (let t = 1_000; t <= 30_000; t += 500) {
      gate.set('u', FREE, t);
      calls.at(-1)?.done();
      await settle();
    }
    expect(calls.length).toBeGreaterThan(10);
    expect(calls.length).toBeLessThan(17);
  });

  it('tries again after a failure, without hammering', async () => {
    const { gate, calls, errors, settle } = setup();
    gate.set('u', OFF, 0);
    calls[0]!.done();
    await settle();
    gate.set('u', FREE, 100);
    calls[1]!.fail();
    await settle();
    expect(errors).toHaveLength(1);
    gate.set('u', FREE, 200);
    expect(calls).toHaveLength(2);
    gate.set('u', FREE, 5_200);
    expect(calls).toHaveLength(3);
    calls[2]!.done();
    await settle();
    gate.set('u', FREE, 60_000);
    expect(calls).toHaveLength(3);
  });
});
