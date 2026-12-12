import type { DocRecord } from './bridge';
import type { TopicView } from './research_topics_core';
import type { Evidence } from './research_project';

export const DIMENSIONS = {
  year: 'Publication year', stage: 'Reading stage', evidence: 'Project evidence', format: 'File type', rating: 'Rating',
};
export type Dimension = keyof typeof DIMENSIONS;
export type AtlasScope = 'library' | 'project';
export interface AtlasFilter {
  scope: AtlasScope;
  left: Dimension;
  right: Dimension;
  row?: string;
  column?: string;
  view?: 'topics' | 'flow';
  topics?: TopicView;
}

const STAGES = ['To read', 'In progress', 'Skimmed', 'Read or cited', 'Other'];
const FILES = ['PDF', 'EPUB', 'Reference'];
const EVIDENCE = ['No entries', 'Unchecked', 'Some checked', 'All checked'];
const RATINGS = ['Unrated', '1 star', '2 stars', '3 stars', '4 stars', '5 stars'];

export function readingGroup(stage: string): string {
  switch (stage.toLowerCase().trim()) {
    case 'top priority': case 'unread': case 'read again': return STAGES[0];
    case 'started reading': case 'interrupted': case 'reading': case 'in progress': return STAGES[1];
    case 'skimmed': case 'skim read': case 'browsed': return STAGES[2];
    case 'read': case 'reviewed': case 'finished reading': case 'cited': return STAGES[3];
    default: return STAGES[4];
  }
}

function paperYear(year: number | null): number | undefined {
  return year && Number.isInteger(year) && year > 0 && year <= 9999 ? year : undefined;
}

/** Labels denote categories, not evenly spaced points in time. Group a wide range
 * by calendar intervals (1, 2, 5, 10, …), and never mix missing years with dates. */
export function yearGroups(docs: DocRecord[]): Map<number | undefined, string> {
  const years = new Set(docs.map((d) => paperYear(d.year)));
  const hasMissing = years.delete(undefined);
  const ordered = Array.from(years as Set<number>).sort((a, b) => a - b);
  const map = new Map<number | undefined, string>();
  const max = hasMissing ? 5 : 6;
  let span = 1;
  if (ordered.length > max) {
    for (const step of [2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000]) {
      span = step;
      if (new Set(ordered.map((y) => Math.floor(y / step))).size <= max) break;
    }
  }
  for (const year of ordered) {
    const start = Math.floor(year / span) * span;
    map.set(year, span === 1 ? String(year) : `${Math.max(1, start)}–${start + span - 1}`);
  }
  if (hasMissing) map.set(undefined, 'No year');
  return map;
}

export interface AtlasCell { row: string; column: string; docs: DocRecord[] }
export interface Band { label: string; count: number; color: number }
export interface Atlas {
  docs: DocRecord[];
  rows: Band[];
  columns: Band[];
  cells: AtlasCell[];
}

function evidenceByPaper(entries: Evidence[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const e of entries) {
    const state = e.checked ? EVIDENCE[3] : EVIDENCE[1];
    const previous = map.get(e.docId);
    map.set(e.docId, previous && previous !== state ? EVIDENCE[2] : state);
  }
  return map;
}

export function buildAtlas(docs: DocRecord[], entries: Evidence[], left: Dimension, right: Dimension): Atlas {
  const years = yearGroups(docs);
  const evidence = evidenceByPaper(entries);
  const labels = { year: [...new Set(years.values())], evidence: EVIDENCE, stage: STAGES, format: FILES, rating: RATINGS };
  const category = (d: DocRecord, dimension: Dimension): string => {
    switch (dimension) {
      case 'year': return years.get(paperYear(d.year))!;
      case 'evidence': return evidence.get(d.id) ?? EVIDENCE[0];
      case 'stage': return readingGroup(d.reading_stage);
      case 'format': return FILES[d.doc_kind === 'pdf' ? 0 : d.doc_kind === 'vanilla' ? 2 : 1];
      case 'rating': return RATINGS[d.rating] ?? RATINGS[0];
    }
  };
  const bands = (dimension: Dimension) => new Map(labels[dimension].map((label, color) => [label, { label, count: 0, color }]));
  const rows = bands(left);
  const columns = bands(right);
  const cells = new Map<string, AtlasCell>();
  for (const doc of docs) {
    const row = category(doc, left);
    const column = category(doc, right);
    rows.get(row)!.count++;
    columns.get(column)!.count++;
    const key = `${row}|${column}`;
    let cell = cells.get(key);
    if (!cell) {
      cell = { row, column, docs: [] };
      cells.set(key, cell);
    }
    cell.docs.push(doc);
  }
  return {
    docs, rows: [...rows.values()].filter((b) => b.count), columns: [...columns.values()].filter((b) => b.count),
    cells: [...cells.values()].sort((a, b) =>
      rows.get(a.row)!.color - rows.get(b.row)!.color || columns.get(a.column)!.color - columns.get(b.column)!.color),
  };
}

export function matchingPapers(atlas: Atlas, row?: string, column?: string): DocRecord[] {
  if (!row && !column) return atlas.docs;
  return atlas.cells.filter((c) => (!row || c.row === row) && (!column || c.column === column)).flatMap((c) => c.docs);
}

/** A Sankey diagram of the cross-tabulation. Each paper contributes the same
 * thickness on both axes. An extra fixed space per label keeps controls usable. */
export function atlasFlow(atlas: Atlas) {
  const maxBands = Math.max(atlas.rows.length, atlas.columns.length, 1);
  const height = Math.max(224, maxBands * 38 + 126);
  const mass = Math.min(160, height - 38 * maxBands);
  const unit = mass / Math.max(1, atlas.docs.length);
  const axis = (bands: Band[]) => {
    const space = (height - mass) / Math.max(1, bands.length);
    let top = 0;
    return bands.map((band) => {
      const size = band.count * unit;
      const start = top + space / 2;
      top += size + space;
      return { ...band, start, offset: start, size, slot: size + space };
    });
  };
  const rows = axis(atlas.rows);
  const columns = axis(atlas.columns);
  const paths = atlas.cells.map((cell) => {
    const a = rows.find((b) => b.label === cell.row)!;
    const b = columns.find((b) => b.label === cell.column)!;
    const x = a.offset;
    const y = b.offset;
    const h = cell.docs.length * unit;
    a.offset += h;
    b.offset += h;
    return {
      color: b.color, count: cell.docs.length, row: cell.row, column: cell.column,
      path: `M4 ${x} C194 ${x} 206 ${y} 396 ${y} L396 ${y + h} C206 ${y + h} 194 ${x + h} 4 ${x + h} Z`,
    };
  });
  return { rows, columns, paths, height };
}

export function atlasTable(atlas: Atlas, left: Dimension, right: Dimension): string[][] {
  const rows = atlas.rows.map((r) => [
    r.label, ...atlas.columns.map((c) => String(atlas.cells.find((cell) =>
      cell.row === r.label && cell.column === c.label)?.docs.length ?? 0)), String(r.count),
  ]);
  return [
    [`${DIMENSIONS[left]} / ${DIMENSIONS[right]}`, ...atlas.columns.map((b) => b.label), 'Total'],
    ...rows, ['Total', ...atlas.columns.map((b) => String(b.count)), String(atlas.docs.length)],
  ];
}

/** Co-occurrence here counts papers with a tag once, regardless of duplicated tag spellings. */
export function tagCounts(docs: DocRecord[]): { tag: string; count: number }[] {
  const counts = new Map<string, { tag: string; count: number }>();
  for (const doc of docs) {
    const seen = new Set<string>();
    for (const tag of doc.tags) {
      const key = tag.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const entry = counts.get(key) ?? { tag: tag.trim(), count: 0 };
      entry.count++;
      counts.set(key, entry);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}
