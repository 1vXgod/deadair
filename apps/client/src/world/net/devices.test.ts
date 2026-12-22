import { STATION_SPOTS, type GameView, type Station } from '@deadair/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { atStation } from './station-store';
import { pressTorch, resetTorch, torchFromServer, useTorchStore } from './torch-store';

describe('the own flashlight', () => {
  beforeEach(resetTorch);
  const on = () => useTorchStore.getState().on;

  it('is off, and answers the key at once', () => {
    expect(on()).toBe(false);
    expect(pressTorch(0)).toBe(true);
    expect(on()).toBe(true);
    expect(pressTorch(100)).toBe(false);
    expect(on()).toBe(false);
  });

  it('does not blink while the answer of the server is on its way', () => {
    pressTorch(0);
    torchFromServer({ on: false, battery: 100 }, 80);
    expect(on()).toBe(true);
    torchFromServer({ on: true, battery: 100 }, 160);
    // Heard, and from now on the server decides again.
    torchFromServer({ on: false, battery: 99 }, 200);
    expect(on()).toBe(false);
  });

  it('gives in when the server keeps saying no', () => {
    pressTorch(0);
    torchFromServer({ on: false, battery: 100 }, 1_500);
    expect(on()).toBe(false);
  });

  it('stays dark when it is empty, but still asks', () => {
    torchFromServer({ on: false, battery: 0 }, 0);
    expect(pressTorch(10)).toBe(true);
    expect(on()).toBe(false);
  });

  it('can always be switched off', () => {
    torchFromServer({ on: true, battery: 40 }, 0);
    expect(pressTorch(10)).toBe(false);
    expect(on()).toBe(false);
  });

  it('is off again in the next round', () => {
    pressTorch(0);
    torchFromServer({ on: true, battery: 35 }, 50);
    resetTorch();
    expect(useTorchStore.getState()).toEqual({ on: false, battery: 100 });
  });
});

describe('a player at a charging station', () => {
  const spot = STATION_SPOTS[0]!;
  const there = { x: spot.x, y: spot.y, z: spot.z };
  const view = (station: Partial<Station> = {}, rest: Partial<GameView> = {}) => ({
    phase: 'playing' as const,
    generator: 'running' as const,
    powerCut: false,
    stations: [{ spot: 0, user: '', device: 'radio' as const, ...station }],
    ...rest,
  });

  it('is offered the device that is not in it', () => {
    const batteries = { radio: 50, flashlight: 50 };
    const at = (station: Partial<Station>) => atStation(view(station), 'me', there, batteries);
    expect(at({ user: 'me', device: 'radio' })).toEqual({
      state: 'charging',
      charging: 'radio',
      offer: 'flashlight',
    });
    expect(at({ user: 'me', device: 'flashlight' })).toEqual({
      state: 'charging',
      charging: 'flashlight',
      offer: 'radio',
    });
  });

  it('is not offered a full device', () => {
    const at = (radio: number, flashlight: number, device: Station['device']) =>
      atStation(view({ user: 'me', device }), 'me', there, { radio, flashlight }).offer;
    expect(at(50, 100, 'radio')).toBeNull();
    expect(at(100, 50, 'flashlight')).toBeNull();
  });

  it('can put in a flashlight that is still on at a free station', () => {
    expect(atStation(view(), 'me', there, { radio: 100, flashlight: 60 })).toEqual({
      state: 'none',
      charging: null,
      offer: 'flashlight',
    });
  });

  it('has to wait when somebody else uses it, or when it has no power', () => {
    const batteries = { radio: 20, flashlight: 20 };
    const nothing = { charging: null, offer: null };
    expect(atStation(view({ user: 'you' }), 'me', there, batteries)).toEqual({
      ...nothing,
      state: 'busy',
    });
    expect(atStation(view({}, { generator: 'noFuse' }), 'me', there, batteries)).toEqual({
      ...nothing,
      state: 'noPower',
    });
    // The breaker of the relays only cuts the Power sector.
    const inPower = STATION_SPOTS.findIndex((s) => s.room === 'generator');
    const cut = (spot: number) => {
      const { x, y, z } = STATION_SPOTS[spot]!;
      return atStation(view({ spot }, { powerCut: true }), 'me', { x, y, z }, batteries).state;
    };
    expect(cut(inPower)).toBe('noPower');
    expect(cut(0)).not.toBe('noPower');
    expect(atStation(view(), 'me', { ...there, x: there.x + 9 }, batteries)).toEqual({
      ...nothing,
      state: 'none',
    });
  });
});
