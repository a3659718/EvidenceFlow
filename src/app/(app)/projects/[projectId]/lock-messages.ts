'use client';

import { useTranslations } from 'next-intl';

import type { LockFormState } from './lock-actions';

/**
 * Turns a lock action's result into wording.
 *
 * Shared by every lock form so that a new error key has one place to be
 * handled, and so that an unrecognised key falls back to a generic message
 * rather than being printed raw — a server message must never reach the page
 * verbatim (docs/SECURITY.md T16).
 */
const KNOWN = [
  'passwordWrong',
  'currentPasswordWrong',
  'passwordTooShort',
  'passwordMismatch',
  'passwordUnchanged',
  'passwordSameAsProjectName',
  'tooLong',
  'required',
  'unlockTemporarilyBlocked',
] as const;

type KnownKey = (typeof KNOWN)[number];

function isKnown(key: string): key is KnownKey {
  return (KNOWN as readonly string[]).includes(key);
}

export function useLockMessage(state: LockFormState): string | null {
  const t = useTranslations('lock');

  if (state.errorKey) {
    // `unlockRateLimited:<minutes>` — the wait is part of the key so the
    // service does not have to format a sentence.
    const [key, detail] = state.errorKey.split(':');

    if (key === 'unlockRateLimited') {
      return t('errors.unlockRateLimited', { minutes: Number(detail) || 15 });
    }

    return isKnown(state.errorKey)
      ? t(`errors.${state.errorKey}`)
      : t('errors.generic');
  }

  if (state.error === 'PROJECT_LOCKED') return t('errors.projectLocked');
  if (state.error === 'FORBIDDEN') return t('errors.ownerOnly');
  if (state.error) return t('errors.generic');

  return null;
}
