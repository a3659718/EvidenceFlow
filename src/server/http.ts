import 'server-only';

import { headers } from 'next/headers';

import { isAppError } from '@/server/errors';

/**
 * The HTTP edge for route handlers.
 *
 * Server actions get Next's own Origin check for free; **route handlers do
 * not**. Anything that changes state through a route handler has to do that
 * check itself, or it is a CSRF hole wearing an API's clothes
 * (docs/SECURITY.md T11).
 */

export interface ErrorBody {
  error: { code: string; message: string };
}

/**
 * Rejects a state-changing request that did not come from this site.
 *
 * `Origin` is set by the browser on every cross-origin request and on all
 * POSTs, and a page cannot forge it. A request with no Origin at all is
 * refused rather than waved through: browsers send it for the cases that
 * matter here, so its absence means the caller is not one.
 */
export async function assertSameOrigin(): Promise<void> {
  const headerList = await headers();
  const origin = headerList.get('origin');
  const host = headerList.get('host');

  if (!origin || !host) {
    throw new CsrfError('Missing Origin or Host header.');
  }

  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new CsrfError('Malformed Origin header.');
  }

  if (originHost !== host) {
    throw new CsrfError('Cross-origin request refused.');
  }
}

export class CsrfError extends Error {
  readonly status = 403;
}

/**
 * Turns a thrown error into a response.
 *
 * Only the code travels, plus a message the application itself wrote. An
 * unexpected error becomes a bare 500: whatever a stack trace or a database
 * message would reveal, it is not for the caller (docs/SECURITY.md T16).
 */
export function errorResponse(error: unknown): Response {
  if (error instanceof CsrfError) {
    return json({ error: { code: 'FORBIDDEN', message: 'Cross-origin request refused.' } }, 403);
  }

  if (isAppError(error)) {
    return json({ error: { code: error.code, message: error.message } }, error.status);
  }

  console.error('Unhandled error in a route handler.', error);
  return json({ error: { code: 'INTERNAL', message: 'Something went wrong.' } }, 500);
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      // These responses are per-user and per-request; nothing may keep them.
      'cache-control': 'no-store',
    },
  });
}
