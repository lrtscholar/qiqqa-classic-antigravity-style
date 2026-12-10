// Pure core for the reader's References tab (unit-tested, no DOM): rows from OpenAlex reference
// lists or from the reference list parsed out of the PDF's own text, and which rows are already
// in the library (same DOI, or same title and a compatible year).

import { normalizeDoi, type ResolvedWork } from './metadata_resolve_core';
import type { RefEntry as PdfRefEntry } from './reader_ref_index';

export interface RefRow {
  key: string;
  /** Title when known (OpenAlex); empty for raw PDF entries. */
  title: string;
  authors: string;
  year: number | null;
  venue: string;
  /** Normalized DOI or ''. */
  doi: string;
  /** Raw reference text (PDF entries). */
  text: string;
  /** Where the entry sits in the PDF (PDF entries). */
  page: number | null;
  top: number | null;
}

export interface LibraryDocRef {
  id: string;
  title: string;
  doi?: string | null;
  year?: number | null;
}

export function foldTitle(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function shortAuthors(list: string[]): string {
  const sur = (n: string) => (n.includes(',') ? n.split(',')[0] : n.split(/\s+/).pop() ?? n).trim();
  if (!list.length) return '';
  if (list.length === 1) return sur(list[0]);
  if (list.length === 2) return `${sur(list[0])} & ${sur(list[1])}`;
  return `${sur(list[0])} et al.`;
}

/** Rows in the order of the paper's reference list (`ids`), for the works OpenAlex returned. */
export function rowsFromOpenAlex(ids: string[], works: Map<string, ResolvedWork>): RefRow[] {
  const out: RefRow[] = [];
  for (const id of ids) {
    const w = works.get(id);
    if (!w) continue;
    out.push({ key: `oa:${id}`, title: w.title, authors: shortAuthors(w.authors), year: w.year, venue: w.venue, doi: normalizeDoi(w.doi), text: '', page: null, top: null });
  }
  return out;
}

const DOI_IN_TEXT = /\b(10\.\d{4,9}\/[^\s"<>]+)/i;

/** A DOI written in a reference entry (trailing punctuation removed), or ''. */
export function doiInText(text: string): string {
  const m = DOI_IN_TEXT.exec(text);
  return m ? normalizeDoi(m[1].replace(/[.,;)\]]+$/, '')) : '';
}

export function rowsFromPdf(refs: PdfRefEntry[]): RefRow[] {
  return refs.map((r, i) => ({
    key: `pdf:${i}`,
    title: '',
    authors: r.firstAuthor,
    year: /^\d{4}/.test(r.year) ? Number(r.year.slice(0, 4)) : null,
    venue: '',
    doi: doiInText(r.text),
    text: r.text,
    page: r.page,
    top: r.top,
  }));
}

/**
 * The library record a row points to: same DOI; or, for rows with a title, the same folded title
 * and no conflicting year; or, for raw PDF entries, a library title of at least four words whose
 * words all appear in the entry, with a compatible year.
 */
export function libraryMatch(row: RefRow, docs: LibraryDocRef[]): LibraryDocRef | null {
  if (row.doi) {
    const hit = docs.find((d) => d.doi && normalizeDoi(d.doi) === row.doi);
    if (hit) return hit;
  }
  const yearOk = (d: LibraryDocRef) => !d.year || !row.year || d.year === row.year;
  if (row.title) {
    const t = foldTitle(row.title);
    return (t && docs.find((d) => foldTitle(d.title) === t && yearOk(d))) || null;
  }
  if (row.text) {
    const hay = ` ${foldTitle(row.text)} `;
    for (const d of docs) {
      const t = foldTitle(d.title);
      if (t.split(' ').length >= 4 && hay.includes(` ${t} `) && yearOk(d)) return d;
    }
  }
  return null;
}
