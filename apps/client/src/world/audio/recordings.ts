/**
 * Recordings of the real world (CREDITS.md says whose): people breathing, a flashlight's button.
 * The file name says what it is: man-in-1.wav, woman-out-3.wav, torch-click-2.wav. Another file
 * in the folder joins by itself.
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

/** Any one of the recordings whose name starts like this. */
export function anyRecording(name: string): AudioBuffer | undefined {
  const all = [...buffers.keys()].filter((id) => id.startsWith(`${name}-`));
  return buffers.get(all[Math.floor(Math.random() * all.length)] ?? '');
}
