'use client';

import { useEffect, useRef } from 'react';

import { syncTabsAction } from './tab-actions';

import { clearLocalTabs, readLocalTabs, writeLocalTabs } from '@/shared/stores/tab-storage';
import type { TabsStoreApi } from '@/shared/stores/workspace-tabs';
import type { WorkspaceTab, WorkspaceTabState } from '@/shared/types/workspace-tab';

/**
 * Keeps a project's tabs in storage and on the server.
 *
 * Pulled out of the provider because it is the part with the timing hazards,
 * and they are easier to see when they are not surrounded by context plumbing:
 *
 * 1. **IndexedDB, immediately.** A reload must come back to the same tabs even
 *    if the browser closed a second after one was opened.
 * 2. **The server row, on a timer.** This is what another device restores from
 *    and what survives clearing site data. Ten seconds
 *    (docs/ARCHITECTURE.md §7), plus a flush when the page is hidden.
 * 3. **Whichever copy is newer wins on load.** The server render cannot know
 *    what this browser did offline, so the timestamps are compared rather than
 *    one side being assumed authoritative.
 */
const SYNC_DEBOUNCE_MS = 10_000;

/**
 * A stable string for "are these the same tabs?".
 *
 * Compared by value rather than by array identity: re-hydrating from the
 * server produces a new array with the same contents, and treating that as a
 * change would schedule a sync, whose own re-render would hydrate again.
 */
function serialize(tabs: WorkspaceTab[], activeTabId: string | null): string {
  return JSON.stringify({ tabs, activeTabId });
}

export function useTabPersistence(
  projectId: string,
  initial: WorkspaceTabState,
  store: TabsStoreApi,
): void {
  // Keep the store in step when the server re-renders with a different lock
  // state — unlocking a project must bring its tabs back without a reload.
  const lastServerStamp = useRef<string | null>(initial.updatedAt);
  const wasLocked = useRef(initial.locked);

  useEffect(() => {
    if (initial.locked) {
      store.getState().hydrate({ tabs: [], activeTabId: null, locked: true });
      void clearLocalTabs(projectId);
      lastServerStamp.current = null;
      wasLocked.current = true;
      return;
    }

    // The timestamp alone is not enough to decide. A project that was locked
    // before it ever stored a tab set comes back with `updatedAt` still null —
    // the same value the locked branch left behind — so comparing only
    // timestamps would leave the store locked after an unlock, and the strip
    // would stay hidden until a reload.
    if (!wasLocked.current && lastServerStamp.current === initial.updatedAt) return;

    lastServerStamp.current = initial.updatedAt;
    wasLocked.current = false;
    store.getState().hydrate({
      tabs: initial.tabs,
      activeTabId: initial.activeTabId,
      locked: false,
    });
  }, [initial, projectId, store]);

  // On first mount, let a newer local copy win over the server's.
  useEffect(() => {
    if (initial.locked) return;

    let cancelled = false;

    void (async () => {
      const local = await readLocalTabs(projectId);
      if (cancelled || !local) return;

      const serverStamp = initial.updatedAt ?? '';
      if (local.updatedAt <= serverStamp) return;

      store.getState().hydrate({
        tabs: local.tabs,
        activeTabId: local.activeTabId,
        locked: false,
      });
    })();

    return () => {
      cancelled = true;
    };
    // Only on mount for this project: later changes come from the subscriber.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // Persist every change.
  useEffect(() => {
    if (initial.locked) return undefined;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending = false;
    let lastPersisted = serialize(initial.tabs, initial.activeTabId);

    const schedule = (snapshot: string) => {
      if (snapshot === lastPersisted) return;
      lastPersisted = snapshot;

      const { tabs, activeTabId } = store.getState();
      void writeLocalTabs(projectId, {
        tabs,
        activeTabId,
        updatedAt: new Date().toISOString(),
      });

      pending = true;
      if (timer === undefined) timer = setTimeout(() => void flush(), SYNC_DEBOUNCE_MS);
    };

    const flush = async () => {
      timer = undefined;
      if (!pending) return;
      pending = false;

      const { tabs, activeTabId } = store.getState();
      const result = await syncTabsAction(projectId, { tabs, activeTabId });

      if (result.status === 'saved' && result.updatedAt) {
        // Next re-renders the page after a server action, so the layout comes
        // back with this very timestamp. Recording it stops that re-render
        // from being mistaken for another device's change — which would
        // re-hydrate, look like a change, and schedule the next sync, forever.
        lastServerStamp.current = result.updatedAt;
      }

      if (result.status === 'failed') {
        // The local copy is still correct, so the user loses nothing now; the
        // next change tries again. Worth a console line because a sync that
        // never succeeds means cross-device restore is silently not working.
        console.warn('Tab sync failed; the local copy is still current.');
      }
    };

    const unsubscribe = store.subscribe((state) => {
      schedule(serialize(state.tabs, state.activeTabId));
    });

    // React runs a child's effects before its parent's, so the page's
    // <RegisterTab> has already opened the current route's tab by the time
    // this subscription exists. Without this catch-up the first tab of a
    // session would never be written down.
    schedule(serialize(store.getState().tabs, store.getState().activeTabId));

    // `visibilitychange` rather than `beforeunload`: it is the one that fires
    // reliably when a mobile browser is backgrounded or a tab is closed.
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush();
    };
    document.addEventListener('visibilitychange', onHide);

    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', onHide);
      if (timer !== undefined) clearTimeout(timer);
      void flush();
    };
    // `initial.tabs` and `initial.activeTabId` are read only to seed the
    // "already persisted" baseline. Re-running the subscription whenever the
    // server re-renders would tear down a pending flush and lose it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.locked, projectId, store]);
}
