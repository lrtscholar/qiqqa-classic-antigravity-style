// Library quick search modes (as in Zotero's search box): "Title, creator, year", "All fields and
// tags" and "Everything" (adds the full text of PDFs). Pure helpers, unit-tested: mode settings,
// accent and typography folding, the safe full-text query sent to the desktop index, full-text
// hits per paper with page and snippet, and the browser build's own page-text search.

import { loadLocalJson, saveLocalJson } from './local_store';
import type { DocRecord } from './bridge';

export type QuickSearchMode = 'fields' | 'all' | 'everything';

export const QUICK_SEARCH_MODES: { id: QuickSearchMode; label: string; hint: string }[] = [
  { id: 'fields', label: 'Title, creator, year', hint: 'Matches titles, authors, years and citation keys.' },
  { id: 'all', label: 'All fields and tags', hint: 'Matches every field, tags, comments, annotations and OCR text.' },
  { id: 'everything', label: 'Everything', hint: 'All fields and tags, plus the full text of your PDFs.' },
];

/** The search box's placeholder for a mode (its label, as Zotero's box shows the mode in use). */
export function quickSearchPlaceholder(mode: QuickSearchMode): string {
  return QUICK_SEARCH_MODES.find((m) => m.id === mode)?.label ?? 'Search';
}

const PREFS_KEY = 'folio_quick_search_v1';

export interface QuickSearchPrefs {
  mode: QuickSearchMode;
}

export function loadQuickSearchPrefs(): QuickSearchPrefs {
  return loadLocalJson<QuickSearchPrefs>(
    PREFS_KEY,
    'the quick search mode',
    (v) => {
      const m = (v as { mode?: unknown } | null)?.mode;
      return m === 'fields' || m === 'all' || m === 'everything' ? { mode: m } : null;
    },
    () => ({ mode: 'all' })
  );
}

export function saveQuickSearchPrefs(p: QuickSearchPrefs): void {
  saveLocalJson(PREFS_KEY, p, 'the quick search mode');
}

/** The query evaluator's default field for a mode (unfielded words search this). */
export function defaultFieldFor(mode: QuickSearchMode): string {
  return mode === 'fields' ? 'quick' : 'all';
}

const TYPO: Record<string, string> = {
  '‘': "'", '’': "'", '‚': "'", '‛': "'", '′': "'", '´': "'", '`': "'",
  '“': '"', '”': '"', '„': '"', '″': '"',
  '‐': '-', '‑': '-', '‒': '-', '–': '-', '—': '-', '−': '-',
  'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ø': 'o', 'ł': 'l', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i',
};

/**
 * Lower-case text with accents removed and typographic characters made plain, so "cafe" finds
 * "Café", "can't" finds "can’t" and "h2o" finds "H₂O". ASCII text is only lower-cased (fast path).
 */
export function foldForSearch(s: string): string {
  // eslint-disable-next-line no-control-regex
  if (!/[^\x00-\x7f]/.test(s)) return s.toLowerCase();
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’‚‛′´`“”„″‐-—−ßæœøłđðþı]/gi, (c) => TYPO[c.toLowerCase()] ?? TYPO[c] ?? c)
    .toLowerCase();
}

/** Re-run the submitted local query when the rest of the catalog arrives.
 * This is deliberately independent of text being edited in the search box. */
export function catalogMatches(q: string, docs: DocRecord[]) {
  const { words, phrases } = queryTerms(q);
  const terms = [...words, ...phrases];
  const scored = docs
    .map((d) => {
      const text = foldForSearch(`${d.title} ${d.authors_display} ${d.abstract_text} ${d.tags.join(' ')}`)
        .replace(/[^\p{L}\p{N}' -]+/gu, ' ').replace(/\s+/g, ' ');
      const hits = terms.reduce((acc, t) => acc + (text.includes(t) ? 1 : 0), 0);
      return { d, score: terms.length ? hits / terms.length : 0 };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  const hits = scored.map(({ d, score }) => ({
    doc_id: d.id, title: d.title, location: 'abstract', score,
    snippet_html: d.abstract_text.length <= 180 ? d.abstract_text : d.abstract_text.slice(0, 180).replace(/\s+\S*$/, '') + '…',
  }));
  const excerpts = scored.filter(({ d }) => d.abstract_text.trim()).slice(0, 4).map(({ d, score }) => ({
    doc_id: d.id, title: d.title, location: `@${d.citekey}`, sentence: d.abstract_text, score,
  }));
  return { hits, excerpts };
}

/** Whether a page-text lookup can preserve the meaning of a quick search. */
export function allowsFullTextFallback(query: string): boolean {
  // Quoted text is literal. Field qualifiers, ranges, negation and other query
  // operators have metadata semantics the page index's words-and-phrases query cannot enforce.
  const syntax = query.replace(/"[^"]*"/g, 'phrase');
  return !/(?:^|\s)(?:[+!-]|[A-Za-z0-9_]+:|(?:AND|OR|NOT|&&|\|\|)(?=\s|$))|[()[\]{}~^*?]/.test(syntax);
}

/** Words and "quoted phrases" of a query, without field prefixes, operators or excluded terms. */
export function queryTerms(query: string): { words: string[]; phrases: string[] } {
  const words: string[] = [];
  const phrases: string[] = [];
  const re = /(-|\+|!)?(?:[A-Za-z_]+:)?(?:"([^"]*)"|(\S+))/g;
  for (const m of query.matchAll(re)) {
    if (m[1] === '-' || m[1] === '!') continue;
    if (m[2] !== undefined) {
      const p = foldForSearch(m[2]).replace(/[^\p{L}\p{N}' -]+/gu, ' ').replace(/\s+/g, ' ').trim();
      if (p) phrases.push(p);
      continue;
    }
    const raw = m[3];
    if (/^(AND|OR|NOT|&&|\|\|)$/.test(raw)) continue;
    for (const w of foldForSearch(raw).split(/[^\p{L}\p{N}]+/u)) if (w.length > 0) words.push(w);
  }
  return { words: [...new Set(words)], phrases: [...new Set(phrases)] };
}

/**
 * The query sent to the desktop full-text index (Tantivy): every word and phrase required,
 * nothing else (so a stray quote, colon or bracket can never make the index refuse the query).
 */
export function toFullTextIndexQuery(query: string): string {
  const { words, phrases } = queryTerms(query);
  const parts = [...phrases.map((p) => `+"${p.replace(/"/g, '')}"`), ...words.filter((w) => w.length > 1 || /\d/.test(w)).map((w) => `+${w}`)];
  return parts.slice(0, 24).join(' ');
}

/** Keys of the browser's page-text store whose paper is gone (deleted, or not kept in this browser any more). */
export function staleIndexKeys(keys: Iterable<string>, live: Set<string>): string[] {
  return [...keys].filter((k) => !live.has(k));
}

/** Limits a full-text index query (from `toFullTextIndexQuery`) to one paper's passages. */
export function indexQueryForDoc(indexQuery: string, docId: string): string {
  const id = docId.replace(/["\\]/g, '');
  return `+doc_id:"${id}" ${indexQuery}`.trim();
}

/** One part of a snippet; `mark` parts are the matched words. */
export interface SnippetPart {
  text: string;
  mark: boolean;
}

/** Where a paper matched in its full text. */
export interface FullTextHit {
  docId: string;
  /** 1-based page, or null when the match is not tied to a page (abstract or EPUB chapter). */
  page: number | null;
  /** EPUB chapter or other location label when there is no page. */
  where: string;
  snippet: SnippetPart[];
  score: number;
}

/** A desktop search result as `search_library_hybrid` returns it. */
export interface IndexSearchHit {
  chunk_id: string;
  doc_id: string;
  title: string;
  location: string;
  snippet_html: string;
  score: number;
}

function decodeEntities(s: string): string {
  return s.replace(/&(amp|lt|gt|quot|#39|#x27|apos);/g, (_m, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'", apos: "'" })[e] ?? _m);
}

/** Splits Tantivy's snippet HTML (only `<b>` marks, text escaped) into parts; other tags are dropped. */
export function snippetParts(snippetHtml: string): SnippetPart[] {
  const out: SnippetPart[] = [];
  let mark = false;
  for (const piece of snippetHtml.split(/(<\/?b>)/i)) {
    if (/^<b>$/i.test(piece)) mark = true;
    else if (/^<\/b>$/i.test(piece)) mark = false;
    else {
      const text = decodeEntities(piece.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ');
      if (text) out.push({ text, mark });
    }
  }
  return out;
}

/** Every lexical hit (several per paper), with page and snippet; vector-only hits are left out. */
export function hitList(hits: IndexSearchHit[]): FullTextHit[] {
  const out: FullTextHit[] = [];
  for (const h of hits) {
    if (!h.doc_id || h.location === 'semantic') continue;
    const one = hitsByDoc([h]).get(h.doc_id);
    if (one) out.push(one);
  }
  return out;
}

/**
 * Best full-text hit per paper from the desktop index. Vector-only ("semantic") results are left
 * out: "Everything" shows papers whose text contains the words, not papers that seem related.
 */
export function hitsByDoc(hits: IndexSearchHit[]): Map<string, FullTextHit> {
  const out = new Map<string, FullTextHit>();
  for (const h of hits) {
    if (!h.doc_id || h.location === 'semantic') continue;
    const pageMatch = /^page:(\d+)$/.exec(h.location);
    // The record's own entry (chunk "<id>:0") holds the abstract, not page text.
    const isRecord = h.chunk_id.endsWith(':0');
    const page = pageMatch && !isRecord ? Number(pageMatch[1]) : null;
    const where = isRecord ? 'abstract' : page ? `page ${page}` : h.location.startsWith('epubcfi') ? 'chapter' : h.location;
    const parts = snippetParts(h.snippet_html);
    if (!parts.some((p) => p.mark) && isRecord) continue;
    const prev = out.get(h.doc_id);
    if (!prev || h.score > prev.score) out.set(h.doc_id, { docId: h.doc_id, page, where, snippet: parts, score: h.score });
  }
  return out;
}

/** Plain text of a snippet ("…" between parts is already in the text). */
export function snippetText(parts: SnippetPart[]): string {
  return parts.map((p) => p.text).join('').trim();
}

// ------------------------------------------------------------------------------------------
// Browser build: search page text extracted from the PDFs kept in this browser.
// ------------------------------------------------------------------------------------------

/** Page texts of one paper, already folded with foldForSearch. */
export type FoldedPages = string[];

function snippetAround(text: string, at: number, len: number): SnippetPart[] {
  const from = Math.max(0, at - 70);
  const to = Math.min(text.length, at + len + 90);
  return [
    { text: `${from > 0 ? '…' : ''}${text.slice(from, at)}`, mark: false },
    { text: text.slice(at, at + len), mark: true },
    { text: `${text.slice(at + len, to)}${to < text.length ? '…' : ''}`, mark: false },
  ].filter((p) => p.text);
}

/**
 * Finds the first page of each paper that holds every word and phrase of the query.
 * Scores count matches on that page, so denser pages rank higher.
 */
export function searchFoldedPages(index: Map<string, FoldedPages>, query: string, limit = 200): Map<string, FullTextHit> {
  const { words, phrases } = queryTerms(query);
  const needles = [...phrases, ...words.filter((w) => w.length > 1 || /\d/.test(w))];
  const out = new Map<string, FullTextHit>();
  if (needles.length === 0) return out;
  for (const [docId, pages] of index) {
    for (let i = 0; i < pages.length; i++) {
      const text = pages[i];
      if (!needles.every((n) => text.includes(n))) continue;
      const first = needles[0];
      const at = text.indexOf(first);
      let score = 0;
      for (const n of needles) score += text.split(n).length - 1;
      out.set(docId, { docId, page: i + 1, where: `page ${i + 1}`, snippet: snippetAround(text, at, first.length), score });
      break;
    }
    if (out.size >= limit) break;
  }
  return out;
}
