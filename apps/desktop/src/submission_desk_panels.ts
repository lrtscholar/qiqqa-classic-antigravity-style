// Submission Desk panels (pure, unit-tested): reference health of the manuscript's cited library
// records, and how the target journal and its field show up among those references.
// Inputs are the manuscript text, the library records and the app's ABDC / Nature-Science journal set;
// nothing here invents data, so an empty input gives an empty result.

import { extractCitekeys, extractInTextCitations, splitManuscript } from './submission_desk_core';

/** The library fields these panels read (a subset of DocRecord). */
export interface PanelDoc {
  id: string;
  doc_kind: string;
  title: string;
  authors_display: string;
  year: number | null;
  venue: string;
  citekey: string;
  doi: string | null;
}

export type ReferenceProblem = 'no_doi' | 'no_year' | 'no_venue' | 'no_full_text' | 'duplicate_doi';

export const REFERENCE_PROBLEM_LABELS: Record<ReferenceProblem, string> = {
  no_doi: 'No DOI',
  no_year: 'No year',
  no_venue: 'No venue',
  no_full_text: 'No PDF or text',
  duplicate_doi: 'Same DOI as another record',
};

export interface ReferenceRow {
  doc: PanelDoc;
  problems: ReferenceProblem[];
  /** Citekeys of other library records with the same DOI (for duplicate_doi). */
  duplicates: string[];
}

export interface ReferenceHealth {
  /** Distinct citations in the manuscript (@citekeys plus author–year citations). */
  citedCount: number;
  /** Cited library records (each record once). */
  resolved: PanelDoc[];
  /** @citekeys with no library record. */
  unknownCitekeys: string[];
  /** Author–year citations that match no library record, as "Surname (year)". */
  unmatchedAuthorYear: string[];
  /** Resolved records with at least one problem, worst first. */
  rows: ReferenceRow[];
  /** Resolved records with a year, and how many of them are from the last five years. */
  datedCount: number;
  recentCount: number;
}

export function normalizeDoi(doi: string | null | undefined): string {
  return (doi ?? '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//, '')
    .replace(/^doi:\s*/, '');
}

function surnameKey(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '');
}

/** First author's surname from "Surname, Given; Surname2, Given2" (or "Given Surname"). */
export function firstSurname(authorsDisplay: string): string {
  const first = (authorsDisplay.split(/;| and | & /)[0] ?? '').trim();
  if (!first) return '';
  if (first.includes(',')) return first.split(',')[0].trim();
  const parts = first.split(/\s+/);
  return parts[parts.length - 1] ?? '';
}

/** Classifies one cited record. `byDoi` maps a normalized DOI to every library record that carries it. */
export function classifyReference(doc: PanelDoc, byDoi: Map<string, PanelDoc[]>): ReferenceRow {
  const problems: ReferenceProblem[] = [];
  const doi = normalizeDoi(doc.doi);
  if (!doi) problems.push('no_doi');
  if (doc.year == null) problems.push('no_year');
  if (!doc.venue.trim()) problems.push('no_venue');
  if (doc.doc_kind.startsWith('vanilla')) problems.push('no_full_text');
  const duplicates = doi ? (byDoi.get(doi) ?? []).filter((o) => o.id !== doc.id).map((o) => o.citekey) : [];
  if (duplicates.length) problems.push('duplicate_doi');
  return { doc, problems, duplicates };
}

export function assessReferenceHealth(manuscript: string, docs: PanelDoc[], currentYear: number): ReferenceHealth {
  const body = splitManuscript(manuscript).body;
  const keys = Array.from(extractCitekeys(body));
  const authorYear = Array.from(extractInTextCitations(body).values());
  const byKey = new Map(docs.map((d) => [d.citekey, d]));
  const byDoi = new Map<string, PanelDoc[]>();
  for (const d of docs) {
    const k = normalizeDoi(d.doi);
    if (k) byDoi.set(k, [...(byDoi.get(k) ?? []), d]);
  }
  const resolvedById = new Map<string, PanelDoc>();
  const unknownCitekeys: string[] = [];
  for (const k of keys) {
    const d = byKey.get(k);
    if (d) resolvedById.set(d.id, d);
    else unknownCitekeys.push(k);
  }
  const unmatchedAuthorYear: string[] = [];
  for (const c of authorYear) {
    const year = Number.parseInt(c.year, 10);
    const hit = docs.find((d) => d.year === year && surnameKey(firstSurname(d.authors_display)) === surnameKey(c.surname));
    if (hit) resolvedById.set(hit.id, hit);
    else unmatchedAuthorYear.push(`${c.surname} (${c.year})`);
  }
  const resolved = Array.from(resolvedById.values());
  const rows = resolved
    .map((d) => classifyReference(d, byDoi))
    .filter((r) => r.problems.length > 0)
    .sort((a, b) => b.problems.length - a.problems.length || a.doc.citekey.localeCompare(b.doc.citekey));
  const dated = resolved.filter((d) => d.year != null);
  return {
    citedCount: keys.length + authorYear.length,
    resolved,
    unknownCitekeys,
    unmatchedAuthorYear,
    rows,
    datedCount: dated.length,
    recentCount: dated.filter((d) => (d.year as number) >= currentYear - 4).length,
  };
}

// ---------------------------------------------------------------------------
// Target journal fit
// ---------------------------------------------------------------------------

export interface FitJournal {
  title: string;
  shortTitle: string;
  fieldId: string;
  rank: string;
}

export interface JournalFit {
  /** The target journal in the app's ABDC / Nature-Science set, or null when it is not there. */
  target: FitJournal | null;
  /** Cited library records considered (the denominator). */
  citedCount: number;
  /** Cited records published in the target journal itself. */
  sameJournal: number;
  /** Cited records published in any journal of the target's field (the target included). */
  sameField: number;
  /** Cited records in the app's journal set, by tier. */
  byRank: Record<string, number>;
}

export function normalizeVenue(v: string): string {
  return v
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/^\s*the\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Finds a venue in the journal set by full or short title (case, punctuation, "The" and "&" ignored). */
export function matchJournal(venue: string, journals: FitJournal[]): FitJournal | null {
  const v = normalizeVenue(venue);
  if (!v) return null;
  return journals.find((j) => normalizeVenue(j.title) === v || normalizeVenue(j.shortTitle) === v) ?? null;
}

export function assessJournalFit(targetName: string, cited: PanelDoc[], journals: FitJournal[]): JournalFit {
  const target = matchJournal(targetName, journals);
  const byRank: Record<string, number> = {};
  let sameJournal = 0;
  let sameField = 0;
  for (const d of cited) {
    const j = matchJournal(d.venue, journals);
    if (!j) continue;
    byRank[j.rank] = (byRank[j.rank] ?? 0) + 1;
    if (target && j.title === target.title) sameJournal++;
    if (target && j.fieldId === target.fieldId) sameField++;
  }
  return { target, citedCount: cited.length, sameJournal, sameField, byRank };
}

/** "3 of 12 (25%)", or "0 of 0" when there is nothing to divide by. */
export function shareLabel(n: number, of: number): string {
  return of > 0 ? `${n} of ${of} (${Math.round((n / of) * 100)}%)` : '0 of 0';
}
