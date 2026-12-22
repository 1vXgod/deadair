import { describe, expect, it } from 'vitest';
import { BIO_MAX_LENGTH, DISPLAY_NAME_MAX_LENGTH } from '../constants.js';
import { fieldErrorsFromZod } from '../validation.js';
import { bioSchema, displayNameSchema, updateProfileSchema } from './profile.js';

describe('displayNameSchema', () => {
  it('trims and collapses whitespace, keeping Unicode letters and emoji', () => {
    expect(displayNameSchema.parse('  Arbër   Çeku 🎲 ')).toBe('Arbër Çeku 🎲');
  });

  it('accepts exactly the maximum length', () => {
    expect(displayNameSchema.safeParse('x'.repeat(DISPLAY_NAME_MAX_LENGTH)).success).toBe(true);
  });

  it.each([
    [undefined, 'displayName.required'],
    ['', 'displayName.required'],
    ['    ', 'displayName.required'],
    [7, 'displayName.invalidChars'],
    ['x'.repeat(DISPLAY_NAME_MAX_LENGTH + 1), 'displayName.tooLong'],
    ['bad\u0000name', 'displayName.invalidChars'],
    ['evil‮txt', 'displayName.invalidChars'],
  ])('rejects %j with %s', (value, message) => {
    const result = displayNameSchema.safeParse(value);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.message).toBe(message);
  });
});

describe('bioSchema', () => {
  it('normalizes line endings and tabs and keeps newlines', () => {
    expect(bioSchema.parse('Line one\r\nLine\ttwo\rthree  ')).toBe('Line one\nLine two\nthree');
  });

  it('allows an empty bio', () => {
    expect(bioSchema.parse('   ')).toBe('');
  });

  it('enforces the maximum length after trimming', () => {
    expect(bioSchema.safeParse(` ${'b'.repeat(BIO_MAX_LENGTH)} `).success).toBe(true);
    expect(bioSchema.safeParse('b'.repeat(BIO_MAX_LENGTH + 1)).success).toBe(false);
  });

  it('rejects control characters other than newlines', () => {
    const result = bioSchema.safeParse('hello\u0007world');
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.message).toBe('bio.invalidChars');
  });
});

describe('updateProfileSchema', () => {
  it('accepts partial updates', () => {
    expect(updateProfileSchema.parse({ bio: 'Hi' })).toEqual({ bio: 'Hi' });
    expect(updateProfileSchema.parse({})).toEqual({});
  });

  it.each(['ojroBalance', 'ojro_balance', 'username', 'avatarConfig', 'userId'])(
    'rejects the server-owned field %s',
    (key) => {
      const result = updateProfileSchema.safeParse({ displayName: 'Ok', [key]: 999_999 });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(fieldErrorsFromZod(result.error)).toEqual({ [key]: 'field.unknown' });
      }
    },
  );
});
