import { ArrowRight, CircleDashed, CircleCheck, ExternalLink } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';

import { LocaleSwitcher } from '@/shared/ui/locale-switcher';
import { ThemeToggle } from '@/shared/ui/theme-toggle';

const REPO_DOCS = 'https://github.com/evidenceflow/evidenceflow/blob/main/docs';

/*
  This list is the landing page's claim about itself, so it moves with every
  milestone. A page that still advertises a finished feature as missing — or
  worse, the reverse — is the first thing a reader will catch us on.
*/
const WORKS_NOW = [
  'db',
  'rls',
  'projects',
  'lock',
  'tabs',
  'dashboard',
  'i18n',
  'theme',
  'tokens',
  'tooling',
] as const;
const NOT_YET = ['auth', 'evidence', 'ai', 'split'] as const;

const DOC_LINKS = [
  { key: 'roadmapLink', href: `${REPO_DOCS}/ROADMAP.md` },
  { key: 'architectureLink', href: `${REPO_DOCS}/ARCHITECTURE.md` },
  { key: 'securityLink', href: `${REPO_DOCS}/SECURITY.md` },
] as const;

export default async function HomePage() {
  const tApp = await getTranslations('app');
  const t = await getTranslations('home');
  const tLegal = await getTranslations('legal');

  return (
    <div className="min-h-dvh bg-bg">
      <header className="sticky top-0 z-10 border-b border-border bg-bg/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-4xl items-center gap-3 px-6">
          <span
            aria-hidden="true"
            className="grid size-7 place-items-center rounded-[var(--radius-sm)] bg-primary text-sm font-bold text-primary-fg"
          >
            E
          </span>
          <span className="font-semibold tracking-tight">{tApp('name')}</span>
          <span className="ml-auto flex items-center gap-1">
            <LocaleSwitcher />
            <ThemeToggle />
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-12">
        <p className="font-mono text-xs uppercase tracking-widest text-accent">
          {t('phase')}
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">
          {tApp('description')}
        </h1>
        <p className="mt-2 font-mono text-sm text-text-muted">{tApp('tagline')}</p>

        <Link
          href="/projects"
          className="mt-6 inline-flex items-center gap-2 rounded-[var(--radius-sm)] bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:opacity-90"
        >
          {t('openApp')}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>

        <section className="mt-10 rounded-[var(--radius-lg)] border border-border bg-surface p-6">
          <h2 className="text-sm font-semibold">{t('statusHeading')}</h2>
          <p className="mt-2 text-sm leading-relaxed text-text-muted">
            {t('phaseNote')}
          </p>

          <div className="mt-6 grid gap-8 sm:grid-cols-2">
            <div>
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-success">
                <CircleCheck className="size-4" aria-hidden="true" />
                {t('worksNowHeading')}
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-text-muted">
                {WORKS_NOW.map((key) => (
                  <li key={key} className="flex gap-2">
                    <span aria-hidden="true" className="text-success">
                      ✓
                    </span>
                    <span>{t(`worksNow.${key}`)}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-warning">
                <CircleDashed className="size-4" aria-hidden="true" />
                {t('notYetHeading')}
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-text-muted">
                {NOT_YET.map((key) => (
                  <li key={key} className="flex gap-2">
                    <span aria-hidden="true" className="text-warning">
                      ◌
                    </span>
                    <span>{t(`notYet.${key}`)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className="mt-6 rounded-[var(--radius-lg)] border border-border bg-surface p-6">
          <h2 className="text-sm font-semibold">{t('docsHeading')}</h2>
          <p className="mt-2 text-sm text-text-muted">{t('docsNote')}</p>
          <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {DOC_LINKS.map(({ key, href }) => (
              <li key={key}>
                <a
                  href={href}
                  className="inline-flex items-center gap-1.5 text-primary underline-offset-4 hover:underline"
                  rel="noreferrer noopener"
                  target="_blank"
                >
                  {t(key)}
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </section>

        <footer className="mt-10 border-t border-border pt-6">
          <p className="text-xs leading-relaxed text-text-muted">
            {tLegal('aiDisclaimer')}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-text-muted">
            {tLegal('differenceDisclaimer')}
          </p>
        </footer>
      </main>
    </div>
  );
}
