import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';

import { EvidenceTable } from '../../evidence-table';
import { RegisterTab } from '../../tabs-provider';

import { orNotFound } from '@/server/not-found';
import { getCaseDetailView } from '@/server/services/cases';
import { Badge } from '@/shared/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/shared/ui/card';

interface PageProps {
  params: Promise<{ projectId: string; caseId: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { projectId, caseId } = await params;
  const view = await orNotFound(getCaseDetailView(projectId, caseId));
  return { title: view.case.name };
}

export default async function CasePage({ params }: PageProps) {
  const { projectId, caseId } = await params;

  const [t, tStatus, tPriority, tCommon] = await Promise.all([
    getTranslations('cases'),
    getTranslations('caseStatus'),
    getTranslations('priority'),
    getTranslations('common'),
  ]);

  const view = await orNotFound(getCaseDetailView(projectId, caseId));

  return (
    <div className="space-y-6">
      {/*
        The tab is titled with the case name, which is why the page registers
        it rather than the layout: only the page knows what it is showing.
      */}
      <RegisterTab
        type="case"
        title={view.case.name}
        href={`/projects/${projectId}/cases/${caseId}`}
      />

      <Link
        href={`/projects/${projectId}/cases`}
        className="inline-flex items-center gap-1.5 text-xs text-text-muted hover:text-text"
      >
        <ArrowLeft aria-hidden className="size-3.5" />
        {t('backToCases')}
      </Link>

      <header className="space-y-2">
        <h2 className="text-xl font-semibold text-text">{view.case.name}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral">{tStatus(view.case.status)}</Badge>
          <Badge tone={view.case.priority === 'urgent' ? 'danger' : 'info'}>
            {tPriority(view.case.priority)}
          </Badge>
          {view.case.caseNumber ? (
            <span className="font-mono text-xs text-text-muted">{view.case.caseNumber}</span>
          ) : null}
        </div>
        {view.case.description ? (
          <p className="max-w-2xl text-sm text-text-muted">{view.case.description}</p>
        ) : null}
      </header>

      <dl className="grid gap-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-text-muted">{t('typeLabel')}</dt>
          <dd className="mt-0.5 text-text">{view.case.caseType}</dd>
        </div>
        <div>
          <dt className="text-xs text-text-muted">{t('jurisdictionLabel')}</dt>
          <dd className="mt-0.5 text-text">{view.case.jurisdiction ?? tCommon('none')}</dd>
        </div>
        <div>
          <dt className="text-xs text-text-muted">{t('numberLabel')}</dt>
          <dd className="mt-0.5 font-mono text-text">
            {view.case.caseNumber ?? tCommon('none')}
          </dd>
        </div>
      </dl>

      <Card>
        <CardHeader>
          <CardTitle>{t('linkedEvidence')}</CardTitle>
        </CardHeader>
        <CardBody>
          {view.evidence.length === 0 ? (
            <p className="text-sm text-text-muted">{t('noLinkedEvidence')}</p>
          ) : (
            <EvidenceTable evidence={view.evidence} projectId={projectId} />
          )}
        </CardBody>
      </Card>
    </div>
  );
}
