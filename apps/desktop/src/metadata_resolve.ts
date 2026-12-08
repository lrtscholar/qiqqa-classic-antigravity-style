// Looks up a document's reference details in Crossref and OpenAlex: by DOI when the record or
// its PDF has one, otherwise by title, authors and year. Network calls happen only here, and
// only when the user asks (or turned on look-up after import).

import { fetchScholarlyJson, isNotFound } from './scholarly_fetch';
import {
  bestQueryTitle,
  confirmsPdf,
  findArxivIdsInText,
  findDoisInText,
  isDoi,
  MATCH_THRESHOLD,
  mergeWorks,
  normalizeDoi,
  parseCrossrefResponse,
  parseOpenAlexResponse,
  rankCandidates,
  titleSimilarity,
  NOTICE_SCORE_CAP,
  type PdfConfirmation,
  TEXT_ONLY_SCORE,
  type MatchQuery,
  type MergedWork,
  type ResolvedWork,
  type ScoredWork,
} from './metadata_resolve_core';

const CROSSREF_SELECT =
  'DOI,title,author,issued,published-print,published-online,container-title,publisher,type,volume,issue,page,abstract,URL,is-referenced-by-count';

export async function crossrefByDoi(doi: string): Promise<ResolvedWork | null> {
  const json = await fetchScholarlyJson(`https://api.crossref.org/works/${encodeURIComponent(normalizeDoi(doi))}`);
  return parseCrossrefResponse(json)[0] ?? null;
}

export async function openAlexByDoi(doi: string): Promise<ResolvedWork | null> {
  const json = await fetchScholarlyJson(`https://api.openalex.org/works/doi:${encodeURI(normalizeDoi(doi))}`);
  return parseOpenAlexResponse(json)[0] ?? null;
}

export async function crossrefSearch(query: string, rows = 6): Promise<ResolvedWork[]> {
  const q = encodeURIComponent(query);
  return parseCrossrefResponse(await fetchScholarlyJson(`https://api.crossref.org/works?query.bibliographic=${q}&rows=${rows}&select=${CROSSREF_SELECT}`));
}

export async function openAlexSearch(query: string, perPage = 6): Promise<ResolvedWork[]> {
  return parseOpenAlexResponse(await fetchScholarlyJson(`https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=${perPage}`));
}

export async function openAlexByArxiv(arxivId: string): Promise<ResolvedWork | null> {
  // arXiv registers DOIs of the form 10.48550/arXiv.<id> for every paper.
  return openAlexByDoi(`10.48550/arxiv.${arxivId}`);
}

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export interface LookupInput {
  title: string;
  authors: string;
  year: number | null;
  doi: string | null;
  /** Text of the first pages of the PDF, if it could be read. */
  pdfText?: string;
  /** The PDF's own title (document info or the largest line on page 1). */
  pdfTitle?: string;
  /** A DOI or search the user typed in the review dialog; replaces everything above. */
  manual?: string;
}

export interface LookupOutcome {
  status: 'matched' | 'choose' | 'none' | 'unreachable';
  /** How the match was found, in words for the dialog. */
  via: string;
  merged: MergedWork | null;
  /** 1 for an exact DOI match, else the best title-match score. */
  score: number;
  /** Title-search candidates, best first (shown to choose from when no match is clear). */
  candidates: ScoredWork[];
  /** Services that failed, with the reason. */
  errors: string[];
}

async function lookupDoi(doi: string, via: string): Promise<LookupOutcome> {
  const errors: string[] = [];
  const [cr, oa] = await Promise.allSettled([crossrefByDoi(doi), openAlexByDoi(doi)]);
  const works: ResolvedWork[] = [];
  if (cr.status === 'fulfilled' && cr.value) works.push(cr.value);
  else if (cr.status === 'rejected' && !isNotFound(cr.reason)) errors.push(`Crossref: ${reason(cr.reason)}`);
  if (oa.status === 'fulfilled' && oa.value) works.push(oa.value);
  else if (oa.status === 'rejected' && !isNotFound(oa.reason)) errors.push(`OpenAlex: ${reason(oa.reason)}`);
  const merged = mergeWorks(works);
  if (merged) return { status: 'matched', via, merged, score: 1, candidates: works.map((work) => ({ work, score: 1 })), errors };
  return { status: errors.length === 2 ? 'unreachable' : 'none', via, merged: null, score: 0, candidates: [], errors };
}

async function lookupTitle(q: MatchQuery, via: string): Promise<LookupOutcome> {
  const errors: string[] = [];
  const firstAuthor = q.authors.split(/;|\band\b/)[0]?.split(',')[0]?.trim() ?? '';
  const query = [q.title, firstAuthor].filter(Boolean).join(' ');
  const [cr, oa] = await Promise.allSettled([crossrefSearch(query), openAlexSearch(q.title)]);
  const found: ResolvedWork[] = [];
  if (cr.status === 'fulfilled') found.push(...cr.value);
  else errors.push(`Crossref: ${reason(cr.reason)}`);
  if (oa.status === 'fulfilled') found.push(...oa.value);
  else errors.push(`OpenAlex: ${reason(oa.reason)}`);
  if (errors.length === 2) return { status: 'unreachable', via, merged: null, score: 0, candidates: [], errors };
  const ranked = rankCandidates(q, found);
  const best = ranked[0];
  if (!best || best.score < MATCH_THRESHOLD) {
    return { status: ranked.length ? 'choose' : 'none', via, merged: null, score: best?.score ?? 0, candidates: ranked.slice(0, 8), errors };
  }
  // Combine the best hit with the other service's record of the same work (same DOI or title).
  const same = ranked.filter(
    (c) => c.work.source !== best.work.source && ((best.work.doi && c.work.doi === best.work.doi) || c.score >= MATCH_THRESHOLD)
  );
  let works = [best.work, ...(same[0] ? [same[0].work] : [])];
  if (best.work.doi && !same[0]) {
    // Fetch the full DOI records so the merge has both services' fields.
    const byDoi = await lookupDoi(best.work.doi, via);
    if (byDoi.merged) return { ...byDoi, score: best.score, candidates: ranked.slice(0, 8), errors: [...errors, ...byDoi.errors] };
    works = [best.work];
  }
  return { status: 'matched', via, merged: mergeWorks(works), score: best.score, candidates: ranked.slice(0, 8), errors };
}

/**
 * Score for a work named by an id in the PDF that did not confirm as this PDF: high enough to
 * offer when its title is close ('review'), otherwise always below a match, so it is never filled
 * in without the person choosing it.
 */
function unconfirmedScore(verdict: PdfConfirmation, workTitle: string, input: LookupInput): number {
  if (verdict === 'review') return TEXT_ONLY_SCORE;
  return Math.min(NOTICE_SCORE_CAP, titleSimilarity(workTitle, input.pdfTitle || input.title));
}

/** Finds the reference details for one document. Never throws: failures come back in `errors`. */
export async function lookupReferenceDetails(input: LookupInput): Promise<LookupOutcome> {
  const manual = input.manual?.trim();
  if (manual) {
    if (isDoi(manual)) return lookupDoi(normalizeDoi(manual), 'the DOI you entered');
    return lookupTitle({ title: manual, authors: '', year: null }, 'your search');
  }
  if (input.doi && isDoi(input.doi)) return lookupDoi(normalizeDoi(input.doi), "the record's DOI");
  const text = input.pdfText ?? '';
  const ctx = { title: input.title, pdfTitle: input.pdfTitle, pdfText: text };
  // DOIs printed in the PDF may be those of cited papers: accept one only when its title matches.
  const unconfirmed: ScoredWork[] = [];
  const pdfErrors: string[] = [];
  for (const pdfDoi of findDoisInText(text).slice(0, 3)) {
    const r = await lookupDoi(pdfDoi, 'the DOI printed in the PDF');
    pdfErrors.push(...r.errors);
    if (r.status !== 'matched' || !r.merged) continue;
    const verdict = confirmsPdf(r.merged.values.title ?? '', ctx);
    if (verdict === 'confirmed') return r;
    unconfirmed.push(...r.candidates.map((c) => ({ ...c, score: unconfirmedScore(verdict, c.work.title, input) })));
  }
  const arxiv = findArxivIdsInText(text)[0];
  if (arxiv) {
    try {
      const w = await openAlexByArxiv(arxiv);
      const verdict = w ? confirmsPdf(w.title, ctx) : 'no';
      if (w && verdict === 'confirmed') {
        return { status: 'matched', via: `arXiv ${arxiv} in the PDF`, merged: mergeWorks([w]), score: 1, candidates: [{ work: w, score: 1 }], errors: [] };
      }
      if (w) unconfirmed.push({ work: w, score: unconfirmedScore(verdict, w.title, input) });
    } catch (err) {
      pdfErrors.push(`OpenAlex (arXiv ${arxiv}): ${reason(err)}`);
    }
  }
  const title = bestQueryTitle(input.title, input.pdfTitle ?? '');
  const byIdInPdf = (o: LookupOutcome): LookupOutcome => {
    if (!unconfirmed.length || o.status === 'matched') return { ...o, errors: [...pdfErrors, ...o.errors] };
    // Nothing matched by title: offer the PDF's DOIs for review, never as an automatic match.
    return {
      status: 'choose',
      via: 'the DOIs printed in the PDF, whose titles do not match this PDF',
      merged: null,
      score: Math.max(o.score, ...unconfirmed.map((c) => c.score)),
      candidates: [...o.candidates, ...unconfirmed].sort((a, b) => b.score - a.score).slice(0, 8),
      errors: [...pdfErrors, ...o.errors],
    };
  };
  if (title.split(/\s+/).length < 2) {
    return byIdInPdf({ status: 'none', via: 'the title', merged: null, score: 0, candidates: [], errors: unconfirmed.length ? [] : ['The record has no usable title or DOI to search with.'] });
  }
  return byIdInPdf(await lookupTitle({ title, authors: input.authors, year: input.year }, title === input.title.trim() ? 'the title' : "the PDF's title"));
}
