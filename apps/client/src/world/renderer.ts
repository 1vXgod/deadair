import { ACESFilmicToneMapping } from 'three';

/** Renderer settings shared by every canvas, so the facility always looks the same. */
export const RENDERER = {
  powerPreference: 'high-performance',
  toneMapping: ACESFilmicToneMapping,
  toneMappingExposure: 1.15,
} as const;

/** First-person field of view. */
export const GAME_FOV = 74;
