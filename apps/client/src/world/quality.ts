import type { GraphicsQuality } from '@deadair/shared';
import { webglSupport } from './input';

export interface QualityPreset {
  shadows: boolean;
  /** Device-pixel-ratio range handed to the renderer. */
  dpr: [min: number, max: number];
  shadowMapSize: number;
  /** Real point lights shared by all fixtures (the nearest ones win). */
  lights: number;
  /** Shadow-casting key lights. */
  keyLights: number;
  /** Team mates whose flashlights light up what they point at (the nearest ones). */
  mateTorches: number;
  bloom: boolean;
  ambientOcclusion: boolean;
  /** Multisampling of the post-processing buffer. */
  samples: number;
  dust: number;
}

export const QUALITY_PRESETS: Record<GraphicsQuality, QualityPreset> = {
  low: {
    shadows: false,
    dpr: [0.75, 1],
    shadowMapSize: 512,
    lights: 5,
    keyLights: 1,
    mateTorches: 1,
    bloom: false,
    ambientOcclusion: false,
    samples: 0,
    dust: 0,
  },
  medium: {
    shadows: true,
    dpr: [1, 1.25],
    shadowMapSize: 1024,
    lights: 8,
    keyLights: 2,
    mateTorches: 2,
    bloom: true,
    ambientOcclusion: false,
    samples: 4,
    dust: 350,
  },
  high: {
    shadows: true,
    dpr: [1, 1.5],
    shadowMapSize: 2048,
    lights: 11,
    keyLights: 2,
    mateTorches: 2,
    bloom: true,
    ambientOcclusion: true,
    samples: 4,
    dust: 700,
  },
};

/** The chosen preset, except that drawing on the CPU only ever manages the lightest one. */
export function qualityPreset(chosen: GraphicsQuality): QualityPreset {
  return QUALITY_PRESETS[webglSupport() === 'software' ? 'low' : chosen];
}
