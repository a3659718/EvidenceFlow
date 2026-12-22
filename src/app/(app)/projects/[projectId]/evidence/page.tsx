import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { EvidenceTable } from '../evidence-table';
import { RegisterTab } from '../tabs-provider';
import { EvidenceUploader } from './evidence-uploader';

import { orNotFound } from '@/server/not-found';
import { getProjectEvidenceView } from '@/server/services/projects';
import { Card, CardBody, CardHeader, CardTitle } from '@/shared/ui/card';

interface PageProps {
  params: Promise<{ projectId: string }>;
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('evidence');
  return { title: t('title') };
}

export default async function ProjectEvidencePage({ params }: PageProps) {
  const { projectId } = await params;

  const [t, tNav, tUpload] = await Promise.all([
    getTranslations('evidence'),
    getTranslations('nav'),
    getTranslations('upload'),
  ]);

  const view = await orNotFound(getProjectEvidenceView(projectId));

  return (
    <div className="space-y-6">
      <RegisterTab
        type="evidence"
        title={tNav('evidence')}
        href={`/projects/${projectId}/evidence`}
      />

      <h2 className="text-lg font-semibold text-text">{t('title')}</h2>

      <Card>
        <CardHeader>
          <CardTitle>{tUpload('heading')}</CardTitle>
        </CardHeader>
        <CardBody className="space-y-3">
          <EvidenceUploader projectId={projectId} />
          <p className="text-xs text-text-muted">{tUpload('hashNotice')}</p>
        </CardBody>
      </Card>

      <Card>
        <CardBody>
          <EvidenceTable evidence={view.items} projectId={projectId} />
        </CardBody>
      </Card>
    </div>
  );
}
