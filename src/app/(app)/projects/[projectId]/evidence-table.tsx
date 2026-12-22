import { Download, FileX2 } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import type { EvidenceSummary } from '@/shared/types/evidence';
import { Badge } from '@/shared/ui/badge';
import {
  DocumentDate,
  ProcessingBadge,
  VerificationBadge,
} from '@/shared/ui/evidence-status';

/**
 * Binary units, because that is what a filesystem reports. Rounded to one
 * decimal: the exact byte count is in the database and helps nobody here.
 */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KiB', 'MiB', 'GiB'];
  let value = bytes / 1024;
  let unit = 0;

  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }

  return `${value.toFixed(1)} ${units[unit]}`;
}

export function EvidenceTable({
  evidence,
  projectId,
}: {
  evidence: EvidenceSummary[];
  projectId: string;
}) {
  const t = useTranslations('evidence');

  if (evidence.length === 0) {
    return <p className="text-sm text-text-muted">{t('empty')}</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs text-text-muted">
            <th scope="col" className="py-2 pr-4 font-medium">{t('numberColumn')}</th>
            <th scope="col" className="py-2 pr-4 font-medium">{t('titleColumn')}</th>
            <th scope="col" className="py-2 pr-4 font-medium">{t('dateColumn')}</th>
            <th scope="col" className="py-2 pr-4 font-medium">{t('verificationColumn')}</th>
            <th scope="col" className="py-2 pr-4 font-medium">{t('processingColumn')}</th>
            <th scope="col" className="py-2 pr-4 font-medium">{t('sizeColumn')}</th>
            <th scope="col" className="py-2 font-medium">{t('casesColumn')}</th>
          </tr>
        </thead>
        <tbody>
          {evidence.map((item) => (
            <tr key={item.id} className="border-b border-border/60 last:border-0">
              <td className="py-2.5 pr-4 font-mono text-xs text-text">
                {item.evidenceNumber}
              </td>
              <td className="py-2.5 pr-4">
                <Link
                  href={`/projects/${projectId}/evidence/${item.id}`}
                  className="text-text underline-offset-4 hover:underline"
                >
                  {item.title}
                </Link>
                {/*
                  Evidence rows can exist before a file does. Saying so is the
                  point: a row with no file is not a document you can open.
                */}
                {item.hasFile ? (
                  /*
                    The link carries the evidence id, never the storage key:
                    the key is a private path and is not selected by any query
                    that reaches the browser (docs/SECURITY.md T3).
                  */
                  <a
                    href={`/api/evidence/${item.id}/file`}
                    className="ml-2 inline-flex items-center gap-1 align-middle text-xs text-text-muted underline-offset-4 hover:text-text hover:underline"
                  >
                    <Download aria-hidden className="size-3" />
                    {t('download')}
                  </a>
                ) : (
                  <Badge tone="neutral" className="ml-2 align-middle" title={t('noFileHint')}>
                    <FileX2 aria-hidden />
                    {t('noFile')}
                  </Badge>
                )}
              </td>
              <td className="py-2.5 pr-4 font-mono text-xs">
                <DocumentDate
                  value={item.documentDate}
                  precision={item.documentDatePrecision}
                />
              </td>
              <td className="py-2.5 pr-4">
                <VerificationBadge status={item.verificationStatus} />
              </td>
              <td className="py-2.5 pr-4">
                <ProcessingBadge status={item.processingStatus} />
              </td>
              <td className="py-2.5 pr-4 font-mono text-xs text-text-muted">
                {item.fileSize === null ? '—' : formatBytes(item.fileSize)}
              </td>
              <td className="py-2.5 font-mono text-xs text-text-muted">{item.caseCount}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
