import 'server-only';

import { notFound } from 'next/navigation';

import { isAppError } from '@/server/errors';

/**
 * Turns a NOT_FOUND AppError into Next.js's not-found page and lets anything
 * else through. Pages use this so that an unreadable record and a missing one
 * are indistinguishable to the caller (docs/SECURITY.md T5).
 */
export async function orNotFound<T>(load: Promise<T>): Promise<T> {
  try {
    return await load;
  } catch (error) {
    if (isAppError(error) && error.code === 'NOT_FOUND') notFound();
    throw error;
  }
}
