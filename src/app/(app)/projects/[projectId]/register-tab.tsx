'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo } from 'react';

import { useTabsApi, useTabsContext } from './tabs-provider';

import type { TabsStore } from '@/shared/stores/workspace-tabs';
import { appRoute } from '@/shared/utils/route';

/**
 * Declares the tab for the page currently rendering.
 *
 * Each page registers its own, because the page is the only thing that knows
 * its title — a case tab should read "Case: loan repayment claim", which the
 * layout cannot work out from the URL.
 */
export function RegisterTab({
  type,
  title,
  href,
}: {
  type: Parameters<TabsStore['openRoute']>[0]['type'];
  title: string;
  href: string;
}) {
  const store = useTabsApi();
  const pathname = usePathname();

  useEffect(() => {
    // Only claim the strip while this page is the one on screen: a page that
    // is unmounting during a navigation must not steal the active tab back.
    if (pathname !== href) return;
    store.getState().openRoute({ type, title, href });
  }, [store, pathname, type, title, href]);

  return null;
}

/** Navigates to a tab's route; the store follows the URL, not the other way. */
export function useTabNavigation() {
  const router = useRouter();
  const { store, projectId } = useTabsContext();

  return useMemo(
    () => ({
      go(tabId: string) {
        const tab = store.getState().tabs.find((item) => item.id === tabId);
        if (tab) router.push(appRoute(tab.href));
      },
      closeAndGo(tabId: string) {
        const state = store.getState();
        const wasActive = state.activeTabId === tabId;
        state.close(tabId);

        if (!wasActive) return;

        // Closing the last tab leaves the project overview, which is the one
        // route a project always has.
        const next = store.getState();
        const target = next.tabs.find((item) => item.id === next.activeTabId);
        router.push(appRoute(target?.href ?? `/projects/${projectId}`));
      },
      reopen() {
        const tab = store.getState().reopenLastClosed();
        if (tab) router.push(appRoute(tab.href));
      },
    }),
    [router, store, projectId],
  );
}
