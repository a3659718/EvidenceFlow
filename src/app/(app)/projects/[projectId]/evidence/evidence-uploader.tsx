'use client';

import { AlertTriangle, CheckCircle2, CopyCheck, Upload, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useCallback, useId, useRef, useState } from 'react';

import { Button } from '@/shared/ui/button';
import { ACCEPT_ATTRIBUTE } from '@/shared/files/accepted-types';
import { cn } from '@/shared/utils/cn';

/**
 * Batch upload.
 *
 * `XMLHttpRequest` rather than `fetch`, for one reason: fetch cannot report
 * upload progress. A progress bar that jumps from 0 to 100 when the response
 * arrives is not a progress bar, and on a 60 MB scan over a slow line the
 * difference between "working" and "frozen" is the whole point of showing one.
 *
 * One request per file, in sequence. A batch in a single request would mean
 * one failure takes the rest with it, no per-file progress, and a body the
 * size of the whole batch held in memory at both ends.
 */
type ItemState =
  | { status: 'queued' }
  | { status: 'uploading'; percent: number }
  | { status: 'stored'; evidenceNumber: string }
  | { status: 'duplicate'; evidenceNumber: string }
  | { status: 'failed'; messageKey: string };

interface Item {
  id: string;
  file: File;
  state: ItemState;
}

const KNOWN_ERRORS = [
  'emptyFile',
  'fileTooLarge',
  'unsupportedType',
  'extensionMismatch',
  'noExtension',
  'noFile',
] as const;

function errorKey(payload: unknown): string {
  const message =
    typeof payload === 'object' && payload !== null && 'error' in payload
      ? (payload as { error?: { message?: string } }).error?.message
      : undefined;

  return KNOWN_ERRORS.includes(message as (typeof KNOWN_ERRORS)[number])
    ? (message as string)
    : 'generic';
}

export function EvidenceUploader({ projectId }: { projectId: string }) {
  const t = useTranslations('upload');
  const router = useRouter();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const busy = useRef(false);
  const pendingQueue = useRef<Item[]>([]);

  const update = useCallback((id: string, state: ItemState) => {
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, state } : item)),
    );
  }, []);

  const send = useCallback(
    (item: Item) =>
      new Promise<void>((resolve) => {
        const body = new FormData();
        body.append('file', item.file);

        const request = new XMLHttpRequest();
        request.open('POST', `/api/projects/${projectId}/evidence`);

        request.upload.addEventListener('progress', (event) => {
          if (!event.lengthComputable) return;
          update(item.id, {
            status: 'uploading',
            percent: Math.round((event.loaded / event.total) * 100),
          });
        });

        request.addEventListener('load', () => {
          let payload: unknown = null;
          try {
            payload = JSON.parse(request.responseText) as unknown;
          } catch {
            payload = null;
          }

          if (request.status >= 200 && request.status < 300) {
            const result = payload as { status: string; evidenceNumber: string };
            update(
              item.id,
              result.status === 'duplicate'
                ? { status: 'duplicate', evidenceNumber: result.evidenceNumber }
                : { status: 'stored', evidenceNumber: result.evidenceNumber },
            );
          } else {
            update(item.id, { status: 'failed', messageKey: errorKey(payload) });
          }

          resolve();
        });

        request.addEventListener('error', () => {
          update(item.id, { status: 'failed', messageKey: 'network' });
          resolve();
        });

        update(item.id, { status: 'uploading', percent: 0 });
        request.send(body);
      }),
    [projectId, update],
  );

  const drain = useCallback(
    async (added: Item[]) => {
      // New files join the batch that is already running rather than being
      // dropped. Returning early here used to lose them: after the last file
      // was sent the loop still had the processing request to make, so a
      // second drop a moment later found `busy` set and did nothing at all.
      pendingQueue.current.push(...added);
      if (busy.current) return;
      busy.current = true;

      try {
        // The outer loop is what picks up files dropped while the processing
        // request was in flight, without this callback having to call itself.
        while (pendingQueue.current.length > 0) {
          // Sequential on purpose: twenty parallel uploads would compete for
          // the same connection and make every progress bar useless.
          while (pendingQueue.current.length > 0) {
            const item = pendingQueue.current.shift();
            if (!item) break;
            await send(item);
          }

          // Nothing processes queued work on its own yet, so the upload asks
          // once. A failure here is not an upload failure: the files are
          // stored, and the queue can be run again from the panel below.
          try {
            await fetch(`/api/projects/${projectId}/jobs/run`, { method: 'POST' });
          } catch {
            // Reported by the processing panel, which reads the queue itself.
          }

          // The list behind this form is server-rendered, so it only changes
          // once the server is asked again.
          router.refresh();
        }
      } finally {
        busy.current = false;
      }
    },
    [projectId, router, send],
  );

  const accept = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return;

      const added: Item[] = Array.from(files).map((file, index) => ({
        id: `${Date.now()}-${index}-${file.name}`,
        file,
        state: { status: 'queued' },
      }));

      setItems((current) => [...current, ...added]);
      void drain(added);
    },
    [drain],
  );

  return (
    <div className="space-y-3">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          accept(event.dataTransfer.files);
        }}
        className={cn(
          'rounded-[var(--radius-md)] border border-dashed p-6 text-center transition-colors',
          dragging ? 'border-primary bg-primary-soft' : 'border-border-strong',
        )}
      >
        <Upload aria-hidden className="mx-auto size-5 text-text-muted" />
        <p className="mt-2 text-sm text-text">{t('dropHere')}</p>
        <p className="mt-1 text-xs text-text-muted">{t('accepted')}</p>

        {/*
          A real file input, labelled and reachable by keyboard. The drop zone
          is the shortcut, not the only way in.
        */}
        <label htmlFor={inputId} className="sr-only">
          {t('chooseFiles')}
        </label>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          multiple
          accept={ACCEPT_ATTRIBUTE}
          className="sr-only"
          onChange={(event) => {
            accept(event.target.files);
            event.target.value = '';
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => inputRef.current?.click()}
        >
          {t('chooseFiles')}
        </Button>
      </div>

      {items.length > 0 ? (
        <ul aria-label={t('queueLabel')} className="space-y-1.5">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-center gap-3 rounded-[var(--radius-sm)] border border-border px-3 py-2 text-xs"
            >
              <span className="min-w-0 flex-1 truncate text-text">{item.file.name}</span>
              <ItemStatus item={item} onRetry={() => void drain([item])} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ItemStatus({ item, onRetry }: { item: Item; onRetry: () => void }) {
  const t = useTranslations('upload');

  switch (item.state.status) {
    case 'queued':
      return <span className="text-text-muted">{t('queued')}</span>;

    case 'uploading':
      return (
        <span className="flex items-center gap-2 text-text-muted">
          <progress
            value={item.state.percent}
            max={100}
            aria-label={t('uploading')}
            className="h-1 w-24"
          />
          <span className="font-mono tabular-nums">{item.state.percent}%</span>
        </span>
      );

    case 'stored':
      return (
        <span className="flex items-center gap-1.5 text-success">
          <CheckCircle2 aria-hidden className="size-3.5" />
          {item.state.evidenceNumber}
        </span>
      );

    // Not an error: the same bytes are already filed, and saying which record
    // is more useful than refusing with a failure.
    case 'duplicate':
      return (
        <span className="flex items-center gap-1.5 text-text-muted">
          <CopyCheck aria-hidden className="size-3.5" />
          {t('duplicate', { number: item.state.evidenceNumber })}
        </span>
      );

    case 'failed':
      return (
        <span className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 text-error">
            <AlertTriangle aria-hidden className="size-3.5" />
            {t(`errors.${item.state.messageKey}` as 'errors.generic')}
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={onRetry}>
            {t('retry')}
          </Button>
        </span>
      );

    default:
      return <X aria-hidden className="size-3.5" />;
  }
}
