import {
  DEFAULT_SETTINGS,
  LANGUAGES,
  type Language,
  type Settings,
  type UpdateSettingsInput,
} from '@deadair/shared';
import { create } from 'zustand';
import { api } from '../lib/api';

const LANGUAGE_KEY = 'deadair.language';

function initialLanguage(): Language {
  try {
    const stored = localStorage.getItem(LANGUAGE_KEY);
    if (stored && (LANGUAGES as readonly string[]).includes(stored)) return stored as Language;
  } catch {
    // localStorage can be unavailable (privacy mode); fall through.
  }
  return typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('sq')
    ? 'sq'
    : 'en';
}

function rememberLanguage(language: Language) {
  try {
    localStorage.setItem(LANGUAGE_KEY, language);
  } catch {
    // ignore
  }
}

interface SettingsState {
  /** Settings saved on the server, once loaded for the signed-in user. */
  settings: Settings | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
  /** UI language: the saved setting when signed in, otherwise a local preference. */
  language: Language;
  load: () => Promise<void>;
  save: (changes: UpdateSettingsInput) => Promise<Settings>;
  /** Changes the language before sign-in (stored locally only). */
  setLocalLanguage: (language: Language) => void;
  reset: () => void;
}

export const useSettingsStore = create<SettingsState>()((set, get) => ({
  settings: null,
  status: 'idle',
  language: initialLanguage(),

  load: async () => {
    set({ status: 'loading' });
    try {
      const settings = await api.getSettings();
      rememberLanguage(settings.language);
      set({ settings, status: 'ready', language: settings.language });
    } catch {
      set({ status: 'error' });
    }
  },

  save: async (changes) => {
    const settings = await api.updateSettings(changes);
    rememberLanguage(settings.language);
    set({ settings, status: 'ready', language: settings.language });
    return settings;
  },

  setLocalLanguage: (language) => {
    rememberLanguage(language);
    set({ language });
  },

  reset: () => set({ settings: null, status: 'idle', language: get().language }),
}));

/** Effective settings: the saved ones, or defaults while they load. */
export function useEffectiveSettings(): Settings {
  const settings = useSettingsStore((state) => state.settings);
  const language = useSettingsStore((state) => state.language);
  return settings ?? { ...DEFAULT_SETTINGS, language };
}
