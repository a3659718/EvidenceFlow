'use client';

import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useRef, type ReactNode } from 'react';

import { usePersistentFlag } from '@/shared/hooks/use-persistent-flag';
import { Button } from '@/shared/ui/button';
import { appRoute } from '@/shared/utils/route';
import { cn } from '@/shared/utils/cn';

export interface SidebarSection {
  key: string;
  label: string;
  href: string;
  /** Null when the project is locked: a count is content too. */
  count: number | null;
  /** Shown as a dashed, unclickable row with its milestone. */
  milestone?: string;
}

const COLLAPSE_KEY = 'ef:sidebar-collapsed';

/**
 * Project navigation.
 *
 * On a wide screen it is a column that collapses to icons; below `lg` it is a
 * drawer built on the native `<dialog>` element. `showModal()` brings the
 * browser's own focus trap, Escape handling and top-layer rendering — a
 * hand-rolled overlay would need all three and would get at least one of them
 * wrong (docs/UI_WIREFRAME.md §8).
 */
export function ProjectSidebar({
  sections,
  locked,
}: {
  sections: SidebarSection[];
  locked: boolean;
}) {
  const t = useTranslations('nav');
  const [collapsed, setCollapsed] = usePersistentFlag(COLLAPSE_KEY);

  const toggle = useCallback(() => {
    setCollapsed(!collapsed);
  }, [collapsed, setCollapsed]);

  return (
    <>
      <nav
        aria-label={t('projectNav')}
        className={cn(
          'hidden shrink-0 border-r border-border bg-surface lg:block',
          collapsed ? 'w-14' : 'w-56',
        )}
      >
        <div className="flex h-full flex-col">
          <ul className="flex-1 space-y-0.5 p-2">
            {sections.map((section) => (
              <li key={section.key}>
                <SidebarLink section={section} collapsed={collapsed} locked={locked} />
              </li>
            ))}
          </ul>

          <div className="border-t border-border p-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={toggle}
              aria-label={collapsed ? t('expandSidebar') : t('collapseSidebar')}
              className="w-full justify-center"
            >
              {collapsed ? (
                <PanelLeftOpen aria-hidden />
              ) : (
                <>
                  <PanelLeftClose aria-hidden />
                  <span className="text-xs">{t('collapseSidebar')}</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </nav>

      <MobileDrawer sections={sections} locked={locked} />
    </>
  );
}

function SidebarLink({
  section,
  collapsed,
  locked,
  onNavigate,
}: {
  section: SidebarSection;
  collapsed: boolean;
  locked: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const active = pathname === section.href;

  // A section whose feature does not exist yet is shown, so the shape of the
  // product is visible, but it is not a link that goes nowhere.
  if (section.milestone) {
    return (
      <span
        className={cn(
          'flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-dashed border-border px-2.5 py-1.5 text-xs text-text-muted',
          collapsed && 'justify-center',
        )}
        title={`${section.label} · ${section.milestone}`}
      >
        <span className={cn('truncate', collapsed && 'sr-only')}>{section.label}</span>
        <span className={cn('font-mono text-[10px]', collapsed && 'sr-only')}>
          {section.milestone}
        </span>
      </span>
    );
  }

  return (
    <Link
      href={appRoute(section.href)}
      /*
        Every sidebar link is on screen at once, so the default would prefetch
        the whole project the moment it renders — six server renders, each
        several queries, queued ahead of the page the user actually asked for
        (docs/KNOWN_ISSUES.md K11). They are one click away and small.
      */
      prefetch={false}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-xs',
        active ? 'bg-primary-soft text-primary' : 'text-text-muted hover:bg-surface-2 hover:text-text',
        collapsed && 'justify-center',
      )}
    >
      <span className={cn('truncate', collapsed && 'sr-only')}>{section.label}</span>
      {/*
        While the project is locked the counts are withheld rather than shown
        as 0, which would read as "this section is empty".
      */}
      {section.count !== null && !locked ? (
        <span className={cn('font-mono text-text', collapsed && 'sr-only')}>
          {section.count}
        </span>
      ) : null}
    </Link>
  );
}

function MobileDrawer({
  sections,
  locked,
}: {
  sections: SidebarSection[];
  locked: boolean;
}) {
  const t = useTranslations('nav');
  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <div className="lg:hidden">
      <Button
        variant="outline"
        size="sm"
        onClick={() => dialog.current?.showModal()}
        className="m-2"
      >
        <PanelLeftOpen aria-hidden />
        {t('projectNav')}
      </Button>

      <dialog
        ref={dialog}
        aria-label={t('projectNav')}
        // `backdrop:` styles the browser's own backdrop; `open:` only applies
        // once showModal() has run, so the panel is not laid out when closed.
        className="m-0 h-dvh max-h-none w-72 max-w-[85vw] border-r border-border bg-surface p-0 text-text backdrop:bg-black/50 open:flex open:flex-col"
      >
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <span className="text-sm font-semibold">{t('projectNav')}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => dialog.current?.close()}
            aria-label={t('closeDrawer')}
          >
            <X aria-hidden />
          </Button>
        </div>

        <ul className="flex-1 space-y-0.5 overflow-y-auto p-2">
          {sections.map((section) => (
            <li key={section.key}>
              <SidebarLink
                section={section}
                collapsed={false}
                locked={locked}
                onNavigate={() => dialog.current?.close()}
              />
            </li>
          ))}
        </ul>
      </dialog>
    </div>
  );
}

/** Wraps the page content next to the sidebar. */
export function ShellContent({ children }: { children: ReactNode }) {
  return <div className="min-w-0 flex-1">{children}</div>;
}
