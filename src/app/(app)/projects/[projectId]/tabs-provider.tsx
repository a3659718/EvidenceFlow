'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useStore } from 'zustand';

import { useTabPersistence } from './use-tab-persistence';

import { createTabsStore, type TabsStore, type TabsStoreApi } from '@/shared/stores/workspace-tabs';
import type { WorkspaceTabState } from '@/shared/types/workspace-tab';

/**
 * Holds one project's tab store and keeps it persisted.
 *
 * The store itself is in `@/shared/stores/workspace-tabs` and knows nothing
 * about React, the network or storage — which is what makes its rules testable
 * on their own. This file connects it to the tree; `use-tab-persistence`
 * connects it to the outside world; `register-tab` is how a page claims a tab.
 */
export interface TabsContextValue {
  store: TabsStoreApi;
  projectId: string;
}

const TabsContext = createContext<TabsContextValue | null>(null);

export function useTabsContext(): TabsContextValue {
  const value = useContext(TabsContext);

  if (!value) {
    throw new Error('Tab hooks must be used inside <TabsProvider>.');
  }

  return value;
}

export function useTabsStore<T>(selector: (state: TabsStore) => T): T {
  return useStore(useTabsContext().store, selector);
}

/** The store itself, for callers that need to act without subscribing. */
export function useTabsApi(): TabsStoreApi {
  return useTabsContext().store;
}

export function TabsProvider({
  projectId,
  initial,
  children,
}: {
  projectId: string;
  initial: WorkspaceTabState;
  children: ReactNode;
}) {
  const store = useMemo(
    () => createTabsStore(projectId, initial),
    // A new project means a new store; the initial state travels with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projectId],
  );

  useTabPersistence(projectId, initial, store);

  const value = useMemo(() => ({ store, projectId }), [store, projectId]);

  return <TabsContext.Provider value={value}>{children}</TabsContext.Provider>;
}

export { RegisterTab, useTabNavigation } from './register-tab';
