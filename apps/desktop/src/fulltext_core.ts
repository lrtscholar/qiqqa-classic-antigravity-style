// "Find Full Text" for items already in the library: where to look, in order, and what each
// source said. Pure apart from the injected JSON fetch, so the order and parsing are tested.
//
// Order: 1. OpenAlex best open-access location, 2. Unpaywall (needs the contact email from the
// scholarly lookup settings), 3. arXiv and PubMed Central links from the item's identifiers,
// 4. the item's URL when it points at a PDF, 5. the user's own resolvers (an https address
// with {doi}), 6. the DOI landing page through the user's learned library proxy. Sources 1–5
// give public addresses that Folio downloads itself (public hosts only, at most 36 MB, must be
// a PDF); the proxy needs the user's signed-in browser session, so it is offered as a link to
// open in the browser, where the Folio extension can save the PDF.

import { doiUrl } from './doi_url';
import type { ProxyRule } from './connector_proxies';
import { proxiedUrl } from './connector_proxies';
import type { CustomResolver } from './attachment_prefs';

export type FullTextSource = 'openalex' | 'unpaywall' | 'arxiv' | 'pmc' | 'url' | 'custom' | 'proxy';

export const SOURCE_LABEL: Record<FullTextSource, string> = {
  openalex: 'OpenAlex',
  unpaywall: 'Unpaywall',
  arxiv: 'arXiv',
  pmc: 'PubMed Central',
  url: 'Item URL',
  custom: 'Custom resolver',
  proxy: 'Library proxy',
};

export interface FullTextIds {
  doi: string | null;
  arxivId: string | null;
  pmcid: string | null;
  url: string | null;
}

/** A place to get the PDF. `fetchable` false: open it in the browser (proxy sessions). */
export interface FullTextCandidate {
  source: FullTextSource;
  label: string;
  url: string;
  fetchable: boolean;
}

/** A source that was looked at but gave nothing, and why. */
export interface FullTextMiss {
  source: FullTextSource;
  reason: string;
  /** The candidate's own name when a download failed (a custom resolver's name). */
  label?: string;
}

export type FullTextStep = { kind: 'candidate'; candidate: FullTextCandidate } | { kind: 'miss'; miss: FullTextMiss };

export interface FullTextDeps {
  fetchJson: (url: string) => Promise<unknown>;
  contactEmail: string;
  resolvers: CustomResolver[];
  proxy: ProxyRule | null;
}

const DOI_RE = /^10\.\d{4,9}\/\S+$/;

export function cleanDoi(raw: string | null | undefined): string | null {
  const d = (raw ?? '')
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '');
  return DOI_RE.test(d) ? d : null;
}

/** arXiv id from the DOI (10.48550/arXiv.X), an arxiv.org address or a note ("arXiv: X"). */
export function arxivIdFrom(doi: string | null, url: string | null, extraText: string): string | null {
  const fromDoi = /^10\.48550\/arxiv\.(.+)$/i.exec(doi ?? '')?.[1];
  if (fromDoi) return fromDoi;
  const fromUrl = /arxiv\.org\/(?:abs|pdf)\/([^\s?#]+?)(?:\.pdf)?(?:[?#]|$)/i.exec(url ?? '')?.[1];
  if (fromUrl) return fromUrl;
  const fromNote = /\barxiv:\s*([a-z-]+(?:\.[a-z]{2})?\/\d{7}|\d{4}\.\d{4,5})(v\d+)?/i.exec(extraText);
  return fromNote ? fromNote[1] + (fromNote[2] ?? '') : null;
}

/** PMC id ("PMC1234567") from a field or a note. */
export function pmcidFrom(...texts: string[]): string | null {
  for (const t of texts) {
    const m = /\bPMC\s*:?\s*(\d{4,9})\b/i.exec(t) ?? /\bPMCID\s*:?\s*(?:PMC)?(\d{4,9})\b/i.exec(t);
    if (m) return `PMC${m[1]}`;
  }
  return null;
}

/** True when an address looks like a PDF file rather than a landing page. */
export function looksLikePdfUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return false;
    return /\.pdf$/i.test(u.pathname) || /\/pdf(\/|$)/i.test(u.pathname) || /[?&](format|type)=pdf\b/i.test(u.search);
  } catch {
    return false;
  }
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** PDF addresses in an OpenAlex work: best location first, then the others. */
export function openAlexPdfUrls(work: unknown): string[] {
  const w = obj(work);
  const out: string[] = [];
  const add = (u: string) => {
    if (u && /^https?:\/\//.test(u) && !out.includes(u)) out.push(u);
  };
  add(str(obj(w.best_oa_location).pdf_url));
  for (const loc of Array.isArray(w.oa_locations) ? w.oa_locations : Array.isArray(w.locations) ? w.locations : []) {
    const l = obj(loc);
    if (l.is_oa !== false) add(str(l.pdf_url));
  }
  const oaUrl = str(obj(w.open_access).oa_url);
  if (looksLikePdfUrl(oaUrl)) add(oaUrl);
  return out;
}

/** PDF addresses in an Unpaywall record: best location first. */
export function unpaywallPdfUrls(rec: unknown): string[] {
  const r = obj(rec);
  const out: string[] = [];
  const add = (u: string) => {
    if (u && /^https?:\/\//.test(u) && !out.includes(u)) out.push(u);
  };
  add(str(obj(r.best_oa_location).url_for_pdf));
  for (const loc of Array.isArray(r.oa_locations) ? r.oa_locations : []) add(str(obj(loc).url_for_pdf));
  return out;
}

function errText(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err);
  return /\b404\b|not found/i.test(m) ? 'the work is not in this index' : m || 'the service could not be reached';
}

/**
 * Every place to look, in order. Lookups run lazily: the caller stops pulling as soon as a
 * download works, so later services are not asked needlessly.
 */
export async function* fullTextSteps(ids: FullTextIds, deps: FullTextDeps): AsyncGenerator<FullTextStep> {
  const seen = new Set<string>();
  const cand = (source: FullTextSource, url: string, label = SOURCE_LABEL[source], fetchable = true): FullTextStep | null => {
    if (seen.has(url)) return null;
    seen.add(url);
    return { kind: 'candidate', candidate: { source, label, url, fetchable } };
  };
  const miss = (source: FullTextSource, reason: string): FullTextStep => ({ kind: 'miss', miss: { source, reason } });
  const doi = cleanDoi(ids.doi);

  // 1. OpenAlex.
  if (doi) {
    try {
      const urls = openAlexPdfUrls(await deps.fetchJson(`https://api.openalex.org/works/doi:${encodeURIComponent(doi)}`));
      if (!urls.length) yield miss('openalex', 'no open-access PDF is listed');
      for (const u of urls) {
        const c = cand('openalex', u);
        if (c) yield c;
      }
    } catch (err) {
      yield miss('openalex', errText(err));
    }
  } else yield miss('openalex', 'the item has no DOI');

  // 2. Unpaywall.
  if (!doi) yield miss('unpaywall', 'the item has no DOI');
  else if (!deps.contactEmail) yield miss('unpaywall', 'set a contact email in Settings → Scholarly lookups (Unpaywall requires one)');
  else {
    try {
      const urls = unpaywallPdfUrls(await deps.fetchJson(`https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(deps.contactEmail)}`));
      if (!urls.length) yield miss('unpaywall', 'no open-access PDF is listed');
      for (const u of urls) {
        const c = cand('unpaywall', u);
        if (c) yield c;
      }
    } catch (err) {
      yield miss('unpaywall', errText(err));
    }
  }

  // 3. arXiv and PubMed Central.
  if (ids.arxivId) {
    const c = cand('arxiv', `https://arxiv.org/pdf/${ids.arxivId.replace(/^arxiv:/i, '')}`);
    if (c) yield c;
  }
  if (ids.pmcid) {
    const c = cand('pmc', `https://europepmc.org/articles/${ids.pmcid}?pdf=render`);
    if (c) yield c;
  }
  if (!ids.arxivId && !ids.pmcid) yield miss('arxiv', 'the item has no arXiv or PubMed Central identifier');

  // 4. The item's URL.
  if (ids.url && looksLikePdfUrl(ids.url)) {
    const c = cand('url', ids.url);
    if (c) yield c;
  } else yield miss('url', ids.url ? 'the item URL is a web page, not a PDF' : 'the item has no URL');

  // 5. The user's resolvers.
  for (const r of deps.resolvers) {
    if (!doi) {
      yield miss('custom', `${r.name}: the item has no DOI`);
      continue;
    }
    const c = cand('custom', r.url.replace(/\{doi\}/g, encodeURIComponent(doi)), r.name);
    if (c) yield c;
  }

  // 6. The library proxy: only the signed-in browser can use it.
  if (doi && deps.proxy?.loginPrefix) {
    const c = cand('proxy', proxiedUrl(doiUrl(doi), deps.proxy), `${SOURCE_LABEL.proxy} (${deps.proxy.proxyHost})`, false);
    if (c) yield c;
  }
}

export type FullTextOutcome =
  | { status: 'attached'; source: FullTextSource; label: string; url: string; tried: FullTextMiss[] }
  | { status: 'open-in-browser'; url: string; label: string; tried: FullTextMiss[] }
  | { status: 'not-found'; tried: FullTextMiss[] }
  | { status: 'skipped'; reason: string };

/**
 * Walks the steps, downloading each public candidate with `tryDownload` until one attaches.
 * A proxy candidate ends the walk as "open in your browser" when nothing else worked.
 */
export async function findFullText(
  ids: FullTextIds,
  deps: FullTextDeps,
  tryDownload: (c: FullTextCandidate) => Promise<{ ok: true } | { ok: false; reason: string }>,
  shouldStop: () => boolean = () => false
): Promise<FullTextOutcome> {
  const tried: FullTextMiss[] = [];
  let browserOnly: FullTextCandidate | null = null;
  for await (const step of fullTextSteps(ids, deps)) {
    if (shouldStop()) break;
    if (step.kind === 'miss') {
      tried.push(step.miss);
      continue;
    }
    const c = step.candidate;
    if (!c.fetchable) {
      browserOnly ??= c;
      continue;
    }
    const r = await tryDownload(c);
    if (r.ok) return { status: 'attached', source: c.source, label: c.label, url: c.url, tried };
    tried.push({ source: c.source, reason: r.reason, label: c.label });
  }
  if (browserOnly) return { status: 'open-in-browser', url: browserOnly.url, label: browserOnly.label, tried };
  return { status: 'not-found', tried };
}

/** One line per outcome for the results report. */
export function describeOutcome(o: FullTextOutcome): string {
  switch (o.status) {
    case 'attached':
      return `Attached from ${o.label}`;
    case 'open-in-browser':
      return `No public PDF found. Open it through ${o.label} in your browser; the Folio extension can save the PDF there.`;
    case 'skipped':
      return o.reason;
    case 'not-found': {
      const last = o.tried.filter((t) => !/has no (DOI|URL|arXiv)/.test(t.reason)).map((t) => `${t.label ?? SOURCE_LABEL[t.source]}: ${t.reason}`);
      return `Not found${last.length ? `: ${last.slice(0, 3).join('; ')}` : ' (no identifiers to look up)'}`;
    }
  }
}
