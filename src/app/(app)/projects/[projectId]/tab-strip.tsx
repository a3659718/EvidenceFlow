'use client';

import { MoreHorizontal, Pin, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

import { useTabNavigation, useTabsApi, useTabsStore } from './tabs-provider';

import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { cn } from '@/shared/utils/cn';
import { appRoute } from '@/shared/utils/route';

/**
 * The tab strip.
 *
 * Two departures from docs/UI_WIREFRAME.md §3, both deliberate:
 *
 * - **A menu button instead of a right-click menu.** A context menu does not
 *   exist on touch, and the strip has to work on a phone. The same actions sit
 *   behind a button that keyboard and screen-reader users reach the same way
 *   everyone else does.
 * - **Alt-based shortcuts instead of Ctrl/Cmd+W and Ctrl/Cmd+1..9.** Browsers
 *   reserve those and will not let a page intercept them; binding them would
 *   mean documenting shortcuts that close the browser tab instead. See
 *   `TabShortcuts` below.
 *
 * Ordering is by drag or by Alt+Shift+Arrow, so reordering is not
 * mouse-only (docs/UI_WIREFRAME.md §8).
 *
 * The strip is a **navigation landmark of links**, not an ARIA `tablist`.
 * `tablist`/`tab` describes controls that swap panels within one page and
 * requires each tab to own a `tabpanel`; these navigate to routes and own
 * nothing. Announcing them as tabs would promise a relationship to a screen
 * reader that does not exist, so they are what they actually are: links, with
 * `aria-current` marking the one you are on.
 */
export function TabStrip({ sections }: { sections: { label: string; href: string }[] }) {
  const t = useTranslations('tabs');
  const tabs = useTabsStore((state) => state.tabs);
  const activeTabId = useTabsStore((state) => state.activeTabId);
  const locked = useTabsStore((state) => state.locked);
  const store = useTabsApi();
  const navigation = useTabNavigation();
  const pathname = usePathname();
  const dragged = useRef<string | null>(null);

  if (locked) return null;

  const active = tabs.find((tab) => tab.id === activeTabId) ?? null;

  return (
    <div className="flex items-stretch gap-1 border-b border-border bg-surface px-2">
      <nav
        aria-label={t('listLabel')}
        // Horizontally scrollable rather than wrapping: on a phone the strip
        // is swiped, and a wrapping strip would push the content down.
        className="flex min-w-0 flex-1 items-stretch gap-1 overflow-x-auto"
      >
        {tabs.map((tab) => (
          <div
            key={tab.id}
            draggable
            onDragStart={() => {
              dragged.current = tab.id;
            }}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const sourceId = dragged.current;
              dragged.current = null;
              if (!sourceId || sourceId === tab.id) return;

              const from = tabs.findIndex((item) => item.id === sourceId);
              const to = tabs.findIndex((item) => item.id === tab.id);
              if (from === -1 || to === -1) return;
              store.getState().move(sourceId, to - from);
            }}
            className={cn(
              'group flex shrink-0 items-center gap-1 border-b-2 px-1',
              tab.id === activeTabId
                ? 'border-primary'
                : 'border-transparent hover:border-border-strong',
            )}
          >
            <Link
              href={appRoute(tab.href)}
              aria-current={tab.href === pathname ? 'page' : undefined}
              className={cn(
                'flex max-w-48 items-center gap-1.5 truncate rounded-[var(--radius-sm)] px-2 py-2 text-xs',
                tab.id === activeTabId ? 'text-text' : 'text-text-muted hover:text-text',
              )}
            >
              {tab.pinned ? <Pin aria-hidden className="size-3 shrink-0" /> : null}
              <span className="truncate">{tab.title}</span>
            </Link>

            {/*
              A pinned tab keeps its close button: pinning protects it from
              "close others", not from the person who pinned it.
            */}
            <button
              type="button"
              onClick={() => navigation.closeAndGo(tab.id)}
              aria-label={t('close', { title: tab.title })}
              className="rounded-[var(--radius-sm)] p-1 text-text-muted opacity-0 hover:bg-surface-2 hover:text-text focus-visible:opacity-100 group-hover:opacity-100"
            >
              <X aria-hidden className="size-3" />
            </button>
          </div>
        ))}
      </nav>

      <div className="flex shrink-0 items-center gap-1 py-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" aria-label={t('open')}>
              <Plus aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {/*
              A Link, not a bare <a>: an <a> is a full page load, which throws
              away the client router's state and re-downloads the app to open a
              tab that is one client-side navigation away.
            */}
            {sections.map((section) => (
              <DropdownMenuItem key={section.href} asChild>
                <Link href={appRoute(section.href)}>{section.label}</Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" aria-label={t('actions')} disabled={!active}>
              <MoreHorizontal aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onSelect={() => active && store.getState().togglePin(active.id)}
            >
              {active?.pinned ? t('unpin') : t('pin')}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => active && store.getState().closeOthers(active.id)}
            >
              {t('closeOthers')}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => active && store.getState().closeToTheRight(active.id)}
            >
              {t('closeRight')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigation.reopen()}>
              {t('reopen')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

/**
 * Keyboard shortcuts for the strip.
 *
 * Alt-based, because Ctrl/Cmd+W, Ctrl/Cmd+T and Ctrl/Cmd+1..9 are reserved by
 * every major browser: `preventDefault` does not stop them, so a page that
 * claims them would close the browser tab and look broken. Documented in
 * docs/UI_WIREFRAME.md §8.
 */
export function TabShortcuts() {
  const store = useTabsApi();
  const navigation = useTabNavigation();

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;

      // Never steal a key from something the user is typing into.
      const target = event.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable
      ) {
        return;
      }

      const state = store.getState();
      const digit = Number(event.key);

      if (Number.isInteger(digit) && digit >= 1 && digit <= 9) {
        const tab = state.tabs[digit - 1];
        if (!tab) return;
        event.preventDefault();
        navigation.go(tab.id);
        return;
      }

      const key = event.key.toLowerCase();

      if (key === 'w' && state.activeTabId) {
        event.preventDefault();
        navigation.closeAndGo(state.activeTabId);
        return;
      }

      if (key === 't' && event.shiftKey) {
        event.preventDefault();
        navigation.reopen();
        return;
      }

      if (key === 'p' && state.activeTabId) {
        event.preventDefault();
        state.togglePin(state.activeTabId);
        return;
      }

      if ((key === 'arrowleft' || key === 'arrowright') && event.shiftKey) {
        if (!state.activeTabId) return;
        event.preventDefault();
        state.move(state.activeTabId, key === 'arrowleft' ? -1 : 1);
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigation, store]);

  return null;
}
