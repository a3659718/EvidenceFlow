import { describe, expect, it } from 'vitest';

import {
  defaultLocale,
  isLocale,
  locales,
  localeLabels,
  parseLocale,
} from '@/shared/i18n/config';

describe('i18n config', () => {
  it('has a label for every supported locale', () => {
    for (const locale of locales) {
      expect(localeLabels[locale]).toBeTruthy();
    }
  });

  it('treats the default locale as supported', () => {
    expect(isLocale(defaultLocale)).toBe(true);
  });

  it.each([
    ['zh-Hant', true],
    ['en', true],
    ['de', false],
    ['zh', false],
    ['EN', false],
    ['', false],
  ])('isLocale(%j) === %j', (value, expected) => {
    expect(isLocale(value)).toBe(expected);
  });

  it.each([undefined, null, 42, {}, [], 'nope', '../../etc/passwd'])(
    'parseLocale falls back to the default for untrusted input: %j',
    (value) => {
      expect(parseLocale(value)).toBe(defaultLocale);
    },
  );

  it('keeps a valid locale as-is', () => {
    expect(parseLocale('en')).toBe('en');
  });
});
