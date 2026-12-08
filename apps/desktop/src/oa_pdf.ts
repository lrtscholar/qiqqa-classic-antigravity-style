// Fetches an article's open-access PDF (the OpenAlex `oa_url` on a Journal Watch card) into the
// library when the user adds the article. Desktop: the Rust command downloads it (public hosts
// only, every redirect checked, at most 36 MB, must be a PDF) and attaches it to the record.
// Browser build: the page downloads it directly, which works only where the host allows it
// (CORS); the bytes then live in this browser's IndexedDB with the record.

import { invokeDesktopOrThrow } from './bridge';
import type { NativeDocumentDto } from './bridge';
import { externalHttpUrl } from './open_external';

/** Largest PDF accepted, as on desktop (the browser extension's cap). */
export const MAX_OA_PDF_BYTES = 36 * 1024 * 1024;

export type OaPdfResult = { ok: true; bytes: Uint8Array } | { ok: false; reason: string };

/** True when the bytes start (within the first kilobyte, as readers allow) with a PDF header. */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 1024) - 4;
  for (let i = 0; i < n; i++) {
    if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) return true;
  }
  return false;
}

/** A file name for the attached PDF, from the citekey (or a safe fallback). */
export function oaPdfFileName(citekey: string): string {
  const base = (citekey || '').replace(/[^A-Za-z0-9_.-]+/g, '').slice(0, 60);
  return `${base || 'open-access'}.pdf`;
}

/** Reads a response body up to `cap` bytes; null when it is larger. */
async function readCapped(resp: Response, cap: number): Promise<Uint8Array | null> {
  const declared = Number(resp.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > cap) return null;
  if (!resp.body) {
    const buf = new Uint8Array(await resp.arrayBuffer());
    return buf.length > cap ? null : buf;
  }
  const reader = resp.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > cap) {
      void reader.cancel(); // nothing more to read; a failed cancel changes nothing
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/**
 * Browser build: downloads the PDF in the page. Many hosts do not allow other web pages to
 * download their files (no CORS header); that comes back as a plain reason, never as a PDF.
 */
export async function downloadOaPdfInBrowser(url: string, fetchImpl: typeof fetch = fetch, timeoutMs = 45_000): Promise<OaPdfResult> {
  const href = externalHttpUrl(url);
  if (!href) return { ok: false, reason: 'the open-access link is not an http(s) address' };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    let resp: Response;
    try {
      resp = await fetchImpl(href, { signal: ctl.signal, credentials: 'omit', redirect: 'follow', headers: { Accept: 'application/pdf,*/*;q=0.5' } });
    } catch (err) {
      if (ctl.signal.aborted) return { ok: false, reason: `the download took longer than ${Math.round(timeoutMs / 1000)} s` };
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, reason: 'you are offline' };
      return {
        ok: false,
        reason: `the site does not let other web pages download its files (${err instanceof Error ? err.message : String(err)}). Open the PDF link and drop the file on the record, or use the desktop app`,
      };
    }
    if (!resp.ok) return { ok: false, reason: `the site answered HTTP ${resp.status}` };
    const bytes = await readCapped(resp, MAX_OA_PDF_BYTES);
    if (!bytes) return { ok: false, reason: `the PDF is larger than ${MAX_OA_PDF_BYTES / (1024 * 1024)} MB` };
    if (!looksLikePdf(bytes)) return { ok: false, reason: 'the link gave a web page, not a PDF (many publishers show a landing page first)' };
    return { ok: true, bytes };
  } catch (err) {
    return { ok: false, reason: `the download stopped (${err instanceof Error ? err.message : String(err)})` };
  } finally {
    clearTimeout(timer);
  }
}

/** Desktop: downloads and attaches in one step; the record stays as it was when this fails. */
export async function attachOaPdfOnDesktop(docId: string, url: string, citekey: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const href = externalHttpUrl(url);
  if (!href) return { ok: false, reason: 'the open-access link is not an http(s) address' };
  try {
    await invokeDesktopOrThrow<NativeDocumentDto>('attach_open_access_pdf', { docId, url: href, fileName: oaPdfFileName(citekey) });
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: (err instanceof Error ? err.message : String(err)).replace(/^citations error: /, '') };
  }
}
