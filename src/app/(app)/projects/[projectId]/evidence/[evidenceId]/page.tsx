import { FileX2 } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { RegisterTab } from '../../tabs-provider';
import { DocumentWorkspace } from './document-workspace';

import { orNotFound } from '@/server/not-found';
import { getEvidenceDocumentView } from '@/server/services/evidence';
import { Card, CardBody } from '@/shared/ui/card';

interface PageProps {
  params: Promise<{ projectId: string; evidenceId: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { projectId, evidenceId } = await params;
  const view = await orNotFound(getEvidenceDocumentView(projectId, evidenceId));
  return { title: `${view.evidence.evidenceNumber} ${view.evidence.title}` };
}

/**
 * One piece of evidence, with its document open.
 *
 * The file is not embedded in this page: the viewer fetches it from the
 * authorized download route, so the bytes are never inlined into HTML that a
 * cache or a log could keep.
 */
export default async function EvidencePage({ params }: PageProps) {
  const { projectId, evidenceId } = await params;

  const [t, tEvidence] = await Promise.all([
    getTranslations('viewer'),
    getTranslations('evidence'),
  ]);

  const view = await orNotFound(getEvidenceDocumentView(projectId, evidenceId));
  const { evidence: detail, annotations, citations, canWrite } = view;
  const isPdf = detail.mimeType === 'application/pdf';

  return (
    <div className="space-y-4">
      <RegisterTab
        type="document"
        title={`${detail.evidenceNumber} ${detail.title}`}
        href={`/projects/${projectId}/evidence/${evidenceId}`}
      />

      <header className="space-y-1">
        <Link
          href={`/projects/${projectId}/evidence`}
          className="text-xs text-text-muted underline-offset-4 hover:underline"
        >
          ← {tEvidence('title')}
        </Link>
        <h2 className="flex flex-wrap items-baseline gap-2 text-lg font-semibold text-text">
          <span className="font-mono text-sm text-text-muted">{detail.evidenceNumber}</span>
          {detail.title}
        </h2>
        {/*
          The hash is shown with what it means, never on its own: it proves the
          file has not changed since it arrived, and nothing about whether its
          contents are true (docs/PRD.md §7).
        */}
        {detail.sha256 ? (
          <p className="font-mono text-[10px] break-all text-text-muted">
            SHA-256 {detail.sha256}
          </p>
        ) : null}
      </header>

      {!detail.hasFile ? (
        <Card>
          <CardBody className="flex items-center gap-2 text-sm text-text-muted">
            <FileX2 aria-hidden className="size-4" />
            {tEvidence('noFileHint')}
          </CardBody>
        </Card>
      ) : !isPdf ? (
        /*
          Images and text have no viewer yet. Saying so, and offering the
          download, beats an empty frame that looks broken.
        */
        <Card>
          <CardBody className="space-y-2 text-sm text-text-muted">
            <p>{t('noViewerForType', { type: detail.mimeType ?? 'unknown' })}</p>
            <a
              href={`/api/evidence/${evidenceId}/file`}
              className="text-xs text-text underline-offset-4 hover:underline"
            >
              {tEvidence('download')}
            </a>
          </CardBody>
        </Card>
      ) : (
        <DocumentWorkspace
          projectId={projectId}
          evidenceId={evidenceId}
          fileUrl={`/api/evidence/${evidenceId}/file`}
          initialAnnotations={annotations}
          initialCitations={citations}
          canWrite={canWrite}
        />
      )}
    </div>
  );
}
