import { describe, expect, it } from 'vitest';

import { createTabsStore } from '@/shared/stores/workspace-tabs';
import {
  MAX_TABS,
  emptyTabState,
  isValidTabHref,
  type TabType,
} from '@/shared/types/workspace-tab';

const PROJECT = '11111111-2222-3333-4444-555555555555';

function store() {
  return createTabsStore(PROJECT, emptyTabState(false));
}

function open(
  api: ReturnType<typeof store>,
  slug: string,
  type: TabType = 'case',
  title = slug,
) {
  api.getState().openRoute({
    type,
    title,
    href: `/projects/${PROJECT}/${slug}`,
  });
}

describe('tab store', () => {
  it('opens a tab for a route and makes it active', () => {
    const api = store();
    open(api, 'cases', 'cases', 'Cases');

    const state = api.getState();
    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0]!.title).toBe('Cases');
    expect(state.activeTabId).toBe(state.tabs[0]!.id);
  });

  it('reuses the tab for a route instead of opening a second one', () => {
    const api = store();
    open(api, 'cases');
    const first = api.getState().tabs[0]!.id;

    open(api, 'cases');

    expect(api.getState().tabs).toHaveLength(1);
    expect(api.getState().activeTabId).toBe(first);
  });

  it('updates the title when a route is reopened with a new one', () => {
    const api = store();
    open(api, 'cases/abc', 'case', 'Old name');
    open(api, 'cases/abc', 'case', 'Renamed case');

    expect(api.getState().tabs[0]!.title).toBe('Renamed case');
  });

  /**
   * A tab's href becomes a link destination and survives in storage, so the
   * store refuses anything outside its own project rather than sanitising it
   * (docs/SECURITY.md T10).
   */
  it('refuses a route that is not inside this project', () => {
    const api = store();

    for (const href of [
      '/projects/99999999-2222-3333-4444-555555555555/cases',
      'https://example.test/projects',
      '//example.test',
      '/admin',
      'javascript:alert(1)',
    ]) {
      api.getState().openRoute({ type: 'case', title: 'nope', href });
    }

    expect(api.getState().tabs).toEqual([]);
  });

  it('closes a tab and falls to the one on its right', () => {
    const api = store();
    open(api, 'a');
    open(api, 'b');
    open(api, 'c');

    const [, middle] = api.getState().tabs;
    api.getState().select(middle!.id);
    api.getState().close(middle!.id);

    const state = api.getState();
    expect(state.tabs.map((tab) => tab.title)).toEqual(['a', 'c']);
    expect(state.tabs.find((tab) => tab.id === state.activeTabId)?.title).toBe('c');
  });

  it('falls to the left when the last tab is closed', () => {
    const api = store();
    open(api, 'a');
    open(api, 'b');

    const last = api.getState().tabs[1]!;
    api.getState().close(last.id);

    const state = api.getState();
    expect(state.tabs.find((tab) => tab.id === state.activeTabId)?.title).toBe('a');
  });

  it('keeps pinned tabs to the left and out of "close others"', () => {
    const api = store();
    open(api, 'a');
    open(api, 'b');
    open(api, 'c');

    const [, , third] = api.getState().tabs;
    api.getState().togglePin(third!.id);
    expect(api.getState().tabs[0]!.title).toBe('c');

    const second = api.getState().tabs.find((tab) => tab.title === 'b')!;
    api.getState().closeOthers(second.id);

    expect(api.getState().tabs.map((tab) => tab.title).sort()).toEqual(['b', 'c']);
  });

  it('closes to the right but leaves pinned tabs alone', () => {
    const api = store();
    open(api, 'a');
    open(api, 'b');
    open(api, 'c');
    open(api, 'd');

    const tabs = api.getState().tabs;
    api.getState().togglePin(tabs.find((tab) => tab.title === 'd')!.id);

    const from = api.getState().tabs.find((tab) => tab.title === 'b')!;
    api.getState().closeToTheRight(from.id);

    expect(api.getState().tabs.map((tab) => tab.title)).toEqual(['d', 'a', 'b']);
  });

  it('reopens the most recently closed tab', () => {
    const api = store();
    open(api, 'a');
    open(api, 'b');

    const closed = api.getState().tabs[1]!;
    api.getState().close(closed.id);
    expect(api.getState().tabs).toHaveLength(1);

    const reopened = api.getState().reopenLastClosed();
    expect(reopened?.title).toBe('b');
    expect(api.getState().tabs.map((tab) => tab.title)).toEqual(['a', 'b']);
    // The history is consumed, so pressing it again does not duplicate.
    expect(api.getState().reopenLastClosed()).toBeNull();
  });

  it('moves a tab within its pinned group only', () => {
    const api = store();
    open(api, 'a');
    open(api, 'b');
    open(api, 'c');

    const b = api.getState().tabs.find((tab) => tab.title === 'b')!;
    api.getState().move(b.id, -1);
    expect(api.getState().tabs.map((tab) => tab.title)).toEqual(['b', 'a', 'c']);

    // Pin the last one, then try to drag an unpinned tab across the boundary:
    // order() would undo it, which would look like the drag silently failed.
    const c = api.getState().tabs.find((tab) => tab.title === 'c')!;
    api.getState().togglePin(c.id);
    const a = api.getState().tabs.find((tab) => tab.title === 'a')!;
    const before = api.getState().tabs.map((tab) => tab.title);
    api.getState().move(a.id, -2);

    expect(api.getState().tabs.map((tab) => tab.title)).toEqual(before);
  });

  it('drops the oldest unpinned tab at the limit rather than growing forever', () => {
    const api = store();
    for (let index = 0; index < MAX_TABS; index += 1) open(api, `t${index}`);

    const first = api.getState().tabs[0]!;
    api.getState().togglePin(first.id);
    open(api, 'one-more');

    const state = api.getState();
    expect(state.tabs).toHaveLength(MAX_TABS);
    // The pinned tab survived; the oldest unpinned one did not.
    expect(state.tabs.some((tab) => tab.id === first.id)).toBe(true);
    expect(state.tabs.some((tab) => tab.title === 'one-more')).toBe(true);
  });

  it('starts empty and stays empty while the project is locked', () => {
    const api = createTabsStore(PROJECT, {
      tabs: [
        { id: 't1', type: 'case', title: 'Loan claim', href: `/projects/${PROJECT}`, pinned: false },
      ],
      activeTabId: 't1',
      updatedAt: null,
      locked: true,
    });

    // Tab titles name cases, so a locked project contributes none.
    expect(api.getState().tabs).toEqual([]);
    expect(api.getState().activeTabId).toBeNull();
  });
});

describe('tab href validation', () => {
  it('accepts routes inside the project and rejects everything else', () => {
    expect(isValidTabHref(PROJECT, `/projects/${PROJECT}`)).toBe(true);
    expect(isValidTabHref(PROJECT, `/projects/${PROJECT}/cases`)).toBe(true);
    expect(isValidTabHref(PROJECT, `/projects/${PROJECT}/cases/abc_1-2`)).toBe(true);

    expect(isValidTabHref(PROJECT, `/projects/${PROJECT}?x=1`)).toBe(false);
    expect(isValidTabHref(PROJECT, `/projects/${PROJECT}x`)).toBe(false);
    expect(isValidTabHref(PROJECT, 'javascript:alert(1)')).toBe(false);
    expect(isValidTabHref('not-a-uuid', '/projects/not-a-uuid')).toBe(false);
  });
});

describe('hydrating from the server', () => {
  it('keeps the tab the page already opened', () => {
    const api = store();
    open(api, 'cases', 'cases', 'Cases');
    const onScreen = api.getState().tabs[0]!;

    // The server's remembered set arrives after the page registered its own
    // tab, because a child's effects run before its parent's.
    api.getState().hydrate({
      tabs: [
        {
          id: 'server-1',
          type: 'overview',
          title: 'Overview',
          href: `/projects/${PROJECT}`,
          pinned: false,
        },
      ],
      activeTabId: 'server-1',
      locked: false,
    });

    const state = api.getState();
    expect(state.tabs.map((tab) => tab.title).sort()).toEqual(['Cases', 'Overview']);
    // And it stays selected: it is what is on screen.
    expect(state.activeTabId).toBe(onScreen.id);
  });

  it('does not duplicate a tab the server already has', () => {
    const api = store();
    open(api, 'cases', 'cases', 'Cases');

    api.getState().hydrate({
      tabs: [
        {
          id: 'server-1',
          type: 'cases',
          title: 'Cases',
          href: `/projects/${PROJECT}/cases`,
          pinned: true,
        },
      ],
      activeTabId: 'server-1',
      locked: false,
    });

    const state = api.getState();
    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0]!.pinned).toBe(true);
    expect(state.activeTabId).toBe('server-1');
  });

  it('clears everything when the project turns out to be locked', () => {
    const api = store();
    open(api, 'cases', 'cases', 'Cases');

    api.getState().hydrate({ tabs: [], activeTabId: null, locked: true });

    expect(api.getState().tabs).toEqual([]);
    expect(api.getState().locked).toBe(true);
  });
});

describe('the tab limit is an invariant, not a suggestion', () => {
  /**
   * The server validates the stored set with `.max(MAX_TABS)`. A store that can
   * exceed the limit therefore reaches a state every sync will reject for ever,
   * and the only symptom is a console warning — the arrangement silently stops
   * being saved.
   */
  it('holds even when every tab is pinned', () => {
    const api = store();
    for (let index = 0; index < MAX_TABS; index += 1) {
      open(api, `t${index}`);
      const last = api.getState().tabs.at(-1)!;
      api.getState().togglePin(last.id);
    }
    expect(api.getState().tabs).toHaveLength(MAX_TABS);

    open(api, 'one-more');

    expect(api.getState().tabs.length).toBeLessThanOrEqual(MAX_TABS);
    expect(api.getState().tabs.some((tab) => tab.title === 'one-more')).toBe(true);
  });

  it('holds after merging a full set from the server', () => {
    const api = store();
    open(api, 'local-only');

    api.getState().hydrate({
      tabs: Array.from({ length: MAX_TABS }, (_, index) => ({
        id: `server-${index}`,
        type: 'cases' as const,
        title: `Server ${index}`,
        href: `/projects/${PROJECT}/s${index}`,
        pinned: false,
      })),
      activeTabId: 'server-0',
      locked: false,
    });

    expect(api.getState().tabs.length).toBeLessThanOrEqual(MAX_TABS);
  });

  it('holds when reopening closed tabs at the limit', () => {
    const api = store();
    for (let index = 0; index < MAX_TABS; index += 1) open(api, `t${index}`);

    const victim = api.getState().tabs[0]!;
    api.getState().close(victim.id);
    open(api, 'filler');
    api.getState().reopenLastClosed();

    expect(api.getState().tabs.length).toBeLessThanOrEqual(MAX_TABS);
  });
});
