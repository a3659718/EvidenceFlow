'use server';

import { cookies } from 'next/headers';

import {
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  isLocale,
  type Locale,
} from './config';

/**
 * Persist the user's locale choice.
 *
 * The value is validated server-side: an unsupported locale is rejected rather
 * than written through to the cookie.
 */
export async function setLocale(locale: Locale): Promise<void> {
  if (!isLocale(locale)) {
    throw new Error('Unsupported locale');
  }

  const cookieStore = await cookies();
  cookieStore.set(LOCALE_COOKIE, locale, {
    path: '/',
    maxAge: LOCALE_COOKIE_MAX_AGE,
    sameSite: 'lax',
    httpOnly: false, // read by the client only to highlight the active locale
    secure: process.env.NODE_ENV === 'production',
  });
}
