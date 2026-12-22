import { z } from 'zod';
import { BIO_MAX_LENGTH, DISPLAY_NAME_MAX_LENGTH } from '../constants.js';
import { hasForbiddenChars, stringField } from './common.js';

export const displayNameSchema = stringField('displayName.required', 'displayName.invalidChars')
  // Collapse runs of whitespace so "  Ana   Maria " becomes "Ana Maria".
  .overwrite((value) => value.replace(/\s+/g, ' '))
  .trim()
  .min(1, 'displayName.required')
  .max(DISPLAY_NAME_MAX_LENGTH, 'displayName.tooLong')
  .refine((value) => !hasForbiddenChars(value), 'displayName.invalidChars');

export const bioSchema = z
  .string({ error: 'bio.invalidChars' })
  // Normalize line endings and tabs before measuring.
  .overwrite((value) => value.replace(/\r\n?/g, '\n').replace(/\t/g, ' '))
  .trim()
  .max(BIO_MAX_LENGTH, 'bio.tooLong')
  .refine((value) => !hasForbiddenChars(value, { allowNewlines: true }), 'bio.invalidChars');

/**
 * PATCH /profiles/me. Strict: any other key (for example `ojroBalance`) is rejected,
 * so a client can never write currency or other server-owned fields.
 */
export const updateProfileSchema = z.strictObject({
  displayName: displayNameSchema.optional(),
  bio: bioSchema.optional(),
});

/** Free-form configuration for the future character customizer. */
export const avatarConfigSchema = z.record(z.string(), z.unknown());

export type UpdateProfileInput = z.input<typeof updateProfileSchema>;
export type AvatarConfig = z.infer<typeof avatarConfigSchema>;
