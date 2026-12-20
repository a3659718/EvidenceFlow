'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};
const getSnapshot = () => true;
const getServerSnapshot = () => false;

/**
 * `false` during server rendering and the first client render, `true` afterwards.
 *
 * Use it for UI that depends on browser-only state (resolved theme, matchMedia,
 * localStorage) so the first client render matches the server HTML. Preferred
 * over the `useState` + `useEffect` "mounted" pattern, which triggers a
 * cascading render.
 */
export function useIsHydrated(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
