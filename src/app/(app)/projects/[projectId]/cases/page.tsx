import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { CreateCaseForm } from '../create-case-form';
import { RegisterTab } from '../tabs-provider';

import { orNotFound } from '@/server/not-found';
import { getProjectCasesView } from '@/server/services/projects';
import { Badge } from '@/shared/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/shared/ui/card';

interface PageProps {
  params: Promise<{ projectId: string }>;
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('cases');
  return { title: t('title') };
}

export default async function ProjectCasesPage({ params }: PageProps) {
  const { projectId } = await params;

  const [t, tStatus, tPriority, tEvidence, tNav] = await Promise.all([
    getTranslations('cases'),
    getTranslations('caseStatus'),
    getTranslations('priority'),
    getTranslations('evidence'),
    getTranslations('nav'),
  ]);

  const view = await orNotFound(getProjectCasesView(projectId));

  return (
    <div className="space-y-6">
      <RegisterTab type="cases" title={tNav('cases')} href={`/projects/${projectId}/cases`} />

      <h2 className="text-lg font-semibold text-text">{t('title')}</h2>

      <Card>
        <CardBody>
          {view.items.length === 0 ? (
            <p className="text-sm text-text-muted">{t('empty')}</p>
          ) : (
            <ul className="space-y-2">
              {view.items.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center gap-2 border-b border-border/60 pb-2 last:border-0 last:pb-0"
                >
                  <Link
                    href={`/projects/${projectId}/cases/${item.id}`}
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

      <Card>
        <CardHeader>
          <CardTitle>{t('newHeading')}</CardTitle>
        </CardHeader>
        <CardBody>
          <CreateCaseForm projectId={projectId} />
        </CardBody>
      </Card>
    </div>
  );
}
