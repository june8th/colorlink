import { createElement, StrictMode, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  KNOWN_BOARD_IDS,
  PLACEMENT_ERROR_MESSAGE_KEYS,
  PROOF_ERROR_MESSAGE_KEYS,
} from '../../../src/engine';
import {
  createTranslator,
  DEFAULT_LOCALE,
  en,
  I18nProvider,
  ko,
  LOCALE_STORAGE_KEY,
  readStoredLocale,
  SUPPORTED_LOCALES,
  useI18n,
  writeStoredLocale,
  type Locale,
} from '../../../src/i18n';

const PLACEHOLDER_PATTERN = /\{([a-zA-Z0-9_]+)\}/g;

function extractPlaceholders(value: string): string[] {
  const found = new Set<string>();
  for (const match of value.matchAll(PLACEHOLDER_PATTERN)) {
    found.add(match[1]);
  }
  return [...found].sort();
}

describe('i18n dictionaries (KO & EN)', () => {
  it('defines exact 100% key parity across ko and en with all 205 keys', () => {
    const koKeys = Object.keys(ko).sort();
    const enKeys = Object.keys(en).sort();

    expect(koKeys).toEqual(enKeys);
    expect(koKeys).toHaveLength(205);
    expect(DEFAULT_LOCALE).toBe('ko');
    expect(SUPPORTED_LOCALES).toEqual(['ko', 'en']);
  });

  it('contains non-empty trimmed strings for every key in both locales', () => {
    for (const [key, value] of Object.entries(ko)) {
      expect(typeof value, `ko[${key}]`).toBe('string');
      expect(value.trim().length, `ko[${key}] empty`).toBeGreaterThan(0);
    }
    for (const [key, value] of Object.entries(en)) {
      expect(typeof value, `en[${key}]`).toBe('string');
      expect(value.trim().length, `en[${key}] empty`).toBeGreaterThan(0);
    }
  });

  it('maintains exact {param} placeholder parity between ko and en for every key', () => {
    for (const key of Object.keys(ko) as Array<keyof typeof ko>) {
      const koTokens = extractPlaceholders(ko[key]);
      const enTokens = extractPlaceholders(en[key]);
      expect(koTokens, `placeholder mismatch on ${key}`).toEqual(enTokens);
    }
  });

  it('keeps placement error, proof error, and proof status strings placeholder-free', () => {
    const selfContainedKeys = [
      ...Object.values(PLACEMENT_ERROR_MESSAGE_KEYS),
      ...Object.values(PROOF_ERROR_MESSAGE_KEYS),
      'proof.bannerDesc',
      'proof.statusValid',
      'proof.statusTooShort',
      'proof.statusUnpaired',
      'proof.statusNotConnected',
    ] as const;

    for (const key of selfContainedKeys) {
      expect(ko[key]).toBeTruthy();
      expect(en[key]).toBeTruthy();
      expect(extractPlaceholders(ko[key]), `ko[${key}]`).toEqual([]);
      expect(extractPlaceholders(en[key]), `en[${key}]`).toEqual([]);
    }
  });

  it('includes accurate names and descriptions for all 15 boards', () => {
    expect(KNOWN_BOARD_IDS).toHaveLength(15);
    for (const boardId of KNOWN_BOARD_IDS) {
      const nameKey = `board.${boardId}.name` as keyof typeof ko;
      const descKey = `board.${boardId}.desc` as keyof typeof ko;
      expect(ko[nameKey].trim().length).toBeGreaterThan(0);
      expect(ko[descKey].trim().length).toBeGreaterThan(0);
      expect(en[nameKey].trim().length).toBeGreaterThan(0);
      expect(en[descKey].trim().length).toBeGreaterThan(0);
    }
  });

  it('documents Unlimited default, Web Fast (90s / 2m 30s), and Official Broadcast (3m / 5m) timer labels', () => {
    expect(ko['lobby.timerUnlimited']).toContain('무제한');
    expect(en['lobby.timerUnlimited']).toContain('Unlimited');
    expect(ko['lobby.timerFastDesc']).toContain('90초');
    expect(ko['lobby.timerFastDesc']).toContain('2분 30초');
    expect(en['lobby.timerFastDesc']).toContain('90s');
    expect(en['lobby.timerFastDesc']).toContain('2m 30s');
    expect(ko['lobby.timerOfficialDesc']).toContain('3분');
    expect(ko['lobby.timerOfficialDesc']).toContain('5분');
    expect(en['lobby.timerOfficialDesc']).toContain('3m');
    expect(en['lobby.timerOfficialDesc']).toContain('5m');
  });
});

describe('createTranslator', () => {
  it('translates Korean and English keys and substitutes string and numeric params including 0 and empty string', () => {
    const tKo = createTranslator('ko');
    const tEn = createTranslator('en');

    expect(tKo('app.title')).toBe('컬러 링크');
    expect(tEn('app.title')).toBe('Color Link');

    expect(tEn('hud.roundOf', { round: 2, max: 5 })).toBe('Round 2 / 5');
    expect(tKo('hud.roundOf', { round: 2, max: 5 })).toBe('라운드 2 / 5');
    expect(tEn('hud.emptyCells', { count: 0 })).toBe('Empty 0');
    expect(tEn('player.turnOf', { player: '' })).toBe("'s Turn");
  });

  it('preserves missing placeholders, unknown keys, and ignores prototype properties safely', () => {
    const tEn = createTranslator('en');

    expect(tEn('hud.roundOf', { round: 1 })).toBe('Round 1 / {max}');
    expect(tEn('unknown.dynamic.key')).toBe('unknown.dynamic.key');
    expect(tEn('toString')).toBe('toString');
    expect(tEn('constructor')).toBe('constructor');
    expect(tEn('hud.round', { toString: 'bad' } as never)).toBe('Round {round}');
  });

  it('performs single-pass non-recursive interpolation', () => {
    const tEn = createTranslator('en');
    expect(tEn('log.turnPlaced', { player: '{moves}', moves: 'A(1,1)' })).toBe(
      '{moves} placed A(1,1)',
    );
  });

  it('falls back safely to Korean when given an invalid runtime locale', () => {
    const tFallback = createTranslator('fr' as Locale);
    expect(tFallback('app.title')).toBe(ko['app.title']);
  });
});

describe('I18nProvider, useI18n, and localStorage persistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  function makeWrapper(initialLocale?: Locale) {
    return function Wrapper({ children }: { children: ReactNode }) {
      return createElement(I18nProvider, { initialLocale, children });
    };
  }

  it('defaults to Korean (ko), syncs document.documentElement.lang, and switches instantly between ko and en', () => {
    const { result } = renderHook(() => useI18n(), {
      wrapper: makeWrapper(),
    });

    expect(result.current.locale).toBe('ko');
    expect(result.current.t('app.title')).toBe('컬러 링크');
    expect(document.documentElement.lang).toBe('ko');

    act(() => {
      result.current.toggleLocale();
    });

    expect(result.current.locale).toBe('en');
    expect(result.current.t('app.title')).toBe('Color Link');
    expect(document.documentElement.lang).toBe('en');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');

    act(() => {
      result.current.setLocale('ko');
    });

    expect(result.current.locale).toBe('ko');
    expect(document.documentElement.lang).toBe('ko');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('ko');
  });

  it('hydrates a valid persisted locale and falls back to ko on invalid stored values', () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'en');
    const { result, unmount } = renderHook(() => useI18n(), {
      wrapper: makeWrapper(),
    });
    expect(result.current.locale).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    unmount();

    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'invalid-locale');
    const second = renderHook(() => useI18n(), {
      wrapper: makeWrapper(),
    });
    expect(second.result.current.locale).toBe('ko');
  });

  it('supports initialLocale override without clobbering existing storage', () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'ko');
    const { result } = renderHook(() => useI18n(), {
      wrapper: makeWrapper('en'),
    });
    expect(result.current.locale).toBe('en');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('ko');
  });

  it('survives throwing localStorage getItem and setItem gracefully', () => {
    const throwingStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };

    expect(readStoredLocale(throwingStorage)).toBe('ko');
    expect(() => writeStoredLocale('en', throwingStorage)).not.toThrow();

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    const { result } = renderHook(() => useI18n(), {
      wrapper: makeWrapper(),
    });
    expect(result.current.locale).toBe('ko');
    expect(() => {
      act(() => {
        result.current.toggleLocale();
      });
    }).not.toThrow();
    expect(result.current.locale).toBe('en');
  });

  it('flips locale accurately when toggleLocale() is called twice synchronously in one React batch', () => {
    const { result } = renderHook(() => useI18n(), {
      wrapper: makeWrapper('ko'),
    });

    expect(result.current.locale).toBe('ko');

    act(() => {
      result.current.toggleLocale();
      result.current.toggleLocale();
    });

    expect(result.current.locale).toBe('ko');
    expect(document.documentElement.lang).toBe('ko');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('ko');
  });

  it('keeps locale, document lang, and localStorage synchronized across mixed synchronous batches', () => {
    const { result: first } = renderHook(() => useI18n(), {
      wrapper: makeWrapper('ko'),
    });

    act(() => {
      first.current.toggleLocale();
      first.current.toggleLocale();
      first.current.setLocale('en');
    });

    expect(first.current.locale).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');

    window.localStorage.clear();

    const { result: second } = renderHook(() => useI18n(), {
      wrapper: makeWrapper('ko'),
    });

    act(() => {
      second.current.setLocale('en');
      second.current.toggleLocale();
      second.current.setLocale('en');
    });

    expect(second.current.locale).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
  });

  it('remains pure and synchronized under React StrictMode for mixed batches and double toggleLocale', () => {
    function makeStrictWrapper(initialLocale?: Locale) {
      return function StrictWrapper({ children }: { children: ReactNode }) {
        return createElement(
          StrictMode,
          null,
          createElement(I18nProvider, { initialLocale, children }),
        );
      };
    }

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    const { result: mixed, unmount: unmountMixed } = renderHook(() => useI18n(), {
      wrapper: makeStrictWrapper('ko'),
    });

    expect(setItemSpy).not.toHaveBeenCalled();

    act(() => {
      mixed.current.toggleLocale();
      mixed.current.setLocale('ko');
    });

    expect(mixed.current.locale).toBe('ko');
    expect(document.documentElement.lang).toBe('ko');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('ko');
    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(setItemSpy).toHaveBeenCalledWith(LOCALE_STORAGE_KEY, 'ko');
    unmountMixed();

    setItemSpy.mockClear();
    window.localStorage.clear();

    const { result: doubled } = renderHook(() => useI18n(), {
      wrapper: makeStrictWrapper('ko'),
    });

    expect(setItemSpy).not.toHaveBeenCalled();

    act(() => {
      doubled.current.toggleLocale();
      doubled.current.toggleLocale();
    });

    expect(doubled.current.locale).toBe('ko');
    expect(document.documentElement.lang).toBe('ko');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('ko');
    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(setItemSpy).toHaveBeenCalledWith(LOCALE_STORAGE_KEY, 'ko');
  });

  it('persists explicit setLocale calls even when selecting the current locale', () => {
    const { result } = renderHook(() => useI18n(), {
      wrapper: makeWrapper('ko'),
    });

    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull();

    act(() => {
      result.current.setLocale('ko');
    });

    expect(result.current.locale).toBe('ko');
    expect(document.documentElement.lang).toBe('ko');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('ko');
  });

  it('throws a descriptive error when useI18n is called outside I18nProvider', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useI18n())).toThrow(
      'useI18n must be used within an I18nProvider',
    );
    consoleSpy.mockRestore();
  });
});
