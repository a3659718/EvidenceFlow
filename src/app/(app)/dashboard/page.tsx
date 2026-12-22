import { FolderKanban, Lock, ShieldQuestion } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { getDashboardView } from '@/server/services/dashboard';
import { Badge } from '@/shared/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/shared/ui/card';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard');
  return { title: t('title') };
}

interface PageProps {
  searchParams: Promise<{ workspace?: string }>;
}

export default async function DashboardPage({ searchParams }: PageProps) {
  const { workspace } = await searchParams;

  const [t, tProjects, tStatus] = await Promise.all([
    getTranslations('dashboard'),
    getTranslations('projects'),
    getTranslations('projectStatus'),
  ]);

  const view = await getDashboardView(workspace);
  const { totals } = view;

  const figures = [
    { key: 'projects', value: totals.projects },
    { key: 'cases', value: totals.cases },
    { key: 'evidence', value: totals.evidence },
    { key: 'openCases', value: totals.openCases },
  ] as const;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold text-text">{t('title')}</h1>
        <p className="text-sm text-text-muted">
          {view.workspace ? t('scope', { workspace: view.workspace.name }) : t('noWorkspace')}
        </p>
      </header>

      {/*
        Locked projects contribute nothing to the figures below, because the
        database refuses their rows. Saying so is the difference between an
        incomplete total and a wrong one (docs/PRD.md §2).
      */}
      {totals.lockedProjects > 0 ? (
        <p className="flex items-start gap-2 rounded-[var(--radius-sm)] border border-warning/40 bg-warning/10 p-3 text-xs text-text">
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>{t('lockedExcluded', { count: totals.lockedProjects })}</span>
        </p>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {figures.map((figure) => (
          <Card key={figure.key}>
            <CardBody>
              <p className="text-xs text-text-muted">{t(`figures.${figure.key}`)}</p>
              <p className="mt-1 font-mono text-2xl text-text">{figure.value}</p>
            </CardBody>
          </Card>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t('attentionHeading')}</CardTitle>
          </CardHeader>
          <CardBody>
            <dl className="space-y-2 text-sm">
              <div className="flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-text-muted">
                  <ShieldQuestion aria-hidden className="size-4" />
                  {t('unverified')}
                </dt>
                <dd className="font-mono text-text">{totals.unverifiedEvidence}</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-text-muted">{t('withoutFile')}</dt>
                <dd className="font-mono text-text">{totals.evidenceWithoutFile}</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-text-muted">{t('archived')}</dt>
                <dd className="font-mono text-text">{totals.archivedProjects}</dd>
              </div>
            </dl>

            {/*
              The processing breakdown is the real state of the queue. With no
              upload pipeline yet (M6–M8) every record sits at `pending`, and
              showing that is more useful than hiding an empty section.
            */}
            {Object.keys(view.processing).length > 0 ? (
              <ul className="mt-4 space-y-1 border-t border-border pt-3 text-xs">
                {Object.entries(view.processing).map(([status, count]) => (
                  <li key={status} className="flex justify-between gap-4">
                    <span className="font-mono text-text-muted">{status}</span>
                    <span className="font-mono text-text">{count}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </CardBody>
        </Card>

        <Card>
          <CardHeader className="flex items-center justify-between gap-3">
            <CardTitle>{t('recentHeading')}</CardTitle>
            <Link
              href="/projects"
              className="text-xs text-text-muted underline-offset-4 hover:underline"
            >
              {tProjects('viewAll')}
            </Link>
          </CardHeader>
          <CardBody>
            {view.recentProjects.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-text-muted">
                <FolderKanban aria-hidden className="size-4" />
                {tProjects('empty')}
              </p>
            ) : (
              <ul className="space-y-2">
                {view.recentProjects.map((project) => (
                  <li key={project.id} className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/projects/${project.id}`}
                      className="text-sm text-text underline-offset-4 hover:underline"
                    >
                      {project.name}
                    </Link>
                    <Badge tone="neutral">{tStatus(project.status)}</Badge>
                    {project.isLocked ? (
                      <Badge tone="warning">
                        <Lock aria-hidden />
                        {tProjects('locked')}
                      </Badge>
                    ) : null}
                    <span className="ml-auto font-mono text-xs text-text-muted">
                      {project.updatedAt.slice(0, 10)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
