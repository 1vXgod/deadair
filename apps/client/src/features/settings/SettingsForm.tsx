import {
  GRAPHICS_QUALITIES,
  LANGUAGES,
  MOUSE_SENSITIVITY_MAX,
  MOUSE_SENSITIVITY_MIN,
  MOUSE_SENSITIVITY_STEP,
  type GraphicsQuality,
  type Language,
  type Settings,
} from '@deadair/shared';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '../../components/Button';
import { Alert, Spinner } from '../../components/Feedback';
import { useErrorMessage, useT } from '../../i18n';
import { useSettingsStore } from '../../stores/settings';
import { VoiceSettings } from './VoiceSettings';

/** The fields this form edits. */
type Editable = Pick<
  Settings,
  | 'graphicsQuality'
  | 'mouseSensitivity'
  | 'motionReduced'
  | 'language'
  | 'masterVolume'
  | 'musicVolume'
  | 'sfxVolume'
  | 'voiceVolume'
  | 'voiceOpenMic'
>;

const QUALITY_KEYS = {
  low: 'settings.quality.low',
  medium: 'settings.quality.medium',
  high: 'settings.quality.high',
} as const;
const VOLUMES = ['masterVolume', 'musicVolume', 'sfxVolume', 'voiceVolume'] as const;
const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', sq: 'Shqip' };

function pick(settings: Settings): Editable {
  return {
    graphicsQuality: settings.graphicsQuality,
    mouseSensitivity: settings.mouseSensitivity,
    motionReduced: settings.motionReduced,
    language: settings.language,
    masterVolume: settings.masterVolume,
    musicVolume: settings.musicVolume,
    sfxVolume: settings.sfxVolume,
    voiceVolume: settings.voiceVolume,
    voiceOpenMic: settings.voiceOpenMic,
  };
}

/** Settings editor used by the Settings page, the lobby and the pause menu. */
export function SettingsForm({
  compact = false,
  inRound = false,
  players,
}: {
  compact?: boolean;
  /** During a round there is only the radio: no open-mic switch. */
  inRound?: boolean;
  /** Inside a room: the volume of everyone else. */
  players?: ReactNode;
}) {
  const t = useT();
  const errorMessage = useErrorMessage();
  const id = useId();
  const saved = useSettingsStore((state) => state.settings);
  const status = useSettingsStore((state) => state.status);
  const load = useSettingsStore((state) => state.load);
  const save = useSettingsStore((state) => state.save);
  // Local edits on top of the saved settings; null means "no edits yet".
  const [edits, setDraft] = useState<Editable | null>(null);
  const draft = edits ?? (saved ? pick(saved) : null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (status === 'idle') void load();
  }, [status, load]);

  if (!saved || !draft) {
    if (status === 'error') {
      return (
        <div style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
          <Alert tone="error">{t('settings.loadError')}</Alert>
          <Button onClick={() => void load()}>{t('common.retry')}</Button>
        </div>
      );
    }
    return <Spinner large label={t('common.loading')} />;
  }

  const dirty = (Object.keys(draft) as (keyof Editable)[]).some((key) => draft[key] !== saved[key]);

  function update<K extends keyof Editable>(key: K, value: Editable[K]) {
    setDraft((current) => {
      const base = current ?? (saved ? pick(saved) : null);
      return base ? { ...base, [key]: value } : base;
    });
    setResult(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setResult(null);
    try {
      await save(draft);
      setDraft(null);
      setResult({ tone: 'success', message: t('settings.saved') });
    } catch (error) {
      setResult({ tone: 'error', message: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="form"
      onSubmit={(event) => void handleSubmit(event)}
      style={{ gap: compact ? 4 : undefined }}
    >
      <fieldset className="settings-row" style={{ border: 0, margin: 0, padding: undefined }}>
        <legend className="settings-row__label" style={{ padding: 0, marginBottom: 8 }}>
          {t('settings.graphics')}
        </legend>
        <div className="segmented" role="radiogroup" aria-label={t('settings.graphics')}>
          {GRAPHICS_QUALITIES.map((quality: GraphicsQuality) => (
            <label key={quality} className="segmented__option">
              <input
                type="radio"
                name={`${id}-quality`}
                value={quality}
                checked={draft.graphicsQuality === quality}
                onChange={() => update('graphicsQuality', quality)}
              />
              <span>{t(QUALITY_KEYS[quality])}</span>
            </label>
          ))}
        </div>
        <p className="field__hint">{t('settings.graphicsHint')}</p>
      </fieldset>

      <div className="settings-row">
        <label className="settings-row__label" htmlFor={`${id}-sens`}>
          {t('settings.mouseSensitivity')}
        </label>
        <div className="range">
          <input
            id={`${id}-sens`}
            type="range"
            min={MOUSE_SENSITIVITY_MIN}
            max={MOUSE_SENSITIVITY_MAX}
            step={MOUSE_SENSITIVITY_STEP}
            value={draft.mouseSensitivity}
            onChange={(event) => update('mouseSensitivity', Number(event.target.value))}
          />
          <output htmlFor={`${id}-sens`}>{draft.mouseSensitivity.toFixed(2)}×</output>
        </div>
      </div>

      <fieldset className="settings-row settings-row--volumes" style={{ border: 0, margin: 0 }}>
        <legend className="settings-row__label" style={{ padding: 0, marginBottom: 8 }}>
          {t('settings.audio')}
        </legend>
        {VOLUMES.map((key) => (
          <div key={key} className="range">
            <label htmlFor={`${id}-${key}`}>{t(`settings.${key}`)}</label>
            <input
              id={`${id}-${key}`}
              type="range"
              min={0}
              max={100}
              step={1}
              value={draft[key]}
              onChange={(event) => update(key, Number(event.target.value))}
            />
            <output htmlFor={`${id}-${key}`}>{draft[key]}%</output>
          </div>
        ))}
      </fieldset>

      {!inRound && (
        <div className="settings-row">
          <label className="switch">
            <span style={{ display: 'grid', gap: 2 }}>
              <span className="settings-row__label">{t('settings.voiceOpenMic')}</span>
              <span className="field__hint">{t('settings.voiceOpenMicHint')}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={draft.voiceOpenMic}
              onChange={(event) => update('voiceOpenMic', event.target.checked)}
              data-testid="open-mic"
            />
          </label>
        </div>
      )}
      <VoiceSettings>{players}</VoiceSettings>

      <div className="settings-row">
        <label className="switch">
          <span style={{ display: 'grid', gap: 2 }}>
            <span className="settings-row__label">{t('settings.motionReduced')}</span>
            <span className="field__hint">{t('settings.motionReducedHint')}</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={draft.motionReduced}
            onChange={(event) => update('motionReduced', event.target.checked)}
          />
        </label>
      </div>

      <fieldset className="settings-row" style={{ border: 0, margin: 0 }}>
        <legend className="settings-row__label" style={{ padding: 0, marginBottom: 8 }}>
          {t('settings.language')}
        </legend>
        <div className="segmented" role="radiogroup" aria-label={t('settings.language')}>
          {LANGUAGES.map((language) => (
            <label key={language} className="segmented__option">
              <input
                type="radio"
                name={`${id}-language`}
                value={language}
                checked={draft.language === language}
                onChange={() => update('language', language)}
              />
              <span>{LANGUAGE_NAMES[language]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {result && <Alert tone={result.tone}>{result.message}</Alert>}
      <div className="form-actions">
        <Button type="submit" variant="primary" loading={saving} disabled={!dirty}>
          {saving ? t('common.saving') : t('common.save')}
        </Button>
        {dirty && !saving && (
          <span className="muted" style={{ fontSize: 14 }}>
            {t('settings.unsaved')}
          </span>
        )}
      </div>
    </form>
  );
}
