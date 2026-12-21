import 'server-only';

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { serverEnv } from '@/server/env';

/**
 * Unlock tokens.
 *
 * The cookie carries a random token; the database stores only its SHA-256
 * hash, and `app.presented_unlock_tokens()` hashes what a request presents
 * before comparing (migration 0015). A stolen database therefore yields no
 * usable unlock.
 *
 * SHA-256 is right here and Argon2 is not: the token is 256 bits of entropy
 * from a CSPRNG, so there is no guessable input to slow an attacker down over,
 * and the hash runs on every single query.
 */
const TOKEN_BYTES = 32;

export interface UnlockToken {
  /** Goes in the cookie. Never stored, never logged. */
  token: string;
  /** Goes in project_unlock_sessions.token_hash. */
  tokenHash: string;
}

export function createUnlockToken(): UnlockToken {
  const token = randomBytes(TOKEN_BYTES).toString('base64url');
  return { token, tokenHash: hashUnlockToken(token) };
}

export function hashUnlockToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Constant-time equality for two hex digests of the same length. */
export function hashesMatch(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Hashes a client address for the audit log.
 *
 * Returns null when no salt is configured, and that is the intended default:
 * the IPv4 space is small enough to enumerate, so an unsalted SHA-256 of an
 * address is reversible in seconds and would be personal data stored in the
 * clear while looking as though it were protected. Recording nothing is
 * honest; recording a hash that does not hide anything is not
 * (docs/SECURITY.md T17).
 */
export function hashClientAddress(address: string | null): string | null {
  const salt = serverEnv().EF_AUDIT_IP_SALT;
  if (!salt || !address) return null;

  const day = new Date().toISOString().slice(0, 10);

  return createHash('sha256').update(`${salt}:${day}:${address}`, 'utf8').digest('hex');
}
