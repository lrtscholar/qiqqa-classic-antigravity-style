// Fetches an article's open-access PDF (the OpenAlex `oa_url` on a Journal Watch card) into the
// library when the user adds the article. Desktop: the Rust command downloads it (public hosts
// only, every redirect checked, at most 36 MB, must be a PDF) and attaches it to the record.
// Browser build: the page downloads it directly, which works only where the host allows it
// (CORS); the bytes then live in this browser's IndexedDB with the record.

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

/**
 * True for links that point at this computer or the local network (localhost, .local names,
 * private and link-local IP literals). The page never fetches those: an article link should be
 * a public site, and a crafted one must not probe the user's network.
 */
export function isLocalNetworkUrl(href: string): boolean {
  let host: string;
  try {
    host = new URL(href).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return true;
  }
  if (host.startsWith('[')) host = host.slice(1, -1);
  if (host === 'localhost' || /\.(localhost|local|internal|lan|home\.arpa|intranet)$/.test(host)) return true;
  if (host.includes(':')) {
    const seg = expandV6(host);
    return !seg || isReservedV6(seg);
  }
  if (!host.includes('.')) return true;
  const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  return v4 ? isReservedV4([1, 2, 3, 4].map((i) => Number(v4[i]))) : false;
}

/** The same reserved IPv4 ranges the desktop download refuses (folio-citations oa_pdf.rs). */
function isReservedV4([a, b, c]: number[]): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) || // shared address space
    (a === 192 && b === 0 && c === 0) || // protocol assignments
    (a === 192 && b === 0 && c === 2) || // documentation
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    (a === 192 && b === 88 && c === 99) || // 6to4 relay anycast
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    a >= 224 // multicast, reserved and broadcast
  );
}

/** An IPv6 literal as eight 16-bit groups (URL parsing has already validated and compressed it). */
function expandV6(host: string): number[] | null {
  let h = host;
  const dotted = h.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (dotted) {
    const [a, b, c, d] = [1, 2, 3, 4].map((i) => Number(dotted[i]));
    h = `${h.slice(0, dotted.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = h.split('::');
  const parse = (part: string | undefined) => (part ? part.split(':').map((x) => parseInt(x, 16)) : []);
  const front = parse(head);
  const back = parse(tail);
  const fill = h.includes('::') ? 8 - front.length - back.length : 0;
  const seg = [...front, ...new Array(Math.max(0, fill)).fill(0), ...back];
  return seg.length === 8 && seg.every((x) => Number.isInteger(x) && x >= 0 && x <= 0xffff) ? seg : null;
}

/** The same reserved IPv6 ranges the desktop download refuses. */
function isReservedV6(s: number[]): boolean {
  const v4 = [s[6] >> 8, s[6] & 0xff, s[7] >> 8, s[7] & 0xff];
  if (s.slice(0, 5).every((x) => x === 0) && s[5] === 0xffff) return isReservedV4(v4); // IPv4-mapped
  return (
    s.slice(0, 6).every((x) => x === 0) || // ::, ::1 and IPv4-compatible ::/96 ([::127.0.0.1])
    (s[0] & 0xfe00) === 0xfc00 || // unique local
    (s[0] & 0xffc0) === 0xfe80 || // link local
    (s[0] & 0xffc0) === 0xfec0 || // site local
    (s[0] & 0xff00) === 0xff00 || // multicast
    (s[0] === 0x2001 && s[1] === 0x0db8) || // documentation
    (s[0] === 0x2001 && s[1] === 0) || // Teredo
    s[0] === 0x2002 || // 6to4
    (s[0] === 0x64 && s[1] === 0xff9b) // NAT64
  );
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
      // Nothing more to read; a failed cancel changes nothing.
      void reader.cancel().catch(() => undefined);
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

/** Redirects followed before giving up, as on desktop. */
const MAX_REDIRECTS = 8;

/**
 * Refuses a hop to the local network or from https down to plain http. `before` says whether the
 * target is checked before it is requested (a visible Location) or only after the browser already
 * followed it (an opaque redirect): the message must say which.
 */
function checkHop(from: string, to: string, before: boolean): { ok: true } | { ok: false; reason: string } {
  const outcome = before ? 'so it was not fetched' : 'so the download was stopped and nothing from it was used';
  if (isLocalNetworkUrl(to)) return { ok: false, reason: `the link redirected to this computer or the local network, ${outcome}` };
  if (from.startsWith('https:') && to.startsWith('http:')) return { ok: false, reason: `the link redirected from https to plain http, ${outcome}` };
  return { ok: true };
}

/**
 * Fetches `href` and checks where redirects lead.
 *
 * In a real browser, `redirect: 'manual'` turns EVERY redirect into an opaque one (Fetch spec):
 * the page never sees the Location header. So in the browser build the browser follows the
 * redirects itself, under its own private-network and mixed-content rules, and this code can
 * only check the address the download ended at. If that address is local or a downgrade, the
 * response is dropped before any byte is read. Intermediate hops are not visible to the page
 * and are not checked here; the desktop build checks every hop before requesting it.
 *
 * Where a redirect is visible (fetch outside a browser, as in the unit tests), each target is
 * checked before it is requested.
 */
async function followCheckedRedirects(
  href: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal
): Promise<{ ok: true; resp: Response } | { ok: false; reason: string }> {
  const init = (redirect: RequestRedirect): RequestInit => ({ signal, credentials: 'omit', redirect, headers: { Accept: 'application/pdf,*/*;q=0.5' } });
  let current = href;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const resp = await fetchImpl(current, init('manual'));
    if (resp.type === 'opaqueredirect') {
      const followed = await fetchImpl(current, init('follow'));
      if (!followed.url) {
        // Not used; a failed cancel changes nothing.
        void followed.body?.cancel().catch(() => undefined);
        return { ok: false, reason: 'the browser did not say where the link redirected, so the download was stopped and nothing from it was used' };
      }
      const check = checkHop(current, followed.url, false);
      if (!check.ok) {
        // Not used; a failed cancel changes nothing.
        void followed.body?.cancel().catch(() => undefined);
        return check;
      }
      return { ok: true, resp: followed };
    }
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc) return { ok: false, reason: `the site answered HTTP ${resp.status} without a target` };
      let next: string;
      try {
        next = new URL(loc, current).href;
      } catch {
        return { ok: false, reason: 'the link redirected to a malformed address' };
      }
      if (!externalHttpUrl(next)) return { ok: false, reason: 'the link redirected to something other than an http(s) address' };
      const check = checkHop(current, next, true);
      if (!check.ok) return check;
      current = next;
      continue;
    }
    return { ok: true, resp };
  }
  return { ok: false, reason: `the link redirected more than ${MAX_REDIRECTS} times` };
}

/**
 * Browser build: downloads the PDF in the page. Many hosts do not allow other web pages to
 * download their files (no CORS header); that comes back as a plain reason, never as a PDF.
 */
export async function downloadOaPdfInBrowser(url: string, fetchImpl: typeof fetch = fetch, timeoutMs = 45_000): Promise<OaPdfResult> {
  const href = externalHttpUrl(url);
  if (!href) return { ok: false, reason: 'the open-access link is not an http(s) address' };
  if (isLocalNetworkUrl(href)) return { ok: false, reason: 'the open-access link points at this computer or the local network, so it was not fetched' };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    let resp: Response;
    try {
      const hop = await followCheckedRedirects(href, fetchImpl, ctl.signal);
      if (!hop.ok) return hop;
      resp = hop.resp;
    } catch (err) {
      if (ctl.signal.aborted) return { ok: false, reason: `the download took longer than ${Math.round(timeoutMs / 1000)} s` };
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, reason: 'you are offline' };
      // A browser reports a blocked cross-site download and a network failure the same way.
      return {
        ok: false,
        reason: `the browser could not download it (${err instanceof Error ? err.message : String(err)}). Either the site does not let other web pages download its files or the network failed. Open the PDF link and drop the file on the record, or use the desktop app`,
      };
    }
    if (!resp.ok) return { ok: false, reason: `the site answered HTTP ${resp.status}` };
    const bytes = await readCapped(resp, MAX_OA_PDF_BYTES);
    if (!bytes) return { ok: false, reason: `the PDF is larger than ${MAX_OA_PDF_BYTES / (1024 * 1024)} MB` };
    if (!looksLikePdf(bytes)) return { ok: false, reason: 'the link gave a web page, not a PDF (many publishers show a landing page first)' };
    return { ok: true, bytes };
  } catch (err) {
    if (ctl.signal.aborted) return { ok: false, reason: `the download took longer than ${Math.round(timeoutMs / 1000)} s and was stopped part-way` };
    return { ok: false, reason: `the download stopped part-way (${err instanceof Error ? err.message : String(err)})` };
  } finally {
    clearTimeout(timer);
  }
}
