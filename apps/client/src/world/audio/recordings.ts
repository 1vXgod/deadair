/**
 * Recordings of the real world (CREDITS.md says whose): people breathing, boots and hands, a
 * flashlight's button, the injured worker. The file name says what it is: man-in-1.wav, stairs-3.wav,
 * land-metal-2.wav. Another file in the folder joins by itself.
 */
const FILES = import.meta.glob<string>('./recordings/*.wav', {
  eager: true,
  query: '?url',
  import: 'default',
});

export type BreathVoice = 'man' | 'woman';

/** One breath. */
export interface BreathClip {
  /** For example man-in-1. */
  id: string;
  voice: BreathVoice;
  inhale: boolean;
  seconds: number;
}

const buffers = new Map<string, AudioBuffer>();
/** Names of the loaded ones by kind: 'land-metal' → land-metal-1, land-metal-2… */
const kinds = new Map<string, string[]>();
/** The breaths that are loaded and ready to play. */
export const breathClips: BreathClip[] = [];
let loading = false;

/** Loads all of them once; until then they are simply not heard. */
export async function loadRecordings(context: BaseAudioContext): Promise<void> {
  if (loading) return;
  loading = true;
  await Promise.all(
    Object.entries(FILES).map(async ([path, url]) => {
      const id = path.slice(path.lastIndexOf('/') + 1, -'.wav'.length);
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        buffers.set(id, buffer);
        const kind = id.replace(/-\d+$/, '');
        kinds.set(kind, [...(kinds.get(kind) ?? []), id].sort(byNumber));
        const breath = /^(man|woman)-(in|out)-\d+$/.exec(id);
        if (!breath) return;
        breathClips.push({
          id,
          voice: breath[1] as BreathVoice,
          inhale: breath[2] === 'in',
          seconds: buffer.duration,
        });
      } catch (error) {
        // One sound less; the others still work.
        console.warn(`Recording ${id} did not load`, error);
      }
    }),
  );
}

export function recording(id: string): AudioBuffer | undefined {
  return buffers.get(id);
}

const byNumber = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/** The recordings of one kind that are loaded, for example of 'stairs'. */
export function recordingIds(kind: string): readonly string[] {
  return kinds.get(kind) ?? [];
}

const lastOf = new Map<string, string>();

/** Any one of the recordings of a kind, but not the same one twice in a row. */
export function anyRecording(kind: string): AudioBuffer | undefined {
  const all = recordingIds(kind);
  const others = all.length > 1 ? all.filter((id) => id !== lastOf.get(kind)) : all;
  const id = others[Math.floor(Math.random() * others.length)];
  if (id === undefined) return undefined;
  lastOf.set(kind, id);
  return buffers.get(id);
}
