import type { Language } from '@deadair/shared';
import { useCallback, useEffect } from 'react';
import { ApiError } from '../lib/api';
import { useAuthStore } from '../stores/auth';
import { useSettingsStore } from '../stores/settings';
import { en, type MessageKey, type Messages } from './en';
import { sq } from './sq';

export type { MessageKey } from './en';

const dictionaries: Record<Language, Messages> = { en, sq };

export type TranslateVars = Record<string, string | number>;

export function translate(language: Language, key: MessageKey, vars?: TranslateVars): string {
  const template = dictionaries[language][key] ?? en[key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

export function isMessageKey(key: string): key is MessageKey {
  return key in en;
}

/** Translates a validation message key from the API or shared schemas. */
export function validationKey(message: string | undefined): MessageKey | undefined {
  if (!message) return undefined;
  const key = `validation.${message}`;
  return isMessageKey(key) ? key : 'validation.field.invalid';
}

export function useLanguage(): Language {
  return useSettingsStore((state) => state.language);
}

/** Returns a translate function bound to the current UI language and to the kind of server. */
export function useT() {
  const language = useLanguage();
  const invite = useAuthStore((state) => state.invite);
  return useCallback(
    (key: MessageKey, vars?: TranslateVars) => {
      const own = `invited.${key}`;
      return translate(language, invite && isMessageKey(own) ? own : key, vars);
    },
    [language, invite],
  );
}

/** A user-facing message for any error thrown by the API client. */
export function useErrorMessage() {
  const t = useT();
  return useCallback(
    (error: unknown): string => {
      if (error instanceof ApiError) {
        const key = `error.${error.code}`;
        if (isMessageKey(key)) return t(key, { seconds: error.retryAfterSeconds ?? 60 });
      }
      return t('error.INTERNAL_ERROR');
    },
    [t],
  );
}

/** Keeps <html lang> in sync with the UI language. */
export function useDocumentLanguage() {
  const language = useLanguage();
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
}
