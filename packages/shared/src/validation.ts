import type { z } from 'zod';
import { isValidationMessage, type ValidationMessage } from './messages.js';

export type FieldErrors = Record<string, ValidationMessage>;

/**
 * Reduces a zod error to one message key per field (the first issue wins, which is the
 * most basic rule, e.g. "required" before "too short"). Unknown keys from strict
 * objects are reported as `field.unknown`; anything unexpected becomes `field.invalid`.
 * Issues without a path (whole-object problems) are reported under `_`.
 */
export function fieldErrorsFromZod(error: z.ZodError): FieldErrors {
  const fields: FieldErrors = {};
  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) {
        const path = [...issue.path, key].map(String).join('.');
        fields[path] ??= 'field.unknown';
      }
      continue;
    }
    const path = issue.path.length > 0 ? issue.path.map(String).join('.') : '_';
    fields[path] ??= isValidationMessage(issue.message) ? issue.message : 'field.invalid';
  }
  return fields;
}
