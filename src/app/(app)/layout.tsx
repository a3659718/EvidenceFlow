import { FolderKanban, Home, LayoutDashboard, ShieldAlert } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';

import { WorkspaceSwitcher } from './workspace-switcher';

import { getIdentity } from '@/server/auth/identity';
import { getWorkspaceContext } from '@/server/services/workspace';
import { LocaleSwitcher } from '@/shared/ui/locale-switcher';
import { ThemeToggle } from '@/shared/ui/theme-toggle';

/**
 * Everything under this layout is per-user data behind an authorization check,
 * so none of it may be prerendered or cached at the edge.
 */
export const dynamic = 'force-dynamic';

/**
 * The application shell.
 *
 * Global navigation and the workspace in scope. The per-project shell — the
 * sidebar and tab strip — lives in the project layout, because tabs belong to
 * one project and must not survive a move to another (docs/ARCHITECTURE.md §7).
 */
export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const [t, tNav, tDev] = await Promise.all([
    getTranslations('app'),
    getTranslations('nav'),
    getTranslations('dev'),
  ]);
  const identity = await getIdentity();
  // A signed-out request renders the shell without a workspace rather than
  // failing: the page inside is what decides whether it needs an identity.
  const workspace = identity
    ? await getWorkspaceContext()
    : { workspaces: [], current: null };

  return (
    <div className="min-h-dvh bg-bg-subtle">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-[var(--radius-sm)] focus:bg-surface focus:px-3 focus:py-2 focus:text-sm"
      >
        {tNav('skipToContent')}
      </a>

      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
          <Link href="/" className="text-sm font-semibold text-text">
            {t('name')}
          </Link>

          <nav className="flex min-w-0 items-center gap-0.5 text-sm sm:gap-1">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2 py-1.5 text-text-muted hover:bg-surface-2 hover:text-text sm:px-2.5"
            >
              <Home aria-hidden className="size-4" />
              <span className="sr-only sm:not-sr-only">{tNav('home')}</span>
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2 py-1.5 text-text-muted hover:bg-surface-2 hover:text-text sm:px-2.5"
            >
              <LayoutDashboard aria-hidden className="size-4" />
              <span className="sr-only sm:not-sr-only">{tNav('dashboard')}</span>
            </Link>
            <Link
              href="/projects"
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2 py-1.5 text-text-muted hover:bg-surface-2 hover:text-text sm:px-2.5"
            >
              <FolderKanban aria-hidden className="size-4" />
              <span className="sr-only sm:not-sr-only">{tNav('projects')}</span>
            </Link>
          </nav>

          {/*
            Hidden on a phone, where the row has no space for it. The workspace
            in scope is still named on the pages whose figures depend on it —
            the project list and the dashboard — so nothing is left unsaid.
          */}
          <div className="hidden min-w-0 sm:flex">
            <WorkspaceSwitcher
              workspaces={workspace.workspaces.map((item) => ({
                id: item.id,
                name: item.name,
                projectCount: item.projectCount,
              }))}
              currentId={workspace.current?.id ?? null}
            />
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-2">
            <LocaleSwitcher />
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/*
        The stand-in identity is stated on every page of the app, not buried in
        a settings screen. Presenting it as a real session would misrepresent
        what has been built.
      */}
      {identity?.isLocalStub ? (
        <div className="border-b border-warning/40 bg-warning/10">
          <div className="mx-auto flex max-w-6xl items-start gap-3 px-4 py-2.5 text-xs text-text">
            <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
            <div className="space-y-1">
              <p>
                <strong className="font-semibold">{tDev('localIdentityTitle')}</strong>{' '}
                {tDev('localIdentityBody')}
              </p>
              <p className="font-mono text-text-muted">
                {tDev('localIdentityAs')}: {identity.email}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      <main id="main" className="mx-auto max-w-7xl px-4 py-8">
        {children}
      </main>
    </div>
  );
}
