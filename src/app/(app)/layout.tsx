import { FolderKanban, Home, ShieldAlert } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';

import { getIdentity } from '@/server/auth/identity';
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
 * The multi-tab project workspace described in docs/UI_WIREFRAME.md is M5; this
 * is the plain navigation that precedes it.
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

          <nav className="flex items-center gap-1 text-sm">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-text-muted hover:bg-surface-2 hover:text-text"
            >
              <Home aria-hidden className="size-4" />
              {tNav('home')}
            </Link>
            <Link
              href="/projects"
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-text-muted hover:bg-surface-2 hover:text-text"
            >
              <FolderKanban aria-hidden className="size-4" />
              {tNav('projects')}
            </Link>
          </nav>

          <div className="ml-auto flex items-center gap-2">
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

      <main id="main" className="mx-auto max-w-6xl px-4 py-8">
        {children}
      </main>
    </div>
  );
}
