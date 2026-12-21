/**
 * Acceptance criterion S4 (docs/ACCEPTANCE_CRITERIA.md §2): project passwords
 * are stored as Argon2id hashes with the parameters this build intends, and
 * unlock tokens are stored as verifiers rather than as the secret itself.
 */
import { describe, expect, it } from 'vitest';

import {
  checkPasswordPolicy,
  hashPassword,
  needsRehash,
  verifyPassword,
  PASSWORD_MIN_LENGTH,
} from '@/server/security/password';
import { createUnlockToken, hashUnlockToken, hashesMatch } from '@/server/security/tokens';

describe('project password hashing', () => {
  const password = 'four words make a passphrase';

  it('produces an Argon2id hash with the documented parameters', async () => {
    const stored = await hashPassword(password);

    // Pins the algorithm and cost actually used, which the Options object
    // alone would not: a library default change would pass a shape check.
    expect(stored).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it('never embeds the password in the hash', async () => {
    const stored = await hashPassword(password);
    expect(stored).not.toContain(password);
  });

  it('salts every hash, so the same password stores differently twice', async () => {
    const [first, second] = await Promise.all([
      hashPassword(password),
      hashPassword(password),
    ]);

    expect(first).not.toBe(second);
    expect(await verifyPassword(first, password)).toBe(true);
    expect(await verifyPassword(second, password)).toBe(true);
  });

  it('accepts the right password and refuses near misses', async () => {
    const stored = await hashPassword(password);

    expect(await verifyPassword(stored, password)).toBe(true);
    expect(await verifyPassword(stored, `${password} `)).toBe(false);
    expect(await verifyPassword(stored, password.toUpperCase())).toBe(false);
    expect(await verifyPassword(stored, '')).toBe(false);
  });

  it('reads a corrupt stored value as a wrong password, not as a pass', async () => {
    for (const broken of ['', 'plaintext', '$argon2id$garbage', '$2b$12$notargon']) {
      expect(await verifyPassword(broken, password), broken).toBe(false);
    }
  });

  it('flags hashes made with weaker parameters for an upgrade', () => {
    expect(needsRehash('$argon2id$v=19$m=19456,t=2,p=1$abc$def')).toBe(false);
    expect(needsRehash('$argon2id$v=19$m=4096,t=2,p=1$abc$def')).toBe(true);
    expect(needsRehash('$argon2id$v=19$m=19456,t=1,p=1$abc$def')).toBe(true);
    // Anything unrecognised is replaced rather than trusted.
    expect(needsRehash('$2b$12$something')).toBe(true);
  });
});

describe('password policy', () => {
  it('requires length rather than character classes', () => {
    expect(checkPasswordPolicy('x'.repeat(PASSWORD_MIN_LENGTH - 1))).toBe('passwordTooShort');
    expect(checkPasswordPolicy('all lower case letters only')).toBeNull();
  });

  it('refuses a password equal to the project name', () => {
    expect(
      checkPasswordPolicy('Smith Estate', { projectName: 'smith estate' }),
    ).toBe('passwordSameAsProjectName');
  });

  it('bounds the input so hashing cannot be used to burn CPU', () => {
    expect(checkPasswordPolicy('x'.repeat(2048))).toBe('tooLong');
  });
});

describe('unlock tokens', () => {
  it('stores a hash, not the token', () => {
    const { token, tokenHash } = createUnlockToken();

    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash).not.toContain(token);
    expect(hashUnlockToken(token)).toBe(tokenHash);
  });

  it('draws enough entropy that a token cannot be guessed', () => {
    const tokens = new Set(Array.from({ length: 200 }, () => createUnlockToken().token));

    expect(tokens.size).toBe(200);
    for (const token of tokens) {
      // 32 bytes, base64url: 43 characters.
      expect(token.length).toBeGreaterThanOrEqual(43);
    }
  });

  it('compares hashes without leaking length or position', () => {
    const hash = hashUnlockToken('a');

    expect(hashesMatch(hash, hash)).toBe(true);
    expect(hashesMatch(hash, hashUnlockToken('b'))).toBe(false);
    expect(hashesMatch(hash, 'short')).toBe(false);
  });
});
