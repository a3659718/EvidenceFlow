'use client';

import { ChevronLeft, ChevronRight, Loader2, ZoomIn, ZoomOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from 'react';
import type { PageViewport, PDFDocumentProxy } from 'pdfjs-dist';

import { loadPdf } from './load-document';
import { rectToStyle, selectionToRects } from './selection';

import type { AnnotationSummary, Rect } from '@/shared/types/annotation';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/utils/cn';

/**
 * A PDF viewer with a text layer and highlights.
 *
 * One page at a time, rendered to a canvas, with PDF.js's own text layer
 * positioned invisibly on top so the browser's native selection works — that
 * is what makes a highlight come from a real text selection rather than from
 * dragging a box and hoping.
 *
 * The annotation layer is deliberately not rendered; see `load-document.ts`.
 */
const ZOOM_STEPS = [0.75, 1, 1.25, 1.5, 2, 3] as const;

export interface PdfViewerHandle {
  goToPage: (page: number) => void;
}

export interface PendingSelection {
  pdfPage: number;
  rects: Rect[];
  text: string;
}

export function PdfViewer({
  fileUrl,
  annotations,
  onSelect,
  activeAnnotationId,
  ref,
}: {
  fileUrl: string;
  annotations: AnnotationSummary[];
  onSelect: (selection: PendingSelection | null) => void;
  activeAnnotationId: string | null;
  ref?: Ref<PdfViewerHandle>;
}) {
  const t = useTranslations('viewer');
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [zoomIndex, setZoomIndex] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [viewport, setViewport] = useState<PageViewport | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);

  useImperativeHandle(ref, () => ({
    goToPage(target: number) {
      setPage((current) => {
        const total = doc?.numPages ?? current;
        return Math.min(Math.max(target, 1), total);
      });
    },
  }), [doc]);

  // Load the file once. The bytes come through the authorized download route,
  // so the worker never sees a URL and cannot fetch anything itself.
  useEffect(() => {
    let cancelled = false;
    let loaded: PDFDocumentProxy | null = null;

    void (async () => {
      try {
        const response = await fetch(fileUrl);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const document_ = await loadPdf(await response.arrayBuffer());
        if (cancelled) {
          // Teardown lives on the loading task, not the document proxy; it is
          // what shuts the worker down.
          void document_.loadingTask.destroy();
          return;
        }

        loaded = document_;
        setDoc(document_);
      } catch {
        if (!cancelled) setError('loadFailed');
      }
    })();

    return () => {
      cancelled = true;
      void loaded?.loadingTask.destroy();
    };
  }, [fileUrl]);

  const scale = ZOOM_STEPS[zoomIndex] ?? 1;

  // Render the current page whenever it, or the zoom, changes.
  useEffect(() => {
    if (!doc) return undefined;

    let cancelled = false;
    const canvas = canvasRef.current;
    const textLayer = textLayerRef.current;
    if (!canvas || !textLayer) return undefined;

    void (async () => {
      const pdfPage = await doc.getPage(page);
      if (cancelled) return;

      const pageViewport = pdfPage.getViewport({ scale });
      const context = canvas.getContext('2d');
      if (!context) return;

      // Render at device resolution so text is not blurred on a dense screen,
      // while the CSS size stays in layout pixels.
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.floor(pageViewport.width * ratio);
      canvas.height = Math.floor(pageViewport.height * ratio);
      canvas.style.width = `${pageViewport.width}px`;
      canvas.style.height = `${pageViewport.height}px`;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);

      await pdfPage.render({ canvas, canvasContext: context, viewport: pageViewport }).promise;
      if (cancelled) return;

      textLayer.replaceChildren();
      textLayer.style.width = `${pageViewport.width}px`;
      textLayer.style.height = `${pageViewport.height}px`;
      // PDF.js sizes every span with this variable but never sets it.
      textLayer.style.setProperty('--total-scale-factor', String(scale));

      const { TextLayer } = await import('pdfjs-dist');
      const layer = new TextLayer({
        textContentSource: await pdfPage.getTextContent(),
        container: textLayer,
        viewport: pageViewport,
      });
      await layer.render();
      if (cancelled) return;

      setViewport(pageViewport);
    })();

    return () => {
      cancelled = true;
    };
  }, [doc, page, scale]);

  const handleSelection = useCallback(() => {
    const selection = window.getSelection();
    const pageElement = pageRef.current;

    if (!selection || selection.isCollapsed || !pageElement || !viewport) {
      onSelect(null);
      return;
    }

    // Ignore a selection that began outside this page.
    if (!pageElement.contains(selection.anchorNode)) {
      onSelect(null);
      return;
    }

    const { rects, text } = selectionToRects(selection, pageElement, viewport);
    onSelect(rects.length > 0 ? { pdfPage: page, rects, text } : null);
  }, [onSelect, page, viewport]);

  if (error) {
    return (
      <p role="alert" className="text-sm text-error">
        {t('loadFailed')}
      </p>
    );
  }

  if (!doc) {
    return (
      <p className="flex items-center gap-2 text-sm text-text-muted">
        <Loader2 aria-hidden className="size-4 animate-spin" />
        {t('loading')}
      </p>
    );
  }

  const pageAnnotations = annotations.filter((item) => item.pdfPage === page);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setPage((current) => Math.max(1, current - 1))}
          disabled={page <= 1}
          aria-label={t('previousPage')}
        >
          <ChevronLeft aria-hidden />
        </Button>

        <label className="flex items-center gap-1.5 text-xs text-text-muted">
          <span className="sr-only">{t('pageNumber')}</span>
          <input
            type="number"
            min={1}
            max={doc.numPages}
            value={page}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (Number.isInteger(next) && next >= 1 && next <= doc.numPages) setPage(next);
            }}
            className="w-14 rounded-[var(--radius-sm)] border border-border-strong bg-bg px-2 py-1 text-center font-mono text-text"
          />
          <span className="font-mono">/ {doc.numPages}</span>
        </label>

        <Button
          variant="outline"
          size="sm"
          onClick={() => setPage((current) => Math.min(doc.numPages, current + 1))}
          disabled={page >= doc.numPages}
          aria-label={t('nextPage')}
        >
          <ChevronRight aria-hidden />
        </Button>

        <span className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setZoomIndex((index) => Math.max(0, index - 1))}
            disabled={zoomIndex === 0}
            aria-label={t('zoomOut')}
          >
            <ZoomOut aria-hidden />
          </Button>
          <span className="w-12 text-center font-mono text-xs text-text-muted">
            {Math.round(scale * 100)}%
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setZoomIndex((index) => Math.min(ZOOM_STEPS.length - 1, index + 1))}
            disabled={zoomIndex === ZOOM_STEPS.length - 1}
            aria-label={t('zoomIn')}
          >
            <ZoomIn aria-hidden />
          </Button>
        </span>
      </div>

      <div className="overflow-auto rounded-[var(--radius-md)] border border-border bg-surface-2 p-3">
        <div
          ref={pageRef}
          data-testid="pdf-page"
          data-page={page}
          onMouseUp={handleSelection}
          onKeyUp={handleSelection}
          className="relative mx-auto w-fit shadow-sm"
        >
          <canvas ref={canvasRef} className="block" />

          {/*
            PDF.js positions one absolutely-placed span per text run here. It
            is invisible but selectable, which is what gives the viewer real
            text selection instead of a picture of text.
          */}
          <div
            ref={textLayerRef}
            className="textLayer absolute left-0 top-0 origin-top-left"
          />

          {viewport
            ? pageAnnotations.map((annotation) =>
                annotation.rects.map((rect, index) => {
                  const style = rectToStyle(rect, viewport);
                  return (
                    <span
                      key={`${annotation.id}-${index}`}
                      aria-hidden
                      className={cn(
                        'pointer-events-none absolute rounded-[2px] mix-blend-multiply',
                        annotation.id === activeAnnotationId
                          ? 'ring-2 ring-primary'
                          : undefined,
                        HIGHLIGHT_CLASS[annotation.color],
                      )}
                      style={{
                        left: style.left,
                        top: style.top,
                        width: style.width,
                        height: style.height,
                      }}
                    />
                  );
                }),
              )
            : null}
        </div>
      </div>
    </div>
  );
}

const HIGHLIGHT_CLASS: Record<AnnotationSummary['color'], string> = {
  amber: 'bg-amber-300/50',
  green: 'bg-emerald-300/50',
  blue: 'bg-sky-300/50',
  pink: 'bg-pink-300/50',
};
