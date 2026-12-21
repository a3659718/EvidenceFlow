import 'server-only';

import { hash, verify, type Algorithm, type Options } from '@node-rs/argon2';

/**
 * Project password hashing.
 *
 * Argon2id, with the parameters OWASP lists as its second recommended
 * configuration (19 MiB, two passes, one lane). They are written out rather
 * than left to the library's defaults so that a future default change cannot
 * quietly weaken every hash this deployment writes.
 *
 * The encoded hash records the parameters, so raising them later still
 * verifies existing passwords — `needsRehash` tells the caller when to
 * upgrade one on the next successful unlock.
 */
const PARAMS = {
  // Algorithm.Argon2id. The enum is an ambient const enum, which this project's
  // verbatimModuleSyntax forbids importing as a value, so the number is written
  // out; the hash string below is asserted to start with $argon2id$ in
  // tests/unit/password.test.ts, which is what actually pins it.
  algorithm: 2 as Algorithm,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const satisfies Options;

export const PASSWORD_MIN_LENGTH = 8;

/**
 * Argon2 reads the whole input, so an unbounded one is a cheap way to make the
 * server do expensive work. The limit is far above any real passphrase.
 */
export const PASSWORD_MAX_LENGTH = 1_024;

/**
 * Message keys, matching the ones the zod schemas in
 * @/shared/types/project-lock emit, so that a form has one mapping to make
 * rather than two.
 */
export type PasswordProblem =
  | 'passwordTooShort'
  | 'tooLong'
  | 'passwordSameAsProjectName';

/**
 * Checks a new password before it is hashed.
 *
 * Deliberately not a strength meter: a composition rule ("one capital, one
 * digit") pushes people towards predictable substitutions, while length is
 * what actually costs an attacker. The one content rule is that the password
 * may not be the project name, which is visible to everyone who can see the
 * project at all.
 */
export function checkPasswordPolicy(
  password: string,
  context: { projectName?: string } = {},
): PasswordProblem | null {
  if (password.length < PASSWORD_MIN_LENGTH) return 'passwordTooShort';
  if (password.length > PASSWORD_MAX_LENGTH) return 'tooLong';

  const projectName = context.projectName?.trim().toLowerCase();
  if (projectName && password.trim().toLowerCase() === projectName) {
    return 'passwordSameAsProjectName';
  }

  return null;
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, PARAMS);
}

/**
 * Verifies a password against a stored hash.
 *
 * Returns false rather than throwing when the stored value is not a hash this
 * build understands: a corrupt or hand-edited row must read as "wrong
 * password", never as an error that reveals the row exists or, worse, as a
 * pass. The comparison itself is constant-time inside Argon2.
 */
export async function verifyPassword(
  storedHash: string,
  password: string,
): Promise<boolean> {
  try {
    return await verify(storedHash, password, PARAMS);
  } catch {
    return false;
  }
}

/** True when a stored hash was made with weaker parameters than PARAMS. */
export function needsRehash(storedHash: string): boolean {
  const match = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$/.exec(storedHash);
  if (!match) return true;

  const [, memory, time, lanes] = match;

  return (
    Number(memory) < PARAMS.memoryCost ||
    Number(time) < PARAMS.timeCost ||
    Number(lanes) < PARAMS.parallelism
  );
}
