'use client';

import { del, get, set } from 'idb-keyval';

import {
  workspaceTabsSchema,
  type WorkspaceTab,
} from '@/shared/types/workspace-tab';

/**
 * The browser's own copy of a project's tabs.
 *
 * IndexedDB rather than localStorage because writes do not block the main
 * thread, and because the tab set is the sort of thing that will grow (scroll
 * positions, draft state) past what a synchronous 5 MB store should hold.
 *
 * This copy is a cache, not the record: the server row is what another device
 * restores from. It exists so that a reload is instant and so that a tab
 * arrangement survives a server that is briefly unreachable.
 */
export interface LocalTabSnapshot {
  tabs: WorkspaceTab[];
  activeTabId: string | null;
  /** When this browser last changed the set, for comparing against the row. */
  updatedAt: string;
}

function key(projectId: string): string {
  return `ef:tabs:${projectId}`;
}

export async function readLocalTabs(projectId: string): Promise<LocalTabSnapshot | null> {
  try {
    const raw = await get(key(projectId));
    if (!raw || typeof raw !== 'object') return null;

    const candidate = raw as Record<string, unknown>;
    const parsed = workspaceTabsSchema(projectId).safeParse({
      tabs: candidate.tabs,
      activeTabId: candidate.activeTabId ?? null,
    });

    if (!parsed.success) return null;

    return {
      tabs: parsed.data.tabs,
      activeTabId: parsed.data.activeTabId,
      updatedAt: typeof candidate.updatedAt === 'string' ? candidate.updatedAt : '',
    };
  } catch {
    // Private browsing, a blocked database, a quota error: the tab set is a
    // convenience, so losing it must never stop the page from rendering.
    return null;
  }
}

export async function writeLocalTabs(
  projectId: string,
  snapshot: LocalTabSnapshot,
): Promise<void> {
  try {
    await set(key(projectId), snapshot);
  } catch {
    // See readLocalTabs.
  }
}

/**
 * Removes this browser's copy.
 *
 * Called when the project locks. Tab titles name cases and evidence, so
 * leaving them in the browser's storage would mean a locked project still
 * spells out its contents to anyone with the machine.
 */
export async function clearLocalTabs(projectId: string): Promise<void> {
  try {
    await del(key(projectId));
  } catch {
    // See readLocalTabs.
  }
}
