import { create } from 'zustand';

import { en, type TranslationKey } from './en';
import { SUPPORTED_LOCALES, type Locale } from './types';
import { vi } from './vi';

const STORAGE_KEY = 'ferro-board.locale';

const DICTIONARIES: Record<Locale, Record<TranslationKey, string>> = {
  en,
  vi,
};

function readInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'en';
  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (stored === 'vi' || stored === 'en') return stored;
  return navigator.language.toLowerCase().startsWith('vi') ? 'vi' : 'en';
}

export function translate(
  locale: Locale,
  key: TranslationKey,
  vars?: Record<string, string | number>,
): string {
  const dict = DICTIONARIES[locale] ?? en;
  let text = dict[key] ?? en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

function applyHtmlLocale(locale: Locale) {
  if (typeof document === 'undefined') return;
  const meta = SUPPORTED_LOCALES.find((l) => l.code === locale);
  document.documentElement.lang = locale;
  document.documentElement.dir = meta?.dir ?? 'ltr';
}

interface LocaleStore {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  /** Internal sync helper used by useSettingsStore to avoid write loops. */
  syncLocale: (locale: Locale) => void;
}

export const useLocaleStore = create<LocaleStore>((set) => {
  const initial = readInitialLocale();
  applyHtmlLocale(initial);
  return {
    locale: initial,
    syncLocale: (locale) => {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_KEY, locale);
      }
      applyHtmlLocale(locale);
      set({ locale });
    },
    setLocale: (locale) => {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_KEY, locale);
      }
      applyHtmlLocale(locale);
      set({ locale });
    },
  };
});

export function useT() {
  const locale = useLocaleStore((s) => s.locale);
  return (key: TranslationKey, vars?: Record<string, string | number>) =>
    translate(locale, key, vars);
}

export { SUPPORTED_LOCALES, type Locale, type TranslationKey };
