// Pure core for applying a Zotero import on the app side (unit-tested, no DOM): the desktop
// importer (crates/folio-import-zotero) writes documents, tags, collections, relations and the
// trash itself and returns the rest, which lives in the app's own stores:
// - PDF annotations → each document's reader data (`folio_qiqqa_doc_extra_v5`), replaced by id
//   so a re-import updates instead of duplicating (ink is remembered by key);
// - child notes (already Markdown) → notes vault entries with the paper's docId;
// - coloured tags → the nine tag colours (existing colours win);
// - translatable saved searches → smart collections (replaced by id);
// and the import report's text.

import type { DocExtraUserMeta, PdfBoxAnnotationItem, PdfHighlightItem, PdfInkStrokeItem } from './qiqqa_doc_extra';
import { TAG_COLOR_PALETTE, type ColoredTag } from './library_model_prefs';
import type { SmartLibraryCollection } from './library_pro';
import { boxImportHash, conflictReason, highlightImportHash, mergeImported, noteImportHash, type ConflictReason } from './import_merge_core';

export interface ZoteroSkipped {
  kind: string;
  key: string;
  title: string;
  reason: string;
}

export interface ZoteroImportReport {
  documents_imported: number;
  documents_updated: number;
  documents_unchanged?: number;
  /** Items whose Zotero values changed while Folio's copy was edited too (Folio's copy kept). */
  conflicts?: ZoteroConflict[];
  attachments_linked: number;
  extra_attachments: number;
  unresolved_linked_files: number;
  tags_applied: number;
  automatic_tags: number;
  coloured_tags: number;
  citation_keys: number;
  collections_created: number;
  collections_updated: number;
  collection_memberships: number;
  saved_searches_imported: number;
  saved_searches_skipped: { name: string; reason: string }[];
  notes_imported: number;
  annotations_imported: number;
  annotations_skipped: number;
  relations_linked: number;
  items_trashed: number;
  skipped: ZoteroSkipped[];
  skipped_items: number;
}

export interface ZoteroImportedNote {
  id: string;
  doc_id: string | null;
  zotero_key: string;
  title: string;
  markdown: string;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface ZoteroDocAnnotations {
  doc_id: string;
  highlights: PdfHighlightItem[];
  boxes: PdfBoxAnnotationItem[];
  ink: { key: string; page: number; strokes: PdfInkStrokeItem[] }[];
}

export interface ZoteroExtraAttachment {
  doc_id: string;
  item_key: string;
  attachment_key: string;
  title: string;
  link_mode: string;
  content_type: string;
  stored_path: string;
  resolved_path: string | null;
  file_exists: boolean;
  url: string;
}

export interface ZoteroImportOutcome {
  report: ZoteroImportReport;
  notes: ZoteroImportedNote[];
  annotations: ZoteroDocAnnotations[];
  tag_colors: { name: string; color: string; position: number }[];
  smart_collections: SmartLibraryCollection[];
  extra_attachments: ZoteroExtraAttachment[];
  linked_base_dir: string | null;
  attachments_sidecar_path: string | null;
  attachments_sidecar_error?: string | null;
}

/** One field of an item conflict: its hash keys (what a choice names), label and reason. */
export interface ZoteroConflictField {
  fields: string[];
  label: string;
  reason: ConflictReason;
}

/**
 * Something kept as it is in Folio because it was edited there and changed in Zotero too (or
 * was imported before Folio kept import fingerprints, so who changed it cannot be told).
 */
export interface ZoteroConflict {
  /** "item", "note" or "annotation". */
  kind: string;
  key: string;
  title: string;
  fields: string[];
  /** Items: Zotero's library ID and each field with its reason. */
  library_id?: number;
  details?: ZoteroConflictField[];
  /** Notes and annotations: why, and which record. */
  reason?: ConflictReason;
  doc_id?: string;
  record_id?: string;
}

/** The user's answer to one conflicting item field (sent back to the importer). */
export interface ZoteroFieldChoice {
  library_id: number;
  key: string;
  field: string;
  take_zotero: boolean;
}

/** Whether every reason behind a conflict is a missing fingerprint. */
export function conflictHasNoFingerprint(c: ZoteroConflict): boolean {
  if (c.details?.length) return c.details.every((d) => d.reason === 'no_fingerprint');
  return c.reason === 'no_fingerprint';
}

/** The importer's choices for the item conflicts among `conflicts`. */
export function itemChoices(conflicts: ZoteroConflict[], takeZotero: boolean): ZoteroFieldChoice[] {
  const out: ZoteroFieldChoice[] = [];
  for (const c of conflicts) {
    if (c.kind !== 'item') continue;
    for (const d of c.details ?? []) {
      for (const field of d.fields) out.push({ library_id: c.library_id ?? 1, key: c.key, field, take_zotero: takeZotero });
    }
  }
  return out;
}

/**
 * Settles one annotation conflict: "Use Zotero's version" replaces Folio's mark with the
 * imported one; "Keep Folio's" keeps it and remembers Zotero's current values, so only a later
 * change in Zotero is reported again. Returns false when the mark is not there any more.
 */
export function resolveAnnotationConflict(extra: DocExtraUserMeta, a: ZoteroDocAnnotations, recordId: string, takeZotero: boolean): boolean {
  const h = a.highlights.find((x) => x.id === recordId);
  const hi = h ? (extra.highlights ?? []).findIndex((x) => x.id === recordId) : -1;
  if (h && hi >= 0 && extra.highlights) {
    const hash = highlightImportHash(h);
    extra.highlights[hi] = takeZotero ? { ...extra.highlights[hi], ...h, zoteroHash: hash } : { ...extra.highlights[hi], zoteroHash: hash };
    return true;
  }
  const b = a.boxes.find((x) => x.id === recordId);
  const bi = b ? extra.boxAnnotations.findIndex((x) => x.id === recordId) : -1;
  if (b && bi >= 0) {
    const hash = boxImportHash(b);
    extra.boxAnnotations[bi] = takeZotero ? { ...extra.boxAnnotations[bi], ...b, zoteroHash: hash } : { ...extra.boxAnnotations[bi], zoteroHash: hash };
    return true;
  }
  return false;
}

/**
 * Puts one document's imported annotations into its reader data. A mark already imported is
 * replaced only while it still has the values it was imported with; one edited in Folio is kept
 * and returned as a conflict (when Zotero changed it too).
 */
export function mergeImportedAnnotations(
  extra: DocExtraUserMeta,
  a: ZoteroDocAnnotations
): { added: number; updated: number; conflicts: ZoteroConflict[] } {
  let added = 0;
  let updated = 0;
  const conflicts: ZoteroConflict[] = [];
  extra.highlights ??= [];
  extra.boxAnnotations ??= [];
  extra.inkStrokes ??= {};
  extra.importedPdfAnnots ??= [];
  const keyOf = (id: string) => id.replace(/^zotero-/, '');
  for (const h of a.highlights) {
    const i = extra.highlights.findIndex((x) => x.id === h.id);
    const cur = i >= 0 ? extra.highlights[i] : undefined;
    const outcome = mergeImported(cur, cur?.zoteroHash, h, highlightImportHash);
    const fresh = { ...h, zoteroHash: highlightImportHash(h) };
    if (outcome === 'added') {
      extra.highlights.push(fresh);
      added++;
    } else if (outcome === 'updated') {
      extra.highlights[i] = { ...extra.highlights[i], ...fresh };
      updated++;
    } else if (outcome === 'unchanged') {
      extra.highlights[i].zoteroHash = fresh.zoteroHash;
    } else if (outcome === 'conflict') {
      conflicts.push({ kind: 'annotation', key: keyOf(h.id), title: (h.text || h.comment).slice(0, 60), fields: ['highlight'], reason: conflictReason(cur?.zoteroHash), doc_id: a.doc_id, record_id: h.id });
    }
  }
  for (const b of a.boxes) {
    const i = extra.boxAnnotations.findIndex((x) => x.id === b.id);
    const cur = i >= 0 ? extra.boxAnnotations[i] : undefined;
    const outcome = mergeImported(cur, cur?.zoteroHash, b, boxImportHash);
    const fresh = { ...b, zoteroHash: boxImportHash(b) };
    if (outcome === 'added') {
      extra.boxAnnotations.push(fresh);
      added++;
    } else if (outcome === 'updated') {
      extra.boxAnnotations[i] = { ...extra.boxAnnotations[i], ...fresh };
      updated++;
    } else if (outcome === 'unchanged') {
      extra.boxAnnotations[i].zoteroHash = fresh.zoteroHash;
    } else if (outcome === 'conflict') {
      conflicts.push({ kind: 'annotation', key: keyOf(b.id), title: b.text.slice(0, 60), fields: ['note'], reason: conflictReason(cur?.zoteroHash), doc_id: a.doc_id, record_id: b.id });
    }
  }
  for (const ink of a.ink) {
    // Ink strokes carry no id; the key says whether this Zotero annotation was drawn already.
    if (extra.importedPdfAnnots.includes(ink.key)) continue;
    const page = (extra.inkStrokes[ink.page] ??= []);
    page.push(...ink.strokes.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p })) })));
    extra.importedPdfAnnots.push(ink.key);
    added++;
  }
  return { added, updated, conflicts };
}

/** The notes vault folder imported Zotero notes go to. */
export const ZOTERO_NOTES_FOLDER = '10 Literature Notes / Zotero';

/** Vault note records for imported notes (the vault's own shape; ids are stable). */
export function vaultNotesFromImport(
  notes: ZoteroImportedNote[],
  docTitle: (docId: string) => string | undefined,
  citekeyOf: (docId: string) => string
): {
  id: string;
  title: string;
  folder: string;
  pinned: boolean;
  frontmatter: { tags: string[]; aliases: string[]; status: 'literature'; citekey: string; docId?: string };
  body: string;
  createdAt: string;
  updatedAt: string;
  importHash: string;
}[] {
  return notes.map((n) => {
    const paper = n.doc_id ? docTitle(n.doc_id) : undefined;
    const fm: { tags: string[]; aliases: string[]; status: 'literature'; citekey: string; docId?: string } = {
      tags: Array.from(new Set(['zotero', ...n.tags])),
      aliases: [],
      status: 'literature',
      citekey: n.doc_id ? citekeyOf(n.doc_id) : '',
    };
    if (n.doc_id) fm.docId = n.doc_id;
    const body = paper && !n.markdown.startsWith('# ') ? `${n.markdown}\n\n*Zotero note on ${paper}*` : n.markdown;
    const note = {
      id: n.id,
      title: n.title || 'Zotero note',
      folder: ZOTERO_NOTES_FOLDER,
      pinned: false,
      frontmatter: fm,
      body,
      createdAt: n.created_at || new Date().toISOString(),
      updatedAt: n.updated_at || n.created_at || new Date().toISOString(),
    };
    return { ...note, importHash: noteImportHash(note) };
  });
}

/** The nearest colour of Folio's tag palette (Folio draws tag dots from its own palette). */
export function nearestPaletteColor(hex: string): string {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [r, g, b] = rgb(hex);
  let best = TAG_COLOR_PALETTE[0].hex;
  let bestD = Infinity;
  for (const c of TAG_COLOR_PALETTE) {
    const [r2, g2, b2] = rgb(c.hex);
    const d = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
    if (d < bestD) {
      bestD = d;
      best = c.hex;
    }
  }
  return best;
}

/** Adds Zotero's coloured tags after the ones already set, up to nine; existing colours win. */
export function mergeTagColors(existing: ColoredTag[], imported: { name: string; color: string }[]): { list: ColoredTag[]; added: number } {
  const list = [...existing];
  let added = 0;
  for (const t of imported) {
    if (list.length >= 9) break;
    if (!/^#[0-9a-f]{6}$/i.test(t.color) || list.some((x) => x.name.toLowerCase() === t.name.toLowerCase())) continue;
    list.push({ name: t.name, color: nearestPaletteColor(t.color.toLowerCase()) });
    added++;
  }
  return { list, added };
}

/** Adds or replaces imported smart collections by id, keeping the user's own ones in place. */
export function mergeSmartCollections(existing: SmartLibraryCollection[], imported: SmartLibraryCollection[]): SmartLibraryCollection[] {
  const out = [...existing];
  for (const sc of imported) {
    const named: SmartLibraryCollection = { ...sc, name: sc.name.startsWith('Zotero: ') ? sc.name : `Zotero: ${sc.name}` };
    const i = out.findIndex((x) => x.id === sc.id);
    if (i >= 0) out[i] = named;
    else out.push(named);
  }
  return out;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The report's summary lines, in reading order (zero counts left out). */
export function importReportLines(r: ZoteroImportReport): string[] {
  const lines: string[] = [];
  lines.push(`${plural(r.documents_imported, 'new item')}, ${plural(r.documents_updated, 'item')} updated${r.documents_unchanged ? `, ${r.documents_unchanged} unchanged` : ''}`);
  if (r.attachments_linked) lines.push(`${plural(r.attachments_linked, 'PDF or EPUB file')} attached`);
  if (r.tags_applied || r.automatic_tags) lines.push(`${plural(r.tags_applied, 'manual tag')} and ${plural(r.automatic_tags, 'automatic tag')}`);
  if (r.coloured_tags) lines.push(`${plural(r.coloured_tags, 'coloured tag')}`);
  if (r.citation_keys) lines.push(`${plural(r.citation_keys, 'citation key')}`);
  if (r.collections_created || r.collections_updated) lines.push(`${plural(r.collections_created, 'collection')} created, ${r.collections_updated} updated; ${plural(r.collection_memberships, 'item placement')}`);
  if (r.saved_searches_imported) lines.push(`${plural(r.saved_searches_imported, 'saved search', 'saved searches')} added as smart collections`);
  if (r.notes_imported) lines.push(`${plural(r.notes_imported, 'note')} added to the notes vault`);
  if (r.annotations_imported) lines.push(`${plural(r.annotations_imported, 'PDF annotation')} added to the reader`);
  if (r.relations_linked) lines.push(`${plural(r.relations_linked, 'related-items link')}`);
  if (r.items_trashed) lines.push(`${plural(r.items_trashed, 'item')} moved to the trash (they were in Zotero's trash)`);
  return lines;
}

/** The warning lines: what was not imported (yet). */
export function importReportWarnings(r: ZoteroImportReport): string[] {
  const out: string[] = [];
  if (r.extra_attachments) out.push(`${plural(r.extra_attachments, 'extra attachment')} not imported yet (only each item's first PDF or EPUB is attached). Save their list from this report.`);
  if (r.unresolved_linked_files) out.push(`${plural(r.unresolved_linked_files, 'linked file')} are stored relative to Zotero's linked attachment base directory. Choose that folder and import again to find them.`);
  if (r.saved_searches_skipped.length) out.push(`${plural(r.saved_searches_skipped.length, 'saved search', 'saved searches')} could not be translated.`);
  if (r.annotations_skipped) out.push(`${plural(r.annotations_skipped, 'annotation')} not imported.`);
  return out;
}

/** Progress of a running import, as the desktop sends it. */
export interface ZoteroImportProgress {
  phase: string;
  done: number;
  total: number;
}

/** The status line for an import's progress. */
export function importProgressText(p: ZoteroImportProgress): string {
  const of = p.total > 1 ? ` (${Math.min(p.done, p.total)} of ${p.total})` : '';
  switch (p.phase) {
    case 'reading':
      return "Importing from Zotero: reading a copy of Zotero's database…";
    case 'files':
      return `Importing from Zotero: copying PDFs and EPUBs${of}…`;
    case 'items':
      return `Importing from Zotero: saving items${of}…`;
    case 'done':
      return 'Importing from Zotero: finishing…';
    default:
      return 'Importing from Zotero…';
  }
}

/** One line per conflict for the report: what was kept as it is in Folio, and why. */
export function importConflictLines(conflicts: ZoteroConflict[]): string[] {
  const kind = (k: string) => (k === 'item' ? 'Item' : k === 'note' ? 'Note' : k === 'annotation' ? 'Annotation' : k);
  return conflicts.map((c) => {
    const what = `${kind(c.kind)} "${c.title || c.key}"`;
    if (conflictHasNoFingerprint(c)) {
      return `${what}: differs from Zotero (${c.fields.join(', ')}). It was imported before Folio kept import fingerprints, so Folio cannot tell which side changed it; Folio's version was kept.`;
    }
    const edited = (c.details ?? []).filter((d) => d.reason === 'edited').map((d) => d.label);
    const older = (c.details ?? []).filter((d) => d.reason === 'no_fingerprint').map((d) => d.label);
    const fields = edited.length ? edited : c.fields;
    const tail = older.length ? ` Also different, imported before Folio kept import fingerprints: ${older.join(', ')}.` : '';
    return `${what}: kept your Folio edits (${fields.join(', ')}); Zotero's change was not applied.${tail}`;
  });
}

/** The attachments file the app offers to save (same content as the desktop's sidecar). */
export function attachmentsSidecarJson(o: Pick<ZoteroImportOutcome, 'extra_attachments' | 'linked_base_dir'>): string {
  return JSON.stringify({ source: 'zotero', linked_base_dir: o.linked_base_dir, attachments: o.extra_attachments }, null, 2);
}
