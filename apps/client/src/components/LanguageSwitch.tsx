import { LANGUAGES, type Language } from '@deadair/shared';
import { useState } from 'react';
import { useLanguage, useT } from '../i18n';
import { useSettingsStore } from '../stores/settings';

const LABELS: Record<Language, string> = { en: 'EN', sq: 'SQ' };
const NAMES: Record<Language, string> = { en: 'English', sq: 'Shqip' };

/**
 * EN / SQ switch. Before sign-in the choice is stored locally; once settings are
 * loaded for a signed-in user it is saved to their account.
 */
export function LanguageSwitch() {
  const t = useT();
  const language = useLanguage();
  const hasServerSettings = useSettingsStore((state) => state.settings !== null);
  const save = useSettingsStore((state) => state.save);
  const setLocal = useSettingsStore((state) => state.setLocalLanguage);
  const [saving, setSaving] = useState(false);

  async function choose(next: Language) {
    if (next === language) return;
    if (!hasServerSettings) {
      setLocal(next);
      return;
    }
    setSaving(true);
    try {
      await save({ language: next });
    } catch {
      setLocal(next);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="segmented" role="radiogroup" aria-label={t('common.language')}>
      {LANGUAGES.map((option) => (
        <label key={option} className="segmented__option" title={NAMES[option]}>
          <input
            type="radio"
            name="ui-language"
            value={option}
            checked={language === option}
            disabled={saving}
            onChange={() => void choose(option)}
          />
          <span style={{ padding: '6px 12px' }}>{LABELS[option]}</span>
        </label>
      ))}
    </div>
  );
}
