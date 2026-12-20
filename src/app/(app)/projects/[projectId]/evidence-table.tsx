import { FileX2 } from 'lucide-react';
import { useTranslations } from 'next-intl';

import type { EvidenceSummary } from '@/shared/types/evidence';
import { Badge } from '@/shared/ui/badge';
import {
  DocumentDate,
  ProcessingBadge,
  VerificationBadge,
} from '@/shared/ui/evidence-status';

export function EvidenceTable({ evidence }: { evidence: EvidenceSummary[] }) {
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
                <span className="text-text">{item.title}</span>
                {/*
                  Evidence rows can exist before a file does. Saying so is the
                  point: a row with no file is not a document you can open.
                */}
                {!item.hasFile ? (
                  <Badge tone="neutral" className="ml-2 align-middle" title={t('noFileHint')}>
                    <FileX2 aria-hidden />
                    {t('noFile')}
                  </Badge>
                ) : null}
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
              <td className="py-2.5 font-mono text-xs text-text-muted">{item.caseCount}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
