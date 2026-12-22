import { create } from 'zustand';

/**
 * Voice choices that belong to this computer rather than to the account: which microphone,
 * how loud the player talks into it, and the volume given to each other player.
 */
export interface VoicePrefs {
  /** Device id, or null for the browser's default microphone. */
  microphone: string | null;
  /** Per user id, percent. Missing = 100. */
  volumes: Record<string, number>;
  /** Per device id: dBFS of ordinary speech. */
  baselines: Record<string, number>;
}

export const PLAYER_VOLUME_MAX = 200;
const KEY = 'deadair.voice';
/** Oldest entries go first, so the list never grows without end. */
const KEEP = 200;
const NOTHING: VoicePrefs = { microphone: null, volumes: {}, baselines: {} };

function numbers(value: unknown, min: number, max: number): Record<string, number> {
  if (typeof value !== 'object' || value === null) return {};
  return Object.fromEntries(
    Object.entries(value)
      .filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]))
      .map(([key, n]) => [key, Math.min(max, Math.max(min, n))]),
  );
}

export function readVoicePrefs(raw: string | null): VoicePrefs {
  if (!raw) return NOTHING;
  try {
    const stored = JSON.parse(raw) as Partial<Record<keyof VoicePrefs, unknown>> | null;
    return {
      microphone: typeof stored?.microphone === 'string' ? stored.microphone : null,
      volumes: numbers(stored?.volumes, 0, PLAYER_VOLUME_MAX),
      baselines: numbers(stored?.baselines, -90, 0),
    };
  } catch {
    return NOTHING;
  }
}

function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // privacy mode: choices last until the page closes
  }
}

export const useVoicePrefs = create<VoicePrefs>(() => readVoicePrefs(stored()));

useVoicePrefs.subscribe((prefs) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
});

/** Adds or renews an entry; the renewed one counts as the newest. */
function put(list: Record<string, number>, key: string, value: number): Record<string, number> {
  const rest = Object.entries(list).filter(([k]) => k !== key);
  return Object.fromEntries([...rest.slice(-(KEEP - 1)), [key, value]]);
}

export const voicePrefs = {
  setMicrophone: (microphone: string | null) => useVoicePrefs.setState({ microphone }),
  setVolume: (userId: string, volume: number) =>
    useVoicePrefs.setState((s) => ({ volumes: put(s.volumes, userId, volume) })),
  setBaseline: (device: string, db: number) =>
    useVoicePrefs.setState((s) => ({
      baselines: put(s.baselines, device, Math.round(db * 10) / 10),
    })),
};
