import { fieldErrorsFromZod } from '@deadair/shared';
import type { z } from 'zod';
import { AppError } from '../errors.js';

/** Validates a request body with a shared zod schema; throws a 400 VALIDATION_ERROR. */
export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Some fields are invalid.', {
      fields: fieldErrorsFromZod(result.error),
    });
  }
  return result.data;
}
