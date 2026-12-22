'use client';

import { useCallback, useSyncExternalStore } from 'react';

/**
 * A boolean the browser remembers, read without a render-then-correct flash.
 *
 * `useSyncExternalStore` rather than `useState` + an effect: the effect
 * version renders the default first and the stored value immediately after,
 * which the user sees as the sidebar snapping shut after the page appears.
 * The server snapshot is the fallback, so the markup is stable for hydration.
 */
const listeners = new Map<string, Set<() => void>>();

function emit(key: string): void {
  for (const listener of listeners.get(key) ?? []) listener();
}

export function usePersistentFlag(
  key: string,
  fallback = false,
): [boolean, (value: boolean) => void] {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const set = listeners.get(key) ?? new Set();
      set.add(onChange);
      listeners.set(key, set);

      // `storage` fires in *other* tabs only, which is exactly what it is for
      // here: the same preference in a second tab should follow along.
      const onStorage = (event: StorageEvent) => {
        if (event.key === key) onChange();
      };
      window.addEventListener('storage', onStorage);

      return () => {
        set.delete(onChange);
        window.removeEventListener('storage', onStorage);
      };
    },
    [key],
  );

  const value = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return window.localStorage.getItem(key) === 'true';
      } catch {
        // Storage can be unavailable (private mode, blocked cookies).
        return fallback;
      }
    },
    () => fallback,
  );

  const set = useCallback(
    (next: boolean) => {
      try {
        window.localStorage.setItem(key, String(next));
      } catch {
        // Ignored: the preference simply does not persist.
      }
      emit(key);
    },
    [key],
  );

  return [value, set];
}
