// Reference details from Crossref and OpenAlex (pure core, unit-tested; no network or DOM).
//
// A document is matched by DOI when one is known or printed in its PDF, otherwise by title,
// authors and year. Title matches are scored and only proposed when they clear a threshold;
// every proposed field carries the service it came from. Fields a service did not send stay
// empty: nothing is guessed.

import { doiUrl } from './doi_url';
import { CROSSREF_TYPE_TO_BIBTEX } from './crossref_core';

export type ResolverSource = 'crossref' | 'openalex';

export interface ResolvedWork {
  source: ResolverSource;
  title: string;
  /** "Family, Given" where the service gave the parts; otherwise the display name. */
  authors: string[];
  year: number | null;
  venue: string;
  doi: string;
  volume: string;
  issue: string;
  pages: string;
  publisher: string;
  bibType: string;
  abstract: string;
  url: string;
  oaPdfUrl: string;
  citedBy: number | null;
}

export const SOURCE_LABEL: Record<ResolverSource, string> = { crossref: 'Crossref', openalex: 'OpenAlex' };

export function normalizeDoi(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw)
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .replace(/[.,;)\]]+$/, '')
    .toLowerCase();
}

export function isDoi(s: string): boolean {
  return /^10\.\d{4,9}\/\S+$/.test(normalizeDoi(s));
}

function stripMarkup(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function emptyWork(source: ResolverSource): ResolvedWork {
  return {
    source,
    title: '',
    authors: [],
    year: null,
    venue: '',
    doi: '',
    volume: '',
    issue: '',
    pages: '',
    publisher: '',
    bibType: 'misc',
    abstract: '',
    url: '',
    oaPdfUrl: '',
    citedBy: null,
  };
}

interface CrossrefItem {
  DOI?: string;
  title?: string[];
  author?: { family?: string; given?: string; name?: string }[];
  issued?: { 'date-parts'?: (number | null)[][] };
  'published-print'?: { 'date-parts'?: (number | null)[][] };
  'published-online'?: { 'date-parts'?: (number | null)[][] };
  'container-title'?: string[];
  publisher?: string;
  type?: string;
  volume?: string;
  issue?: string;
  page?: string;
  abstract?: string;
  URL?: string;
  'is-referenced-by-count'?: number;
  link?: { URL?: string; 'content-type'?: string }[];
}

function crossrefYear(it: CrossrefItem): number | null {
  for (const d of [it['published-print'], it['published-online'], it.issued]) {
    const y = d?.['date-parts']?.[0]?.[0];
    if (typeof y === 'number' && y > 1000 && y < 3000) return y;
  }
  return null;
}

export function parseCrossrefItem(raw: unknown): ResolvedWork | null {
  const it = raw as CrossrefItem | null;
  if (!it || typeof it !== 'object') return null;
  const title = stripMarkup(it.title?.[0] ?? '');
  if (!title) return null;
  const bibType = CROSSREF_TYPE_TO_BIBTEX[it.type ?? ''] ?? 'misc';
  return {
    ...emptyWork('crossref'),
    title,
    authors: (it.author ?? [])
      .map((a) => (a.family && a.given ? `${a.family}, ${a.given}` : a.family || a.given || a.name || '').trim())
      .filter(Boolean),
    year: crossrefYear(it),
    venue: stripMarkup(it['container-title']?.[0] ?? ''),
    doi: normalizeDoi(it.DOI),
    volume: it.volume ?? '',
    issue: it.issue ?? '',
    pages: (it.page ?? '').replace(/-/g, '–'),
    publisher: it.publisher ?? '',
    bibType,
    abstract: it.abstract ? stripMarkup(it.abstract.replace(/<jats:title>[^<]*<\/jats:title>/g, '')) : '',
    url: it.URL ?? '',
    oaPdfUrl: '',
    citedBy: typeof it['is-referenced-by-count'] === 'number' ? it['is-referenced-by-count'] : null,
  };
}

/** `/works/{doi}` answers `{message: item}`; `/works?query…` answers `{message: {items: […]}}`. */
export function parseCrossrefResponse(json: unknown): ResolvedWork[] {
  const msg = (json as { message?: unknown } | null)?.message as { items?: unknown[] } | undefined;
  if (!msg || typeof msg !== 'object') return [];
  const list = Array.isArray(msg.items) ? msg.items : [msg];
  return list.map(parseCrossrefItem).filter((w): w is ResolvedWork => w !== null);
}

interface OpenAlexItem {
  doi?: string | null;
  title?: string | null;
  display_name?: string | null;
  publication_year?: number | null;
  type?: string | null;
  authorships?: { author?: { display_name?: string } }[];
  primary_location?: { source?: { display_name?: string; host_organization_name?: string } | null; landing_page_url?: string | null } | null;
  biblio?: { volume?: string | null; issue?: string | null; first_page?: string | null; last_page?: string | null } | null;
  cited_by_count?: number;
  best_oa_location?: { pdf_url?: string | null } | null;
  open_access?: { oa_url?: string | null } | null;
  abstract_inverted_index?: Record<string, number[]> | null;
  id?: string;
}

/** OpenAlex abstracts ship as an inverted index: {"word": [positions]}. */
export function invertedIndexToText(idx: Record<string, number[]> | null | undefined): string {
  if (!idx) return '';
  const slots: string[] = [];
  for (const [word, positions] of Object.entries(idx)) for (const p of positions) slots[p] = word;
  return slots.filter(Boolean).join(' ');
}

const OPENALEX_TYPE_TO_BIBTEX: Record<string, string> = {
  article: 'article',
  'book-chapter': 'incollection',
  book: 'book',
  dissertation: 'phdthesis',
  report: 'techreport',
  preprint: 'misc',
  dataset: 'misc',
};

/** Turns "Jane Q. Doe" into "Doe, Jane Q."; names that already hold a comma are kept. */
export function displayNameToFamilyGiven(name: string): string {
  const n = name.trim().replace(/\s+/g, ' ');
  if (!n || n.includes(',')) return n;
  const parts = n.split(' ');
  if (parts.length < 2) return n;
  const family = parts.pop()!;
  return `${family}, ${parts.join(' ')}`;
}

export function parseOpenAlexItem(raw: unknown): ResolvedWork | null {
  const it = raw as OpenAlexItem | null;
  if (!it || typeof it !== 'object') return null;
  const title = stripMarkup(String(it.title || it.display_name || ''));
  if (!title) return null;
  const b = it.biblio ?? {};
  const pages = b.first_page ? (b.last_page && b.last_page !== b.first_page ? `${b.first_page}–${b.last_page}` : b.first_page) : '';
  return {
    ...emptyWork('openalex'),
    title,
    authors: (it.authorships ?? []).map((a) => displayNameToFamilyGiven(a.author?.display_name ?? '')).filter(Boolean),
    year: typeof it.publication_year === 'number' ? it.publication_year : null,
    venue: it.primary_location?.source?.display_name ?? '',
    doi: normalizeDoi(it.doi),
    volume: b.volume ?? '',
    issue: b.issue ?? '',
    pages,
    publisher: it.primary_location?.source?.host_organization_name ?? '',
    bibType: OPENALEX_TYPE_TO_BIBTEX[it.type ?? ''] ?? 'misc',
    abstract: invertedIndexToText(it.abstract_inverted_index),
    url: it.primary_location?.landing_page_url || it.id || '',
    oaPdfUrl: it.best_oa_location?.pdf_url || it.open_access?.oa_url || '',
    citedBy: typeof it.cited_by_count === 'number' ? it.cited_by_count : null,
  };
}

/** `/works/doi:…` answers one work; `/works?search=…` answers `{results: […]}`. */
export function parseOpenAlexResponse(json: unknown): ResolvedWork[] {
  const j = json as { results?: unknown[] } | null;
  if (!j || typeof j !== 'object') return [];
  const list = Array.isArray(j.results) ? j.results : [j];
  return list.map(parseOpenAlexItem).filter((w): w is ResolvedWork => w !== null);
}

/** DOIs printed in text (first pages of a PDF), most frequent first. */
export function findDoisInText(text: string): string[] {
  const counts = new Map<string, number>();
  // PDF text often breaks a DOI at a line end; join "10.1000/abc-\ndef" style splits first.
  const joined = text.replace(/(10\.\d{4,9}\/\S*?)-\s*\n\s*(\S)/g, '$1-$2');
  for (const m of joined.matchAll(/\b(?:doi:?\s*|https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/[^\s"'<>{}]+)/gi)) {
    const doi = normalizeDoi(m[1]);
    if (isDoi(doi)) counts.set(doi, (counts.get(doi) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([d]) => d);
}

export function findArxivIdsInText(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/arXiv:\s*([0-9]{4}\.[0-9]{4,5})(v\d+)?/gi)) out.add(m[1]);
  return [...out];
}

function titleTokens(t: string): string[] {
  return t
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/** Whether the title's words appear in this order in the text (case, accents and punctuation ignored). */
export function titleAppearsInText(title: string, text: string): boolean {
  const t = titleTokens(title);
  if (t.length < 3) return false;
  return ` ${titleTokens(text).join(' ')} `.includes(` ${t.join(' ')} `);
}

/** The front matter of a PDF's text: before its Abstract or References heading, with ±200 characters
 * around every DOI blanked out (a DOI's neighbourhood is usually a citation of another work). */
export function frontMatterOutsideDois(text: string): string {
  const cut = /(^|\n|\s)(abstract|references|bibliography|works cited)\b/i.exec(text);
  let front = cut ? text.slice(0, cut.index) : text;
  const spans: [number, number][] = [];
  for (const m of front.matchAll(/10\.\d{4,9}\/\S+/g)) spans.push([Math.max(0, m.index - 200), m.index + m[0].length + 200]);
  for (const [a, b] of spans.reverse()) front = `${front.slice(0, a)} | ${front.slice(b)}`;
  return front;
}

export type PdfConfirmation = 'confirmed' | 'review' | 'no';

const STOPWORDS = new Set(['a', 'an', 'the', 'of', 'on', 'in', 'and', 'or', 'for', 'to', 'with', 'by', 'from', 'at', 'as', 'is', 'its', 'their', 'toward', 'towards']);
/**
 * Words (and word stems) that mark a work as a notice about, an answer to, or a re-run of another
 * work: comments, replies, rebuttals, corrections, retractions, withdrawals, clarifications,
 * editorials, notes, updates, addenda, replications, and "revisiting" or "reconsidering" pieces.
 * Such works print the original's title (and often its DOI), so their titles nearly match.
 */
const NOTICE_WORD = new RegExp(
  '^(' +
    [
      'comments?', 'commentar(y|ies)', 'repl(y|ies|ying)', 'respon(se|ses|ding)', 'rejoinders?',
      'rebut\\w*', 'critiques?', 'critici[sz]\\w*', 'errat(um|a)', 'corrigend(um|a)', 'correct\\w*',
      'retract\\w*', 'withdr[ae]w\\w*', 'clarif\\w*', 'editorials?', 'notes?', 'updated?', 'updates',
      'addend(um|a)', 'discussions?', 'revisit\\w*', 'reconsider\\w*', 'reexamin\\w*', 'reassess\\w*',
      'replicat\\w*', 'reanalys[ie]s', 'reanaly[sz]\\w*', 'reappraisal', 'concern',
    ].join('|') +
    ')$'
);

/** Titles as words, with "re-examining" joined into "reexamining" so the stem list finds it. */
function noticeTokens(title: string): string[] {
  return titleTokens(title.replace(/\bre[-\u2010\u2011]\s*(?=[a-z])/gi, 're'));
}

/** Words of `title` that are not in `workTitle` and are not stopwords. */
function extraWords(title: string, workTitle: string): string[] {
  const work = new Set(titleTokens(workTitle));
  return titleTokens(title).filter((w) => !work.has(w) && !STOPWORDS.has(w));
}

/**
 * Whether `title` carries a notice or response marker that `workTitle` does not: "Comment on …",
 * "Correction: …", "Revisiting …", "Rebuttal: …", "… : A Replication", "Expression of Concern: …".
 * A marker the work's own title also has (a paper really called "Routines Revisited") does not count.
 */
export function addsNoticeMarker(title: string, workTitle: string): boolean {
  const work = new Set(noticeTokens(workTitle));
  return noticeTokens(title).some((w) => !work.has(w) && NOTICE_WORD.test(w));
}

/** Whether exactly one of two titles is a notice or response to the other (either way round). */
export function noticeMismatch(a: string, b: string): boolean {
  return addsNoticeMarker(a, b) || addsNoticeMarker(b, a);
}

/** Whether one title (the PDF's or the record's) confirms the work found through a DOI in the PDF. */
function titleVerdict(title: string, workTitle: string, isPdfTitle: boolean): PdfConfirmation {
  if (!titleTokens(title).length) return 'no';
  // The PDF's own title naming it a reply or notice rules it out. A record title may be one the
  // person typed, so it only ever lowers the verdict to review.
  const notice = noticeMismatch(title, workTitle);
  if (notice && isPdfTitle) return 'no';
  const sim = titleSimilarity(workTitle, title);
  if (!notice && sim >= 0.95 && sameWords(title, workTitle)) return 'confirmed';
  return sim >= MATCH_THRESHOLD ? 'review' : 'no';
}

/** No word (other than stopwords) in either title that the other lacks. */
export function sameWords(a: string, b: string): boolean {
  return extraWords(a, b).length === 0 && extraWords(b, a).length === 0;
}

/**
 * A DOI or arXiv id found in a PDF may belong to a paper it cites (a reply, a review, a working
 * paper). 'confirmed' only when the PDF's own title, or the record's real title, is the work's
 * title (near-identical, at most one extra word, and not a comment or reply). A close but not
 * identical title gives 'review'. With neither title, a title printed in the front matter away
 * from any DOI is only enough for 'review'.
 */
export function confirmsPdf(workTitle: string, ctx: { title: string; pdfTitle?: string; pdfText?: string }): PdfConfirmation {
  if (!workTitle.trim()) return 'no';
  const pdfTitle = ctx.pdfTitle?.trim() ?? '';
  const recordTitle = isPlaceholder('title', ctx.title) ? '' : ctx.title.trim();
  if (pdfTitle || recordTitle) {
    // The PDF's own title marking it as a reply, notice or correction overrides everything else.
    if (pdfTitle && noticeMismatch(pdfTitle, workTitle)) return 'no';
    const verdicts = [
      ...(pdfTitle ? [titleVerdict(pdfTitle, workTitle, true)] : []),
      ...(recordTitle ? [titleVerdict(recordTitle, workTitle, false)] : []),
    ];
    return verdicts.includes('confirmed') ? 'confirmed' : verdicts.includes('review') ? 'review' : 'no';
  }
  return titleAppearsInText(workTitle, frontMatterOutsideDois(ctx.pdfText ?? '')) ? 'review' : 'no';
}

/** Score given to a work whose title was found only in the PDF's text: high, but below auto-apply. */
export const TEXT_ONLY_SCORE = 0.9;

/** Dice coefficient over word bigrams (words alone for very short titles); 1 means the same title. */
export function titleSimilarity(a: string, b: string): number {
  const ta = titleTokens(a);
  const tb = titleTokens(b);
  if (!ta.length || !tb.length) return 0;
  if (ta.join(' ') === tb.join(' ')) return 1;
  const grams = (t: string[]) => (t.length < 3 ? t : t.slice(1).map((w, i) => `${t[i]} ${w}`));
  const ga = grams(ta);
  const gb = grams(tb);
  const bag = new Map<string, number>();
  for (const g of ga) bag.set(g, (bag.get(g) ?? 0) + 1);
  let shared = 0;
  for (const g of gb) {
    const n = bag.get(g) ?? 0;
    if (n > 0) {
      shared++;
      bag.set(g, n - 1);
    }
  }
  return (2 * shared) / (ga.length + gb.length);
}

/** Family names from an "A, B; C, D" or "A B and C D" author string. */
export function authorSurnames(authors: string | string[]): string[] {
  const list = Array.isArray(authors) ? authors : authors.split(/;|\band\b/);
  return list
    .map((a) => {
      const s = a.trim();
      if (!s) return '';
      const fam = s.includes(',') ? s.split(',')[0] : s.split(/\s+/).pop() ?? '';
      return fam.toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '');
    })
    .filter((s) => s.length > 1);
}

export interface MatchQuery {
  title: string;
  authors: string;
  year: number | null;
}

export interface ScoredWork {
  work: ResolvedWork;
  score: number;
}

/**
 * Scores a title-search candidate. Title similarity carries the score; a shared author surname
 * or the same year adds a little, a clearly different year or no shared author takes some away.
 */
export function scoreCandidate(q: MatchQuery, w: ResolvedWork): number {
  let score = titleSimilarity(q.title, w.title);
  // A reply, correction or notice and the work it is about share most of their title. Never let
  // one stand in for the other: keep the score below a match, so the person chooses.
  if (noticeMismatch(q.title, w.title)) return Math.min(NOTICE_SCORE_CAP, score);
  // Fill in without asking only when the titles have the same words: any extra word, however
  // close the rest, keeps the score below the bulk auto-fill line so the person reviews it.
  const exact = sameWords(q.title, w.title);
  const mine = authorSurnames(q.authors);
  if (mine.length && w.authors.length) {
    const theirs = new Set(authorSurnames(w.authors));
    score += mine.some((s) => theirs.has(s)) ? 0.08 : -0.15;
  }
  if (q.year && w.year) score += q.year === w.year ? 0.05 : Math.abs(q.year - w.year) <= 1 ? 0 : -0.1;
  score = Math.max(0, Math.min(1, score));
  return exact ? score : Math.min(score, REVIEW_SCORE_CAP);
}

/** A title match is proposed only at or above this score. */
export const MATCH_THRESHOLD = 0.82;
/** Highest score for a candidate that is a notice about the searched work, or the other way round. */
export const NOTICE_SCORE_CAP = 0.8;
/** Highest score for a title with any word the other lacks: a match to review, never auto-filled. */
export const REVIEW_SCORE_CAP = 0.92;
/** Bulk lookups fill empty fields without asking only at or above this score. */
export const AUTO_APPLY_THRESHOLD = 0.93;

export function rankCandidates(q: MatchQuery, works: ResolvedWork[]): ScoredWork[] {
  return works.map((work) => ({ work, score: scoreCandidate(q, work) })).sort((a, b) => b.score - a.score);
}

export type FieldName = 'title' | 'authors' | 'year' | 'venue' | 'doi' | 'volume' | 'issue' | 'pages' | 'publisher' | 'abstract';

export interface MergedWork {
  values: Partial<Record<FieldName, string>>;
  from: Partial<Record<FieldName, ResolverSource>>;
  bibType: string;
  oaPdfUrl: string;
  url: string;
  citedBy: number | null;
}

const FIELD_ORDER: FieldName[] = ['title', 'authors', 'year', 'venue', 'doi', 'volume', 'issue', 'pages', 'publisher', 'abstract'];

function fieldOf(w: ResolvedWork, f: FieldName): string {
  switch (f) {
    case 'authors':
      return w.authors.join('; ');
    case 'year':
      return w.year ? String(w.year) : '';
    case 'abstract':
      return w.abstract;
    default:
      return w[f];
  }
}

/**
 * Merges records for the same work. Crossref is the registration agency for most DOIs, so its
 * bibliographic fields win; OpenAlex fills what Crossref left empty (often the abstract) and adds
 * the open-access PDF link and citation count.
 */
export function mergeWorks(works: ResolvedWork[]): MergedWork | null {
  const ordered = [...works].sort((a, b) => (a.source === b.source ? 0 : a.source === 'crossref' ? -1 : 1));
  if (!ordered.length) return null;
  const out: MergedWork = { values: {}, from: {}, bibType: 'misc', oaPdfUrl: '', url: '', citedBy: null };
  for (const f of FIELD_ORDER) {
    for (const w of ordered) {
      const v = fieldOf(w, f).trim();
      if (v) {
        out.values[f] = v;
        out.from[f] = w.source;
        break;
      }
    }
  }
  out.bibType = ordered.find((w) => w.bibType !== 'misc')?.bibType ?? 'misc';
  out.oaPdfUrl = ordered.find((w) => w.oaPdfUrl)?.oaPdfUrl ?? '';
  out.url = out.values.doi ? doiUrl(out.values.doi) : ordered.find((w) => w.url)?.url ?? '';
  const cites = ordered.map((w) => w.citedBy).filter((n): n is number => n !== null);
  out.citedBy = cites.length ? Math.max(...cites) : null;
  return out;
}

export interface CurrentDetails {
  title: string;
  authors: string;
  year: number | null;
  venue: string;
  doi: string | null;
  abstract: string;
  volume: string;
  issue: string;
  pages: string;
  publisher: string;
}

export interface FieldChange {
  field: FieldName;
  label: string;
  current: string;
  proposed: string;
  source: ResolverSource;
  /** Ticked in the review dialog (and applied by bulk lookups): the field is empty or a placeholder. */
  fillsGap: boolean;
}

export const FIELD_LABEL: Record<FieldName, string> = {
  title: 'Title',
  authors: 'Authors',
  year: 'Year',
  venue: 'Journal / venue',
  doi: 'DOI',
  volume: 'Volume',
  issue: 'Issue',
  pages: 'Pages',
  publisher: 'Publisher',
  abstract: 'Abstract',
};

/** Abstracts and titles that the importer wrote as placeholders count as empty. */
export function isPlaceholder(field: FieldName, value: string): boolean {
  const v = value.trim();
  if (!v) return true;
  if (field === 'abstract') return /^Imported .+\(\d+ KB\)\./.test(v)
    || v === 'Stored in local BLAKE3 CAS and indexed in Tantivy BM25F + SQLite WAL.';
  if (field === 'title') return /\.(pdf|epub)$/i.test(v) || (/^[\w-]+$/.test(v) && /[_-]/.test(v));
  return false;
}

function currentOf(c: CurrentDetails, f: FieldName): string {
  switch (f) {
    case 'authors':
      return c.authors;
    case 'year':
      return c.year ? String(c.year) : '';
    case 'doi':
      return c.doi ?? '';
    default:
      return c[f] ?? '';
  }
}

function same(f: FieldName, a: string, b: string): boolean {
  if (f === 'doi') return normalizeDoi(a) === normalizeDoi(b);
  if (f === 'title') return titleSimilarity(a, b) === 1;
  const n = (s: string) => s.toLowerCase().replace(/[\s.–-]+/g, ' ').trim();
  return n(a) === n(b);
}

/** The fields where the looked-up record differs from what the library holds. */
export function proposeChanges(current: CurrentDetails, merged: MergedWork): FieldChange[] {
  const out: FieldChange[] = [];
  for (const f of FIELD_ORDER) {
    const proposed = merged.values[f];
    if (!proposed) continue;
    const cur = currentOf(current, f);
    if (cur && same(f, cur, proposed)) continue;
    out.push({ field: f, label: FIELD_LABEL[f], current: cur, proposed, source: merged.from[f]!, fillsGap: isPlaceholder(f, cur) });
  }
  return out;
}

/** The title to search with: the record's title unless it is a placeholder, else the PDF's own. */
export function bestQueryTitle(recordTitle: string, pdfTitle: string): string {
  const rec = recordTitle.trim();
  if (rec && !isPlaceholder('title', rec) && rec.split(/\s+/).length >= 3) return rec;
  const pdf = pdfTitle.trim();
  return pdf.split(/\s+/).length >= 3 ? pdf : rec.replace(/[_-]+/g, ' ');
}
