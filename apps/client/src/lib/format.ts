import type { Language } from '@deadair/shared';

const locales: Record<Language, string> = { en: 'en-GB', sq: 'sq-AL' };

export function formatDate(iso: string, language: Language): string {
  return new Intl.DateTimeFormat(locales[language], { dateStyle: 'long' }).format(new Date(iso));
}
