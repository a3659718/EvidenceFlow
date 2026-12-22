import { z } from 'zod';

/**
 * Workspace tabs.
 *
 * A tab is a remembered location inside one project — not a separate rendering
 * system. Each one carries the route it opens, so every tab necessarily shows
 * something the application actually has: there is no tab that opens a
 * placeholder, and deep links, the back button and the tab strip cannot drift
 * apart (docs/ARCHITECTURE.md §7).
 *
 * The types below are only those with a route today. The wireframe's `chat`,
 * `timeline`, `graph`, `matrix`, `board` and `report` tabs arrive with the
 * features themselves (M8 onwards).
 */
export const TAB_TYPES = [
  'overview',
  'cases',
  'case',
  'evidence',
  'document',
  'security',
  'settings',
] as const;

export type TabType = (typeof TAB_TYPES)[number];

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const UUID_RE = new RegExp(`^${UUID}$`, 'i');

/**
 * A stored href becomes a link's destination, and this blob round-trips
 * through the browser's own storage where anything could have edited it. The
 * pattern allows only paths inside this project — no scheme, no host, no
 * `javascript:` (docs/SECURITY.md T10).
 */
export function tabHrefPattern(projectId: string): RegExp {
  return new RegExp(`^/projects/${projectId}(/[A-Za-z0-9/_-]*)?$`, 'i');
}

export function isValidTabHref(projectId: string, href: string): boolean {
  return UUID_RE.test(projectId) && tabHrefPattern(projectId).test(href);
}


export interface WorkspaceTab {
  id: string;
  type: TabType;
  title: string;
  href: string;
  pinned: boolean;
}

export function workspaceTabSchema(projectId: string) {
  return z.object({
    id: z.string().min(1).max(64),
    type: z.enum(TAB_TYPES),
    // Titles come from project content, so they are bounded and never rendered
    // as anything but text.
    title: z.string().min(1).max(120),
    href: z.string().max(512).refine((href) => isValidTabHref(projectId, href), {
      message: 'hrefOutsideProject',
    }),
    pinned: z.boolean(),
  });
}

export const MAX_TABS = 24;

export function workspaceTabsSchema(projectId: string) {
  return z.object({
    tabs: z.array(workspaceTabSchema(projectId)).max(MAX_TABS),
    activeTabId: z.string().min(1).max(64).nullable(),
  });
}

export interface WorkspaceTabState {
  tabs: WorkspaceTab[];
  activeTabId: string | null;
  /** ISO-8601, so a client copy and the stored row can be compared. */
  updatedAt: string | null;
  /**
   * True when the project is locked and this request has not unlocked it.
   * Tab titles carry case and evidence names, so they are content: while
   * locked the server returns none, and the browser's own copy is discarded.
   */
  locked: boolean;
}

export function emptyTabState(locked = false): WorkspaceTabState {
  return { tabs: [], activeTabId: null, updatedAt: null, locked };
}
