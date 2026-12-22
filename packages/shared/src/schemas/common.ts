import { z } from 'zod';
import type { ValidationMessage } from '../messages.js';

/**
 * A string schema whose type error says "required" when the value is missing and
 * `invalid` when it is present but not a string.
 */
export function stringField(required: ValidationMessage, invalid: ValidationMessage) {
  return z.string({ error: (issue) => (issue.input === undefined ? required : invalid) });
}

/**
 * Control characters plus Unicode bidirectional overrides/isolates, which can be used
 * to make text render differently from how it is stored (spoofing).
 */
const FORBIDDEN_TEXT_CHARS = /[\p{Cc}‪-‮⁦-⁩]/u;

export function hasForbiddenChars(value: string, { allowNewlines = false } = {}): boolean {
  return FORBIDDEN_TEXT_CHARS.test(allowNewlines ? value.replaceAll('\n', '') : value);
}
