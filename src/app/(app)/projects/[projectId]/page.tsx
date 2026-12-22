import { Lock } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { RegisterTab } from './tabs-provider';
import { UnlockForm } from './unlock-form';

import { orNotFound } from '@/server/not-found';
import { getProjectDetailView } from '@/server/services/projects';
import { Badge } from '@/shared/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/shared/ui/card';
import { DocumentDate } from '@/shared/ui/evidence-status';

interface PageProps {
  params: Promise<{ projectId: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { projectId } = await params;
  const view = await orNotFound(getProjectDetailView(projectId));
  return { title: view.project.name };
}

/** How many rows the overview shows before pointing at the full list. */
const PREVIEW = 5;

export default async function ProjectPage({ params }: PageProps) {
  const { projectId } = await params;

  const [t, tCases, tEvidence, tStatus, tPriority, tLegal, tNav] = await Promise.all([
    getTranslations('projects'),
    getTranslations('cases'),
    getTranslations('evidence'),
    getTranslations('caseStatus'),
    getTranslations('priority'),
    getTranslations('legal'),
    getTranslations('nav'),
  ]);

  const view = await orNotFound(getProjectDetailView(projectId));
  const { project } = view;

  if (view.state === 'locked') {
    // No tab is registered while locked: a tab's title would name a case, and
    // the whole point of the lock is that those names are not available.
    return (
      <Card>
        <CardBody className="space-y-3">
          <div className="flex items-center gap-2">
            <Lock aria-hidden className="size-4 text-warning" />
            <h2 className="text-sm font-semibold text-text">{t('lockedHeading')}</h2>
          </div>
          <p className="text-sm text-text-muted">{t('lockedBody')}</p>
          <p className="text-xs text-text-muted">{tLegal('lockDisclaimer')}</p>
          <UnlockForm projectId={project.id} />
        </CardBody>
      </Card>
    );
  }

  const base = `/projects/${project.id}`;

  return (
    <div className="space-y-6">
      <RegisterTab type="overview" title={tNav('overview')} href={base} />

      <section className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardBody>
            <p className="text-xs text-text-muted">{t('caseCount')}</p>
            <p className="mt-1 font-mono text-2xl text-text">{view.cases.length}</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <p className="text-xs text-text-muted">{t('evidenceCount')}</p>
            <p className="mt-1 font-mono text-2xl text-text">{view.evidence.length}</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <p className="text-xs text-text-muted">{tEvidence('processingColumn')}</p>
            <ul className="mt-1 space-y-0.5 text-xs text-text-muted">
              {Object.entries(view.processingCounts).map(([status, count]) => (
                <li key={status} className="flex justify-between gap-4">
                  <span className="font-mono">{status}</span>
                  <span className="font-mono text-text">{count}</span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      </section>

      <Card>
        <CardHeader className="flex items-center justify-between gap-3">
          <CardTitle>{tCases('title')}</CardTitle>
          <Link
            href={`/projects/${project.id}/cases`}
            className="text-xs text-text-muted underline-offset-4 hover:underline"
          >
            {t('viewAll')}
          </Link>
        </CardHeader>
        <CardBody>
          {view.cases.length === 0 ? (
            <p className="text-sm text-text-muted">{tCases('empty')}</p>
          ) : (
            <ul className="space-y-2">
              {view.cases.slice(0, PREVIEW).map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center gap-2 border-b border-border/60 pb-2 last:border-0 last:pb-0"
                >
                  <Link
                    href={`/projects/${project.id}/cases/${item.id}`}
                    className="text-sm text-text underline-offset-4 hover:underline"
                  >
                    {item.name}
                  </Link>
                  <Badge tone="neutral">{tStatus(item.status)}</Badge>
                  <Badge tone={item.priority === 'urgent' ? 'danger' : 'info'}>
                    {tPriority(item.priority)}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader className="flex items-center justify-between gap-3">
          <CardTitle>{tEvidence('title')}</CardTitle>
          <Link
            href={`/projects/${project.id}/evidence`}
            className="text-xs text-text-muted underline-offset-4 hover:underline"
          >
            {t('viewAll')}
          </Link>
        </CardHeader>
        <CardBody>
          {view.evidence.length === 0 ? (
            <p className="text-sm text-text-muted">{tEvidence('empty')}</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {view.evidence.slice(0, PREVIEW).map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-xs text-text-muted">
                    {item.evidenceNumber}
                  </span>
                  <span className="truncate text-text">{item.title}</span>
                  <span className="ml-auto text-xs text-text-muted">
                    <DocumentDate
                      value={item.documentDate}
                      precision={item.documentDatePrecision}
                    />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
