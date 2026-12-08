// Browser build: "Save to Folio" bookmarklet. On a publisher page it reads the same citation
// tags the desktop extension reads and opens Folio Studio with them in the address's #fragment
// (which browsers never send to a server). Folio then asks before saving anything, so a link
// that someone else crafted cannot add records on its own.

import { html, safeUrl, setHtml } from './html_util';

export const CAPTURE_PREFIX = '#folio-capture=';

export interface WebCapture {
  title: string;
  authors: string[];
  year: number | null;
  venue: string;
  doi: string;
  url: string;
  pdfUrl: string;
  abstract: string;
}

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

/** Reads a capture from a location hash; anything malformed or without a title is ignored. */
export function parseCaptureHash(hash: string): WebCapture | null {
  if (!hash.startsWith(CAPTURE_PREFIX)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(decodeURIComponent(hash.slice(CAPTURE_PREFIX.length)));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const title = str(r.t, 500);
  if (!title) return null;
  const yearMatch = /\b(1[5-9]\d\d|20\d\d|2100)\b/.exec(str(r.y, 40));
  const doi = str(r.d, 300).replace(/^(doi:|https?:\/\/(dx\.)?doi\.org\/)/i, '');
  return {
    title,
    authors: Array.isArray(r.a) ? r.a.map((a) => str(a, 200)).filter(Boolean).slice(0, 60) : [],
    year: yearMatch ? Number(yearMatch[1]) : null,
    venue: str(r.v, 300),
    doi: /^10\.\d{4,9}\/\S+$/.test(doi) ? doi : '',
    url: safeUrl(str(r.u, 2000)),
    pdfUrl: safeUrl(str(r.p, 2000)),
    abstract: str(r.ab, 4000),
  };
}

/** The bookmarklet's script. `appUrl` is where this Folio Studio is served (no fragment). */
export function bookmarkletSource(appUrl: string): string {
  const app = JSON.stringify(appUrl.split('#')[0]);
  return `(()=>{const q=n=>[...document.querySelectorAll('meta[name],meta[property]')].filter(e=>n.includes((e.getAttribute('name')||e.getAttribute('property')||'').toLowerCase())).map(e=>(e.getAttribute('content')||'').trim()).filter(Boolean);const o=n=>q(n)[0]||'';const r=(o(['citation_doi','prism.doi','dc.identifier','bepress_citation_doi'])||(decodeURIComponent(location.href).match(/10\\.\\d{4,9}\\/[^\\s?#]+/)||[''])[0]).replace(/^(doi:|https?:\\/\\/(dx\\.)?doi\\.org\\/)/i,'');const c={t:o(['citation_title','dc.title','og:title'])||document.title,a:q(['citation_author','dc.creator']).slice(0,40),y:o(['citation_publication_date','citation_online_date','citation_date','dc.date','prism.publicationdate']),v:o(['citation_journal_title','citation_conference_title','prism.publicationname']),d:/^10\\./.test(r)?r:'',u:location.href,p:o(['citation_pdf_url']),ab:o(['citation_abstract','dc.description','description']).slice(0,1500)};window.open(${app}+'#folio-capture='+encodeURIComponent(JSON.stringify(c)),'folio-studio')})()`;
}

export function bookmarkletHref(appUrl: string): string {
  return `javascript:${encodeURIComponent(bookmarkletSource(appUrl))}`;
}

/** Configuration help for the bookmarklet, drawn into `host` (browser build only). */
export function renderBookmarkletHelp(host: Element, appUrl: string): void {
  setHtml(host, html`
    <div style="display:flex;flex-direction:column;gap:6px;padding:8px 10px;border:1px solid color-mix(in srgb,var(--q-veryverydark) 30%,transparent);border-radius:4px;font-size:12px;">
      <strong>Save articles while you browse (this browser)</strong>
      <span>Drag this button to your bookmarks bar. On an article page, click the bookmark: Folio Studio opens with the article's title, authors, DOI and links and asks before saving. It reads only the page you are on, and sends nothing anywhere else.</span>
      <span><a class="aug-small-btn primary" id="cfg-bookmarklet" title="Drag to your bookmarks bar">Save to Folio</a></span>
      <span style="color:var(--q-muted);">A web page cannot download a publisher's PDF for another site, so open the PDF and drag it onto the saved record (or use the desktop app's extension, which saves the PDF too).</span>
    </div>`);
  const link = host.querySelector<HTMLAnchorElement>('#cfg-bookmarklet');
  // The one place a javascript: address is meant: it is built here from this app's own URL,
  // never from page or user input, so it is set directly instead of through safeUrl.
  link?.setAttribute('href', bookmarkletHref(appUrl));
  link?.addEventListener('click', (e) => e.preventDefault());
}
