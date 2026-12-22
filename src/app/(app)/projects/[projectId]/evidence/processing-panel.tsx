'use client';

import { Loader2, RefreshCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';

import { Button } from '@/shared/ui/button';
import type { JobSummary } from '@/shared/types/job';

/**
 * Runs whatever is queued, and says what happened.
 *
 * There is no worker process, so the browser asks. The button is therefore
 * honest rather than decorative: it really is what makes processing happen,
 * and the counts it reports come back from the run.
 */
export function ProcessingPanel({
  projectId,
  jobs,
}: {
  projectId: string;
  jobs: JobSummary[];
}) {
  const t = useTranslations('processingQueue');
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ succeeded: number; failed: number } | null>(null);
  const [error, setError] = useState(false);

  const queued = jobs.filter((job) => job.status === 'queued' || job.status === 'running');
  const failed = jobs.filter((job) => job.status === 'failed');

  const run = useCallback(async () => {
    setRunning(true);
    setError(false);

    try {
      const response = await fetch(`/api/projects/${projectId}/jobs/run`, { method: 'POST' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const data = (await response.json()) as { succeeded: number; failed: number };
      setResult(data);
      router.refresh();
    } catch {
      setError(true);
    } finally {
      setRunning(false);
    }
  }, [projectId, router]);

  return (
    <div className="space-y-2">
      <p className="text-sm text-text-muted">
        {t('summary', { queued: queued.length, failed: failed.length })}
      </p>

      <Button variant="outline" size="sm" onClick={() => void run()} disabled={running}>
        {running ? <Loader2 aria-hidden className="animate-spin" /> : <RefreshCw aria-hidden />}
        {t('run')}
      </Button>

      {result ? (
        <p role="status" className="text-xs text-text-muted">
          {t('result', { succeeded: result.succeeded, failed: result.failed })}
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="text-xs text-error">
          {t('runFailed')}
        </p>
      ) : null}

      {failed.length > 0 ? (
        <ul className="space-y-1 border-t border-border pt-2">
          {failed.slice(0, 5).map((job) => (
            <li key={job.id} className="text-xs text-text-muted">
              {/* The worker's own message: a document this build cannot read
                  should say why, not just "failed". */}
              <span className="text-error">{t('jobFailed')}</span> {job.error}
            </li>
          ))}
        </ul>
      ) : null}

      <p className="text-[10px] text-text-muted">{t('noWorkerNotice')}</p>
    </div>
  );
}
