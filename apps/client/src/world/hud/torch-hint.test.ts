import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as TorchHint from './torch-hint';

let hint: typeof TorchHint;
const shown = () => hint.useTorchHint.getState().shown;

describe('the hint about the flashlight key', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    hint = await import('./torch-hint');
  });
  afterEach(() => void vi.useRealTimers());

  it('shows for a few seconds when the power fails, the first time only', () => {
    expect(shown()).toBe(false);
    hint.lightsOut('mains');
    expect(shown()).toBe(true);
    vi.advanceTimersByTime(8_000);
    expect(shown()).toBe(false);
    hint.lightsOut('mains');
    expect(shown()).toBe(false);
  });

  it('comes once more in the first blackout for players who have not used the key', () => {
    hint.lightsOut('mains');
    vi.advanceTimersByTime(8_000);
    hint.lightsOut('blackout');
    expect(shown()).toBe(true);
    vi.advanceTimersByTime(8_000);
    hint.lightsOut('blackout');
    expect(shown()).toBe(false);
  });

  it('goes at once, and for good, when the key is pressed', () => {
    hint.lightsOut('mains');
    hint.torchUsed();
    expect(shown()).toBe(false);
    hint.lightsOut('blackout');
    expect(shown()).toBe(false);
  });
});
