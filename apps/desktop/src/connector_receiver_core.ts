// Pure helpers for records the browser extension sends as raw RIS, BibTeX, CSL-JSON or PubMed
// text (desktop event `folio://connector-items`). Parsing uses the same parsers as file import
// (bib_formats.ts), so a captured record and an imported file map to fields the same way.

import {
  parseBibtexRecords,
  parseCslJsonRecords,
  parseNbibRecords,
  parseRisRecords,
  type ParsedBibRecord,
} from './bib_formats';
import { normTitle, sameWorkWithoutDoi } from './library_dupes_core';

/** Where the items of one browser save go: tags, reading stage, note and a collection to file them in. */
export interface ConnectorTarget {
  tags: string[];
  readingStage?: string;
  note?: string;
  collectionId?: string;
}

export type CapturedFormat = 'ris' | 'bibtex' | 'csl-json' | 'nbib';

export interface CapturedRawItem {
  key: string;
  title: string;
  format: CapturedFormat;
  text: string;
  sourceUrl: string;
}

/** Payload of `folio://connector-items`. */
export interface ConnectorItemsEvent {
  sessionId: string;
  target: ConnectorTarget;
  items: CapturedRawItem[];
}

/** Payload of `folio://connector-session-updated`. */
export interface ConnectorSessionUpdatedEvent {
  sessionId: string;
  previous: ConnectorTarget;
  target: ConnectorTarget;
  docIds: string[];
}

/** What the app made of one raw item, sent back with `connector_bind_items`. */
export interface ConnectorBinding {
  key: string;
  docId?: string;
  status: 'saved' | 'duplicate' | 'failed';
  message?: string;
}

/** A target with only well-formed values (the desktop already trims and caps them). */
export function normalizeTarget(raw: unknown): ConnectorTarget {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const tags = Array.isArray(o.tags) ? o.tags.map((t) => String(t).trim()).filter(Boolean) : [];
  const t: ConnectorTarget = { tags: Array.from(new Set(tags)) };
  if (typeof o.readingStage === 'string' && o.readingStage.trim()) t.readingStage = o.readingStage.trim();
  if (typeof o.note === 'string' && o.note.trim()) t.note = o.note.trim();
  if (typeof o.collectionId === 'string' && o.collectionId.trim()) t.collectionId = o.collectionId.trim();
  return t;
}

/** The first record in a captured item's text, with the page address when the record has none. */
export function recordFromCapturedItem(item: CapturedRawItem): ParsedBibRecord | null {
  let recs: ParsedBibRecord[] = [];
  try {
    if (item.format === 'ris') recs = parseRisRecords(item.text);
    else if (item.format === 'bibtex') recs = parseBibtexRecords(item.text);
    else if (item.format === 'csl-json') recs = parseCslJsonRecords(item.text);
    else if (item.format === 'nbib') recs = parseNbibRecords(item.text);
  } catch {
    recs = [];
  }
  const rec = recs[0];
  if (!rec || !rec.title.trim()) return null;
  if (!rec.url && /^https?:\/\//.test(item.sourceUrl)) rec.url = item.sourceUrl;
  return rec;
}

/**
 * An existing record that is the same work: same DOI, else same title, year and first author.
 * Records in `notDuplicates` (the user marked them "not duplicates" of a look-alike) never match
 * by title alone: the user has said that title is shared by different works.
 */
export function findExistingDoc<D extends { id: string; doi?: string | null; title: string; year: number | null; authors_display: string }>(
  docs: D[],
  rec: ParsedBibRecord,
  notDuplicates: ReadonlySet<string> = new Set()
): D | null {
  const doi = rec.doi.toLowerCase();
  if (doi) return docs.find((d) => (d.doi ?? '').toLowerCase() === doi) ?? null;
  const t = normTitle(rec.title);
  return docs.find((d) => !notDuplicates.has(d.id) && normTitle(d.title) === t && sameWorkWithoutDoi(d, rec)) ?? null;
}

/** Collection changes for a target change: the collection to leave (if any) and the one to join. */
export function collectionMove(previous: ConnectorTarget | null, next: ConnectorTarget): { leave: string | null; join: string | null } {
  const before = previous?.collectionId ?? null;
  const after = next.collectionId ?? null;
  if (before === after) return { leave: null, join: previous ? null : after };
  return { leave: previous ? before : null, join: after };
}

/** Tags to add and remove when a session's target changes from `previous` to `next`. */
export function tagDiff(previous: ConnectorTarget | null, next: ConnectorTarget): { add: string[]; remove: string[] } {
  const prev = previous?.tags ?? [];
  const lower = (xs: string[]) => new Set(xs.map((x) => x.toLowerCase()));
  const nextSet = lower(next.tags);
  const prevSet = lower(prev);
  return {
    add: next.tags.filter((t) => !prevSet.has(t.toLowerCase())),
    remove: prev.filter((t) => !nextSet.has(t.toLowerCase())),
  };
}

/** The record's comments with the save note added (replacing the session's earlier note). */
export function commentsWithNote(comments: string, note: string | undefined, previousNote?: string): string {
  let out = comments ?? '';
  if (previousNote && previousNote !== note && out.includes(previousNote)) {
    out = out.replace(previousNote, '').replace(/\n{3,}/g, '\n\n').trim();
  }
  if (!note || out.includes(note)) return out;
  return out.trim() ? `${out.trim()}\n\n${note}` : note;
}

/** "Added 3 references from the browser (1 already in your library, 1 could not be read)." */
export function describeReceived(saved: number, duplicates: number, failed: number): string {
  const n = (k: number) => `${k} reference${k === 1 ? '' : 's'}`;
  const extra: string[] = [];
  if (duplicates) extra.push(`${duplicates} already in your library`);
  if (failed) extra.push(`${failed} could not be read`);
  const head = saved ? `The browser extension added ${n(saved)}` : 'The browser extension added nothing new';
  return `${head}${extra.length ? ` (${extra.join(', ')})` : ''}.`;
}
