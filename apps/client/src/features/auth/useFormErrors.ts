import { fieldErrorsFromZod } from '@deadair/shared';
import { useCallback, useState } from 'react';
import type { z } from 'zod';
import { useErrorMessage, useT, validationKey } from '../../i18n';
import { isApiError } from '../../lib/api';

/**
 * Field-level messages (validation keys from the shared schemas or the API) plus one
 * form-level error, with helpers to translate them.
 */
export function useFormErrors<F extends string>() {
  const t = useT();
  const errorMessage = useErrorMessage();
  const [fields, setFields] = useState<Partial<Record<F, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const fieldError = useCallback(
    (field: F): string | undefined => {
      const key = validationKey(fields[field]);
      return key ? t(key) : undefined;
    },
    [fields, t],
  );

  const clearField = useCallback((field: F) => {
    setFields((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }, []);

  const fromZod = useCallback((error: z.ZodError) => {
    setFields(fieldErrorsFromZod(error) as Partial<Record<F, string>>);
  }, []);

  /** Shows an API error: field messages when present, otherwise a form message. */
  const fromApi = useCallback(
    (error: unknown) => {
      if (isApiError(error) && Object.keys(error.fields).length > 0) {
        setFields(error.fields as Partial<Record<F, string>>);
        setFormError(error.code === 'VALIDATION_ERROR' ? null : errorMessage(error));
        return;
      }
      setFormError(errorMessage(error));
    },
    [errorMessage],
  );

  const reset = useCallback(() => {
    setFields({});
    setFormError(null);
  }, []);

  return { fields, fieldError, clearField, fromZod, fromApi, formError, setFormError, reset };
}
