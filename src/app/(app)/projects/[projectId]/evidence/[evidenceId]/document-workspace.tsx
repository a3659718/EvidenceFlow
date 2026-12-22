'use client';

import { Highlighter, Quote, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useRef, useState, useTransition } from 'react';

import {
  createAnnotationAction,
  createCitationAction,
  deleteAnnotationAction,
} from './actions';

import {
  HIGHLIGHT_COLORS,
  type AnnotationSummary,
  type CitationSummary,
  type HighlightColor,
} from '@/shared/types/annotation';
import { PdfViewer, type PdfViewerHandle, type PendingSelection } from '@/shared/pdf/pdf-viewer';
import { Button } from '@/shared/ui/button';
import { Input, Label } from '@/shared/ui/field';
import { cn } from '@/shared/utils/cn';

/**
 * The document and what has been said about it.
 *
 * Highlights and citations are kept in client state after each action rather
 * than re-fetching the page: the viewer holds a parsed PDF and a scroll
 * position, and throwing those away to add one row would be felt on every
 * highlight.
 */
export function DocumentWorkspace({
  projectId,
  evidenceId,
  fileUrl,
  initialAnnotations,
  initialCitations,
  canWrite,
}: {
  projectId: string;
  evidenceId: string;
  fileUrl: string;
  initialAnnotations: AnnotationSummary[];
  initialCitations: CitationSummary[];
  canWrite: boolean;
}) {
  const t = useTranslations('viewer');
  const [annotations, setAnnotations] = useState(initialAnnotations);
  const [citations, setCitations] = useState(initialCitations);
  const [pending, setPending] = useState<PendingSelection | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [color, setColor] = useState<HighlightColor>('amber');
  const [printedPage, setPrintedPage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();

  const viewer = useRef<PdfViewerHandle>(null);

  const highlight = useCallback(() => {
    if (!pending) return;

    startTransition(async () => {
      const result = await createAnnotationAction({
        projectId,
        evidenceId,
        pdfPage: pending.pdfPage,
        color,
        rects: pending.rects,
        selectedText: pending.text,
      });

      if (!result.ok) {
        setError(result.code);
        return;
      }

      setAnnotations((current) => [...current, result.data]);
      setActive(result.data.id);
      setPending(null);
      setError(null);
      window.getSelection()?.removeAllRanges();
    });
  }, [color, evidenceId, pending, projectId]);

  const cite = useCallback(
    (annotationId: string) => {
      startTransition(async () => {
        const result = await createCitationAction({
          projectId,
          annotationId,
          printedPage: printedPage.trim() || undefined,
        });

        if (!result.ok) {
          setError(result.code);
          return;
        }

        setCitations((current) => [...current, result.data]);
        setAnnotations((current) =>
          current.map((item) =>
            item.id === annotationId ? { ...item, hasCitation: true } : item,
          ),
        );
        setPrintedPage('');
        setError(null);
      });
    },
    [printedPage, projectId],
  );

  const remove = useCallback((annotationId: string) => {
    startTransition(async () => {
      const result = await deleteAnnotationAction(projectId, annotationId);
      if (!result.ok) {
        setError(result.code);
        return;
      }
      setAnnotations((current) => current.filter((item) => item.id !== annotationId));
    });
  }, [projectId]);

  /** Jumping to a citation is the point of recording the page on it. */
  const jumpTo = useCallback((annotationId: string | null, pdfPage: number | null) => {
    if (pdfPage !== null) viewer.current?.goToPage(pdfPage);
    setActive(annotationId);
  }, []);

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <div className="min-w-0">
        <PdfViewer
          ref={viewer}
          fileUrl={fileUrl}
          annotations={annotations}
          activeAnnotationId={active}
          onSelect={setPending}
        />
      </div>

      <aside className="space-y-4">
        {canWrite ? (
          <section
            className="space-y-2 rounded-[var(--radius-md)] border border-border bg-surface p-3"
            aria-label={t('newHighlight')}
          >
            <h2 className="text-xs font-semibold text-text">{t('newHighlight')}</h2>

            {pending ? (
              <>
                <p className="line-clamp-3 rounded-[var(--radius-sm)] bg-surface-2 p-2 text-xs text-text-muted">
                  {pending.text}
                </p>

                <div className="flex items-center gap-1.5">
                  {HIGHLIGHT_COLORS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-label={t(`colors.${option}`)}
                      aria-pressed={color === option}
                      onClick={() => setColor(option)}
                      className={cn(
                        'size-5 rounded-full border',
                        SWATCH[option],
                        color === option ? 'ring-2 ring-primary' : 'border-border',
                      )}
                    />
                  ))}
                </div>

                <Button size="sm" onClick={highlight} disabled={busy} variant="primary">
                  <Highlighter aria-hidden />
                  {t('saveHighlight')}
                </Button>
              </>
            ) : (
              <p className="text-xs text-text-muted">{t('selectToHighlight')}</p>
            )}
          </section>
        ) : null}

        <section
          className="space-y-2 rounded-[var(--radius-md)] border border-border bg-surface p-3"
          aria-label={t('highlights')}
        >
          <h2 className="text-xs font-semibold text-text">
            {t('highlights')} <span className="font-mono text-text-muted">{annotations.length}</span>
          </h2>

          {annotations.length === 0 ? (
            <p className="text-xs text-text-muted">{t('noHighlights')}</p>
          ) : (
            <ul className="space-y-2">
              {annotations.map((annotation) => (
                <li key={annotation.id} className="space-y-1 border-b border-border/60 pb-2 last:border-0">
                  <button
                    type="button"
                    onClick={() => jumpTo(annotation.id, annotation.pdfPage)}
                    className="block w-full text-left"
                  >
                    <span className="font-mono text-[10px] text-text-muted">
                      {t('pageShort', { page: annotation.pdfPage })}
                    </span>
                    <span className="line-clamp-2 block text-xs text-text">
                      {annotation.selectedText}
                    </span>
                  </button>

                  {canWrite ? (
                    <div className="flex items-center gap-1">
                      {annotation.hasCitation ? (
                        <span className="text-[10px] text-text-muted">{t('cited')}</span>
                      ) : (
                        <Button size="sm" variant="ghost" onClick={() => cite(annotation.id)} disabled={busy}>
                          <Quote aria-hidden />
                          {t('cite')}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => remove(annotation.id)}
                        disabled={busy}
                        aria-label={t('deleteHighlight')}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          {canWrite && annotations.length > 0 ? (
            <div className="space-y-1 border-t border-border pt-2">
              <Label htmlFor="printed-page">{t('printedPageLabel')}</Label>
              <Input
                id="printed-page"
                value={printedPage}
                onChange={(event) => setPrintedPage(event.target.value)}
                placeholder={t('printedPagePlaceholder')}
                maxLength={40}
              />
              <p className="text-[10px] text-text-muted">{t('printedPageHint')}</p>
            </div>
          ) : null}
        </section>

        <section
          className="space-y-2 rounded-[var(--radius-md)] border border-border bg-surface p-3"
          aria-label={t('citations')}
        >
          <h2 className="text-xs font-semibold text-text">
            {t('citations')} <span className="font-mono text-text-muted">{citations.length}</span>
          </h2>

          {citations.length === 0 ? (
            <p className="text-xs text-text-muted">{t('noCitations')}</p>
          ) : (
            <ul className="space-y-2">
              {citations.map((citation) => (
                <li key={citation.id}>
                  <button
                    type="button"
                    onClick={() => jumpTo(citation.annotationId, citation.pdfPage)}
                    className="block w-full text-left"
                  >
                    <span className="font-mono text-[10px] text-primary">{citation.label}</span>
                    <span className="line-clamp-2 block text-xs text-text-muted">
                      {citation.quote}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {error ? (
          <p role="alert" className="text-xs text-error">
            {t(`errors.${error}` as 'errors.FORBIDDEN')}
          </p>
        ) : null}
      </aside>
    </div>
  );
}

const SWATCH: Record<HighlightColor, string> = {
  amber: 'bg-amber-300',
  green: 'bg-emerald-300',
  blue: 'bg-sky-300',
  pink: 'bg-pink-300',
};
