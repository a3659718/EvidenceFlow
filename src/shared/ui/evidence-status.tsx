import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  CircleDashed,
  Clock,
  FileQuestion,
  Loader2,
  XCircle,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { Badge } from '@/shared/ui/badge';
import type {
  DatePrecision,
  ProcessingStatus,
  VerificationStatus,
} from '@/shared/types/evidence';

/**
 * Verification state.
 *
 * The four states are distinguished by colour *and* icon *and* text, because a
 * reader must never have to infer "disputed" from a hue. Note what these words
 * mean: `verified` says a human confirmed the document against its source, not
 * that its contents are true, and `disputed` records a discrepancy — neither is
 * a finding of forgery or fraud (docs/PRD.md §7).
 */
const VERIFICATION: Record<
  VerificationStatus,
  { tone: 'success' | 'neutral' | 'warning' | 'info'; icon: ReactNode }
> = {
  verified: { tone: 'success', icon: <CheckCircle2 aria-hidden /> },
  unverified: { tone: 'neutral', icon: <CircleDashed aria-hidden /> },
  disputed: { tone: 'warning', icon: <AlertTriangle aria-hidden /> },
  superseded: { tone: 'info', icon: <Archive aria-hidden /> },
};

export function VerificationBadge({ status }: { status: VerificationStatus }) {
  const t = useTranslations('verification');
  const { tone, icon } = VERIFICATION[status];

  return (
    <Badge tone={tone}>
      {icon}
      {t(status)}
    </Badge>
  );
}

const PROCESSING: Record<
  ProcessingStatus,
  { tone: 'success' | 'neutral' | 'warning' | 'danger' | 'info'; icon: ReactNode }
> = {
  pending: { tone: 'neutral', icon: <Clock aria-hidden /> },
  uploading: { tone: 'info', icon: <Loader2 aria-hidden /> },
  uploaded: { tone: 'info', icon: <Clock aria-hidden /> },
  processing: { tone: 'info', icon: <Loader2 aria-hidden /> },
  ocr_processing: { tone: 'info', icon: <Loader2 aria-hidden /> },
  ai_analysis: { tone: 'info', icon: <Loader2 aria-hidden /> },
  review_required: { tone: 'warning', icon: <FileQuestion aria-hidden /> },
  completed: { tone: 'success', icon: <CheckCircle2 aria-hidden /> },
  failed: { tone: 'danger', icon: <XCircle aria-hidden /> },
};

export function ProcessingBadge({ status }: { status: ProcessingStatus }) {
  const t = useTranslations('processing');
  const { tone, icon } = PROCESSING[status];

  return (
    <Badge tone={tone}>
      {icon}
      {t(status)}
    </Badge>
  );
}

/**
 * A date rendered only as precisely as it is known.
 *
 * A document dated "2019" is shown as 2019, never as 2019-01-01: padding a
 * partial date would invent precision the evidence does not carry.
 */
export function DocumentDate({
  value,
  precision,
}: {
  value: string | null;
  precision: DatePrecision;
}) {
  const t = useTranslations('common');

  if (!value || precision === 'unknown') {
    return <span className="text-text-muted">{t('dateUnknown')}</span>;
  }

  const [year, month, day] = value.slice(0, 10).split('-');

  if (precision === 'year') return <span>{year}</span>;
  if (precision === 'month') return <span>{`${year}-${month}`}</span>;

  return <span>{`${year}-${month}-${day}`}</span>;
}
