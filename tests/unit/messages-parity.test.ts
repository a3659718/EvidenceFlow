import { describe, expect, it } from 'vitest';

import en from '@/shared/i18n/messages/en.json';
import zhHant from '@/shared/i18n/messages/zh-Hant.json';

type Messages = Record<string, unknown>;

function flattenKeys(value: Messages, prefix = ''): string[] {
  return Object.entries(value).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return child !== null && typeof child === 'object' && !Array.isArray(child)
      ? flattenKeys(child as Messages, path)
      : [path];
  });
}

const zhKeys = flattenKeys(zhHant as Messages).sort();
const enKeys = flattenKeys(en as Messages).sort();

/**
 * Guards against the most common i18n regression: adding a string to one locale
 * and forgetting the other. A missing key would otherwise surface as a raw key
 * in the UI.
 */
describe('message files', () => {
  it('define the same keys in every locale', () => {
    expect(enKeys).toEqual(zhKeys);
  });

  it('has no empty strings', () => {
    for (const [name, messages] of [
      ['zh-Hant', zhHant],
      ['en', en],
    ] as const) {
      const empties = flattenKeys(messages as Messages).filter((key) => {
        const value = key
          .split('.')
          .reduce<unknown>(
            (acc, part) => (acc as Messages | undefined)?.[part],
            messages,
          );
        return typeof value === 'string' && value.trim() === '';
      });
      expect(empties, `${name} has empty messages`).toEqual([]);
    }
  });

  it('covers the namespaces used by the current UI', () => {
    for (const namespace of ['app', 'theme', 'locale', 'home', 'legal', 'errors']) {
      expect(zhKeys.some((key) => key.startsWith(`${namespace}.`))).toBe(true);
    }
  });
});
