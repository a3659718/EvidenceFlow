/** Supported locales. Add new locales here and provide a matching messages file. */
export const locales = ['zh-Hant', 'en'] as const;

export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = 'zh-Hant';

/** Cookie that stores the user's locale choice (no URL prefix routing). */
export const LOCALE_COOKIE = 'EF_LOCALE';

/** One year, in seconds. */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export const localeLabels: Record<Locale, string> = {
  'zh-Hant': '繁體中文',
  en: 'English',
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (locales as readonly string[]).includes(value);
}

/** Narrow an untrusted value (cookie, header) to a supported locale. */
export function parseLocale(value: unknown): Locale {
  return isLocale(value) ? value : defaultLocale;
}
