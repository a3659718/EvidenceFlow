'use client';

import { createStore } from 'zustand/vanilla';

import {
  MAX_TABS,
  isValidTabHref,
  type TabType,
  type WorkspaceTab,
  type WorkspaceTabState,
} from '@/shared/types/workspace-tab';

/**
 * Tab state for one project.
 *
 * A vanilla store created per project rather than one global store keyed by
 * id: when the user leaves a project the store goes with it, so there is no
 * accumulating map of every project ever visited, and no way for one project's
 * actions to reach another's tabs.
 *
 * Nothing here talks to the network or to storage. Persistence is a subscriber
 * (see TabsProvider), which keeps the reducer logic testable on its own.
 */
export interface TabDescriptor {
  type: TabType;
  title: string;
  href: string;
}

export interface TabsSnapshot {
  tabs: WorkspaceTab[];
  activeTabId: string | null;
  locked: boolean;
  /** Most recently closed first; the source for "reopen closed tab". */
  closed: WorkspaceTab[];
}

export interface TabsActions {
  /**
   * Makes sure a tab exists for a route and selects it.
   *
   * This is how tabs are created: navigating somewhere in the project opens
   * one, exactly as a browser does, so the strip can never disagree with what
   * is on screen.
   */
  openRoute: (descriptor: TabDescriptor) => void;
  select: (tabId: string) => void;
  close: (tabId: string) => void;
  closeOthers: (tabId: string) => void;
  closeToTheRight: (tabId: string) => void;
  togglePin: (tabId: string) => void;
  move: (tabId: string, delta: number) => void;
  reopenLastClosed: () => WorkspaceTab | null;
  /**
   * Adopts a tab set from the server or from storage.
   *
   * Merges rather than replaces: React runs a child's effects before its
   * parent's, so by the time this arrives the page on screen has already
   * registered its own tab. Replacing would throw that tab away and leave the
   * strip empty for the page the user is actually looking at.
   */
  hydrate: (state: Pick<WorkspaceTabState, 'tabs' | 'activeTabId' | 'locked'>) => void;
}

export type TabsStore = TabsSnapshot & TabsActions;

const CLOSED_HISTORY = 10;

function makeId(): string {
  // Not security-sensitive: these ids only distinguish tabs within one project.
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Pinned tabs stay to the left of unpinned ones, and there are never more than
 * MAX_TABS of them.
 *
 * Both are applied on every mutation rather than trusted to callers. Ordering,
 * because a dragged tab must not end up between two pinned ones and make the
 * next pin jump unpredictably. The limit, because the server validates the
 * stored set with `.max(MAX_TABS)`: a store that can exceed it reaches a state
 * every sync rejects for ever, and the only symptom is a console warning while
 * the arrangement silently stops being saved.
 *
 * `keep` is never dropped — it is the tab the caller just opened or restored,
 * which is the one the user is looking at.
 */
function normalize(tabs: WorkspaceTab[], keep?: string): WorkspaceTab[] {
  const ordered = [...tabs.filter((tab) => tab.pinned), ...tabs.filter((tab) => !tab.pinned)];
  if (ordered.length <= MAX_TABS) return ordered;

  // Oldest first among the unpinned, then among the pinned: pinning protects a
  // tab from "close others", not from a hard limit that has to hold.
  const sacrificial = [
    ...ordered.filter((tab) => !tab.pinned && tab.id !== keep),
    ...ordered.filter((tab) => tab.pinned && tab.id !== keep),
  ];
  const dropped = new Set(sacrificial.slice(0, ordered.length - MAX_TABS).map((tab) => tab.id));

  return ordered.filter((tab) => !dropped.has(tab.id));
}

export function createTabsStore(projectId: string, initial: WorkspaceTabState) {
  return createStore<TabsStore>()((set, get) => ({
    tabs: initial.locked ? [] : normalize(initial.tabs),
    activeTabId: initial.locked ? null : initial.activeTabId,
    locked: initial.locked,
    closed: [],

    openRoute(descriptor) {
      // A route outside this project would make a tab that navigates somewhere
      // the strip does not belong. Refuse rather than sanitise.
      if (!isValidTabHref(projectId, descriptor.href)) return;

      set((state) => {
        const existing = state.tabs.find((tab) => tab.href === descriptor.href);

        if (existing) {
          const renamed =
            existing.title === descriptor.title
              ? state.tabs
              : state.tabs.map((tab) =>
                  tab.id === existing.id ? { ...tab, title: descriptor.title } : tab,
                );

          return { tabs: renamed, activeTabId: existing.id };
        }

        const tab: WorkspaceTab = {
          id: makeId(),
          type: descriptor.type,
          title: descriptor.title,
          href: descriptor.href,
          pinned: false,
        };

        // At the limit the oldest unpinned tab that is not the one being
        // opened gives way, which is what a person would do by hand.
        return { tabs: normalize([...state.tabs, tab], tab.id), activeTabId: tab.id };
      });
    },

    select(tabId) {
      if (get().tabs.some((tab) => tab.id === tabId)) set({ activeTabId: tabId });
    },

    close(tabId) {
      set((state) => {
        const tab = state.tabs.find((item) => item.id === tabId);
        if (!tab) return state;

        const remaining = state.tabs.filter((item) => item.id !== tabId);
        const wasActive = state.activeTabId === tabId;
        const index = state.tabs.findIndex((item) => item.id === tabId);

        return {
          tabs: remaining,
          // Falls to the tab on the right, then the left — the behaviour every
          // editor has, so nobody has to think about it.
          activeTabId: wasActive
            ? (remaining[index]?.id ?? remaining[index - 1]?.id ?? null)
            : state.activeTabId,
          closed: [tab, ...state.closed].slice(0, CLOSED_HISTORY),
        };
      });
    },

    closeOthers(tabId) {
      set((state) => {
        const keep = state.tabs.filter((tab) => tab.id === tabId || tab.pinned);
        const removed = state.tabs.filter((tab) => tab.id !== tabId && !tab.pinned);

        return {
          tabs: keep,
          activeTabId: tabId,
          closed: [...removed.reverse(), ...state.closed].slice(0, CLOSED_HISTORY),
        };
      });
    },

    closeToTheRight(tabId) {
      set((state) => {
        const index = state.tabs.findIndex((tab) => tab.id === tabId);
        if (index === -1) return state;

        const removed = state.tabs.slice(index + 1).filter((tab) => !tab.pinned);
        const keep = state.tabs.filter(
          (tab, position) => position <= index || tab.pinned,
        );
        const activeRemoved = removed.some((tab) => tab.id === state.activeTabId);

        return {
          tabs: keep,
          activeTabId: activeRemoved ? tabId : state.activeTabId,
          closed: [...removed.reverse(), ...state.closed].slice(0, CLOSED_HISTORY),
        };
      });
    },

    togglePin(tabId) {
      set((state) => ({
        tabs: normalize(
          state.tabs.map((tab) =>
            tab.id === tabId ? { ...tab, pinned: !tab.pinned } : tab,
          ),
          tabId,
        ),
      }));
    },

    move(tabId, delta) {
      set((state) => {
        const from = state.tabs.findIndex((tab) => tab.id === tabId);
        if (from === -1) return state;

        const tab = state.tabs[from];
        if (!tab) return state;

        const to = from + delta;
        if (to < 0 || to >= state.tabs.length) return state;

        // Moving across the pinned boundary would be undone by normalize(), which
        // would look like the drag simply failed. Refuse it instead.
        if (state.tabs[to]?.pinned !== tab.pinned) return state;

        const tabs = [...state.tabs];
        tabs.splice(from, 1);
        tabs.splice(to, 0, tab);

        return { tabs };
      });
    },

    reopenLastClosed() {
      const [tab, ...rest] = get().closed;
      if (!tab) return null;

      set((state) => ({
        tabs: normalize([...state.tabs.filter((item) => item.href !== tab.href), tab], tab.id),
        activeTabId: tab.id,
        closed: rest,
      }));

      return tab;
    },

    hydrate(next) {
      if (next.locked) {
        set({ tabs: [], activeTabId: null, locked: true, closed: [] });
        return;
      }

      set((state) => {
        const merged = [...next.tabs];
        for (const tab of state.tabs) {
          if (!merged.some((item) => item.href === tab.href)) merged.push(tab);
        }

        // The tab on screen stays selected. The URL is what the user is
        // looking at; the server's remembered selection is older than that.
        const current = state.tabs.find((tab) => tab.id === state.activeTabId);
        const stillOpen = current && merged.some((tab) => tab.href === current.href);
        const activeTabId = stillOpen
          ? (merged.find((tab) => tab.href === current.href)?.id ?? null)
          : (next.activeTabId ?? merged[0]?.id ?? null);

        return {
          tabs: normalize(merged, activeTabId ?? undefined),
          activeTabId,
          locked: false,
          closed: [],
        };
      });
    },
  }));
}

export type TabsStoreApi = ReturnType<typeof createTabsStore>;
