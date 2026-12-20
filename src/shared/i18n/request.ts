import { cookies } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';

import { LOCALE_COOKIE, parseLocale } from './config';

/**
 * next-intl request configuration (no i18n routing).
 *
 * The locale comes from a cookie rather than a URL segment: EvidenceFlow is an
 * authenticated workspace app, so locale is a user preference, not a route.
 */
export default getRequestConfig(async () => {
  const cookieStore = await cookies();
  const locale = parseLocale(cookieStore.get(LOCALE_COOKIE)?.value);

  return {
    locale,
    messages: (await import(`./messages/${locale}.json`)).default,
  };
});
