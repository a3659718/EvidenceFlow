import 'server-only';

import { cookies } from 'next/headers';

import { secureCookies } from '@/server/env';

/**
 * The unlock cookie.
 *
 * One cookie per project, so that unlocking A never carries any authority over
 * B and locking A cannot disturb an open session on B. The value is the raw
 * unlock token; the server stores only its hash.
 *
 * Attributes, and why:
 *  - httpOnly: script cannot read it, so an XSS that gets as far as running
 *    still cannot copy the unlock out of the page (docs/SECURITY.md T10).
 *  - sameSite 'strict': the cookie is not sent on a cross-site navigation, so
 *    following a link from mail or chat lands on the locked screen and the
 *    password is asked for again. That is a deliberate trade — see
 *    docs/KNOWN_ISSUES.md K13 — on the grounds that an unlock is a capability,
 *    not a convenience.
 *  - secure outside development: localhost is served over http.
 *  - path '/': every route of the app needs to present it, including the
 *    project page itself.
 */
const PREFIX = 'ef_unlock_';

export function unlockCookieName(projectId: string): string {
  return `${PREFIX}${projectId}`;
}

/** Every unlock token this request presents, for any project. */
export async function readUnlockTokens(): Promise<string[]> {
  const jar = await cookies();

  return jar
    .getAll()
    .filter((cookie) => cookie.name.startsWith(PREFIX) && cookie.value.length > 0)
    .map((cookie) => cookie.value);
}

export async function readUnlockToken(projectId: string): Promise<string | null> {
  const jar = await cookies();
  return jar.get(unlockCookieName(projectId))?.value ?? null;
}

export async function setUnlockCookie(
  projectId: string,
  token: string,
  ttlMinutes: number,
): Promise<void> {
  const jar = await cookies();

  jar.set(unlockCookieName(projectId), token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: secureCookies(),
    path: '/',
    maxAge: ttlMinutes * 60,
  });
}

export async function clearUnlockCookie(projectId: string): Promise<void> {
  const jar = await cookies();

  // Overwritten with an empty value and a zero lifetime rather than only
  // deleted, so a cached copy cannot be the one the browser keeps.
  jar.set(unlockCookieName(projectId), '', {
    httpOnly: true,
    sameSite: 'strict',
    secure: secureCookies(),
    path: '/',
    maxAge: 0,
  });
}
