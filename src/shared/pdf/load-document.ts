'use client';

import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
} from 'pdfjs-dist';

/**
 * Loading a PDF, with everything dangerous turned off.
 *
 * A PDF is an uploaded document from outside: it may contain JavaScript,
 * embedded files, external references and forms. PDF.js can run all of those,
 * so each is disabled rather than relied upon to be absent
 * (docs/SECURITY.md T9):
 *
 * - **No `eval`.** docs/SECURITY.md §3.3 asks for `isEvalSupported: false`.
 *   That option no longer exists: PDF.js 6 removed the eval-based font and
 *   pattern compilation upstream, so there is nothing left to switch off
 *   (verified — the string does not appear in the shipped bundle). Setting a
 *   dead option would read like a control and be none.
 * - **The annotation layer is never rendered.** That is what carries link
 *   actions and JavaScript actions; not drawing it means there is nothing to
 *   click and nothing to run.
 * - `enableXfa: false` — XFA is a second, scriptable form engine.
 * - The bytes come from `fetch`, so the worker has no URL to resolve and
 *   cannot be made to fetch anything of its own.
 *
 * The worker runs in its own thread, which is also where the parsing happens:
 * a malformed file stalls that thread rather than the page.
 */
let workerConfigured = false;

function configureWorker(): void {
  if (workerConfigured) return;

  // Resolved by the bundler and served from this origin. Not a CDN: a viewer
  // that fetches its own parser from someone else's server makes that server
  // part of this application's trust boundary.
  GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();

  workerConfigured = true;
}

export async function loadPdf(bytes: ArrayBuffer): Promise<PDFDocumentProxy> {
  configureWorker();

  return getDocument({
    data: new Uint8Array(bytes),
    enableXfa: false,
    // No external resources of any kind: standard fonts and CMaps are the only
    // things PDF.js would otherwise reach out for.
    useSystemFonts: false,
    disableAutoFetch: true,
    disableStream: true,
  }).promise;
}

export type { PDFDocumentProxy };
