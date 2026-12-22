import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants.js';
import { fieldErrorsFromZod } from '../validation.js';
import { settingsSchema, updateSettingsSchema } from './settings.js';

describe('settingsSchema', () => {
  it('accepts the default settings', () => {
    expect(settingsSchema.parse(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('updateSettingsSchema', () => {
  it('accepts any valid subset', () => {
    expect(updateSettingsSchema.parse({ language: 'sq', motionReduced: true })).toEqual({
      language: 'sq',
      motionReduced: true,
    });
    expect(updateSettingsSchema.parse({ mouseSensitivity: 0.1 })).toEqual({
      mouseSensitivity: 0.1,
    });
    expect(updateSettingsSchema.parse({ mouseSensitivity: 3 })).toEqual({ mouseSensitivity: 3 });
  });

  it.each([
    [{ graphicsQuality: 'ultra' }, 'graphicsQuality', 'settings.graphicsQuality'],
    [{ language: 'de' }, 'language', 'settings.language'],
    [{ masterVolume: 101 }, 'masterVolume', 'settings.volume'],
    [{ musicVolume: -1 }, 'musicVolume', 'settings.volume'],
    [{ musicVolume: 50.5 }, 'musicVolume', 'settings.volume'],
    [{ sfxVolume: 101 }, 'sfxVolume', 'settings.volume'],
    [{ voiceVolume: -1 }, 'voiceVolume', 'settings.volume'],
    [{ masterVolume: '80' }, 'masterVolume', 'settings.volume'],
    [{ mouseSensitivity: 0.05 }, 'mouseSensitivity', 'settings.mouseSensitivity'],
    [{ mouseSensitivity: 3.5 }, 'mouseSensitivity', 'settings.mouseSensitivity'],
    [{ mouseSensitivity: Number.NaN }, 'mouseSensitivity', 'settings.mouseSensitivity'],
    [{ motionReduced: 'yes' }, 'motionReduced', 'settings.motionReduced'],
    [{ theme: 'dark' }, 'theme', 'field.unknown'],
  ])('rejects %j', (input, field, message) => {
    const result = updateSettingsSchema.safeParse(input);
    expect(result.success).toBe(false);
    if (!result.success) expect(fieldErrorsFromZod(result.error)).toEqual({ [field]: message });
  });
});
