import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { en } from './en';
import { ko } from './ko';
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  type I18nContextValue,
  type Locale,
  type TranslateFn,
  type TranslationDictionary,
  type TranslationParams,
} from './types';

export * from './types';
export { ko } from './ko';
export { en } from './en';

/** LocalStorage key used to persist the active UI locale. */
export const LOCALE_STORAGE_KEY = 'colorlink:locale';

const DICTIONARIES: Readonly<Record<Locale, TranslationDictionary>> = {
  ko,
  en,
};

const PLACEHOLDER_REGEX = /\{([a-zA-Z0-9_]+)\}/g;

/** Type guard verifying that a value is a supported locale (`'ko'` or `'en'`). */
export function isLocale(value: unknown): value is Locale {
  return value === 'ko' || value === 'en';
}

/** Safely reads the persisted locale from localStorage, falling back to `'ko'`. */
export function readStoredLocale(
  storage?: Pick<Storage, 'getItem'> | null,
): Locale {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? safeGetWindowStorage()
        : null;
  if (!target) {
    return DEFAULT_LOCALE;
  }
  try {
    const raw = target.getItem(LOCALE_STORAGE_KEY);
    return isLocale(raw) ? raw : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

/** Safely persists the active locale to localStorage without throwing on restricted environments. */
export function writeStoredLocale(
  locale: Locale,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? safeGetWindowStorage()
        : null;
  if (!target) {
    return;
  }
  try {
    target.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage quota or security errors in restricted browsing modes.
  }
}

function safeGetWindowStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Returns the dictionary for the requested locale, defaulting to Korean. */
export function getDictionary(locale: Locale = DEFAULT_LOCALE): TranslationDictionary {
  return isLocale(locale) ? DICTIONARIES[locale] : DICTIONARIES[DEFAULT_LOCALE];
}

/**
 * Creates a pure translator function for the given locale with single-pass `{param}` interpolation.
 * Falls back safely to the default locale dictionary and finally to the raw key string.
 */
export function createTranslator(locale: Locale = DEFAULT_LOCALE): TranslateFn {
  const dict = getDictionary(locale);
  const fallbackDict = DICTIONARIES[DEFAULT_LOCALE];

  return (key, params?: TranslationParams): string => {
    const keyStr = String(key);
    let template: string;

    if (Object.prototype.hasOwnProperty.call(dict, keyStr)) {
      template = dict[keyStr as keyof TranslationDictionary];
    } else if (Object.prototype.hasOwnProperty.call(fallbackDict, keyStr)) {
      template = fallbackDict[keyStr as keyof TranslationDictionary];
    } else {
      template = keyStr;
    }

    if (!params) {
      return template;
    }

    return template.replace(PLACEHOLDER_REGEX, (match, token: string) => {
      if (!Object.prototype.hasOwnProperty.call(params, token)) {
        return match;
      }
      const value = params[token];
      if (value === undefined || value === null) {
        return match;
      }
      return String(value);
    });
  };
}

const I18nContext = createContext<I18nContextValue | null>(null);

export interface I18nProviderProps {
  children: ReactNode;
  /** Optional explicit starting locale (takes precedence over persisted storage). */
  initialLocale?: Locale;
}

interface LocaleState {
  locale: Locale;
  revision: number;
}

/** React provider managing KO/EN locale state, safe localStorage persistence, and `<html lang>` sync. */
export function I18nProvider({ children, initialLocale }: I18nProviderProps) {
  const [localeState, setLocaleState] = useState<LocaleState>(() => ({
    locale:
      initialLocale !== undefined && isLocale(initialLocale)
        ? initialLocale
        : readStoredLocale(),
    revision: 0,
  }));
  const { locale, revision } = localeState;

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
    if (revision > 0) {
      writeStoredLocale(locale);
    }
  }, [locale, revision]);

  const setLocale = useCallback((next: Locale) => {
    if (!isLocale(next)) {
      return;
    }
    setLocaleState((prev) => ({
      locale: next,
      revision: prev.revision + 1,
    }));
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => ({
      locale: prev.locale === 'ko' ? 'en' : 'ko',
      revision: prev.revision + 1,
    }));
  }, []);

  const t = useMemo(() => createTranslator(locale), [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      toggleLocale,
      t,
    }),
    [locale, setLocale, toggleLocale, t],
  );

  return createElement(I18nContext.Provider, { value }, children);
}

/** Consumes the active i18n context. Must be used inside `<I18nProvider>`. */
export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (ctx === null) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}

export { DEFAULT_LOCALE, SUPPORTED_LOCALES };
