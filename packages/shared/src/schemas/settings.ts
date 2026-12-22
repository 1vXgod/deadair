import { z } from 'zod';
import {
  GRAPHICS_QUALITIES,
  LANGUAGES,
  MOUSE_SENSITIVITY_MAX,
  MOUSE_SENSITIVITY_MIN,
  VOLUME_MAX,
  VOLUME_MIN,
} from '../constants.js';

export const graphicsQualitySchema = z.enum(GRAPHICS_QUALITIES, {
  error: 'settings.graphicsQuality',
});

export const languageSchema = z.enum(LANGUAGES, { error: 'settings.language' });

const volumeSchema = z
  .int({ error: 'settings.volume' })
  .min(VOLUME_MIN, 'settings.volume')
  .max(VOLUME_MAX, 'settings.volume');

const mouseSensitivitySchema = z
  .number({ error: 'settings.mouseSensitivity' })
  .min(MOUSE_SENSITIVITY_MIN, 'settings.mouseSensitivity')
  .max(MOUSE_SENSITIVITY_MAX, 'settings.mouseSensitivity');

const motionReducedSchema = z.boolean({ error: 'settings.motionReduced' });
const voiceOpenMicSchema = z.boolean({ error: 'settings.voiceOpenMic' });

export const settingsSchema = z.object({
  graphicsQuality: graphicsQualitySchema,
  masterVolume: volumeSchema,
  musicVolume: volumeSchema,
  sfxVolume: volumeSchema,
  voiceVolume: volumeSchema,
  mouseSensitivity: mouseSensitivitySchema,
  /** Turns off camera sway, UI animation and (later) the drunk screen effect. */
  motionReduced: motionReducedSchema,
  language: languageSchema,
  /** Voice chat: true = open mic, false = push-to-talk on V. */
  voiceOpenMic: voiceOpenMicSchema,
});

/** PATCH /settings: any subset of settings; unknown keys are rejected. */
export const updateSettingsSchema = z.strictObject({
  graphicsQuality: graphicsQualitySchema.optional(),
  masterVolume: volumeSchema.optional(),
  musicVolume: volumeSchema.optional(),
  sfxVolume: volumeSchema.optional(),
  voiceVolume: volumeSchema.optional(),
  mouseSensitivity: mouseSensitivitySchema.optional(),
  motionReduced: motionReducedSchema.optional(),
  language: languageSchema.optional(),
  voiceOpenMic: voiceOpenMicSchema.optional(),
});

export type Settings = z.infer<typeof settingsSchema>;
export type UpdateSettingsInput = z.input<typeof updateSettingsSchema>;
