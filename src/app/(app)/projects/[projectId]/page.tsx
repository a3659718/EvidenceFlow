import { Lock, LockOpen } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { CreateCaseForm } from './create-case-form';
import { EvidenceTable } from './evidence-table';
import { UnlockForm } from './unlock-form';

import { orNotFound } from '@/server/not-found';
import { getProjectDetailView } from '@/server/services/projects';
import { Badge } from '@/shared/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/shared/ui/card';
import { NotImplemented } from '@/shared/ui/not-implemented';
import Link from 'next/link';

interface PageProps {
  params: Promise<{ projectId: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { projectId } = await params;
  const view = await orNotFound(getProjectDetailView(projectId));
  return { title: view.project.name };
}

export default async function ProjectPage({ params }: PageProps) {
  const { projectId } = await params;

  const [t, tCases, tEvidence, tStatus, tPriority, tLegal, tLock] = await Promise.all([
    getTranslations('projects'),
    getTranslations('cases'),
    getTranslations('evidence'),
    getTranslations('caseStatus'),
    getTranslations('priority'),
    getTranslations('legal'),
    getTranslations('lock'),
  ]);

  const view = await orNotFound(getProjectDetailView(projectId));
  const { project } = view;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-text">{project.name}</h1>
          {project.description ? (
            <p className="mt-1 max-w-2xl text-sm text-text-muted">{project.description}</p>
          ) : null}
        </div>
        <Link
          href={`/projects/${project.id}/security`}
          className="flex items-center gap-1.5 text-xs text-text-muted underline-offset-4 hover:underline"
        >
          {project.isLocked ? (
            <Lock aria-hidden className="size-3.5 text-warning" />
          ) : (
            <LockOpen aria-hidden className="size-3.5" />
          )}
          {tLock('settingsLink')}
        </Link>
      </header>

      {view.state === 'locked' ? (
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
      ) : (
        <>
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

          <section>
            <Card>
              <CardHeader>
                <CardTitle>{tCases('title')}</CardTitle>
              </CardHeader>
              <CardBody>
                {view.cases.length === 0 ? (
                  <p className="text-sm text-text-muted">{tCases('empty')}</p>
                ) : (
                  <ul className="space-y-2">
                    {view.cases.map((item) => (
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
                        {item.caseNumber ? (
                          <span className="font-mono text-xs text-text-muted">
                            {item.caseNumber}
                          </span>
                        ) : null}
                        <Badge tone="neutral">{tStatus(item.status)}</Badge>
                        <Badge tone={item.priority === 'urgent' ? 'danger' : 'info'}>
                          {tPriority(item.priority)}
                        </Badge>
                        <span className="ml-auto font-mono text-xs text-text-muted">
                          {tEvidence('title')} {item.evidenceCount}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>
          </section>

          <section>
            <Card>
              <CardHeader>
                <CardTitle>{tEvidence('title')}</CardTitle>
              </CardHeader>
              <CardBody className="space-y-4">
                <EvidenceTable evidence={view.evidence} />
                <NotImplemented milestone="M6–M7">{tEvidence('noFileHint')}</NotImplemented>
              </CardBody>
            </Card>
          </section>

          <section>
            <Card>
              <CardHeader>
                <CardTitle>{tCases('newHeading')}</CardTitle>
              </CardHeader>
              <CardBody>
                <CreateCaseForm projectId={project.id} />
              </CardBody>
            </Card>
          </section>
        </>
      )}
    </div>
  );
}
