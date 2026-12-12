// v1.1.0 Unified Reactive Research Graph — pure core (unit-tested).
//
// Rather than instrumenting every one of the dozens of places where Library, Reader, EPUB, Sniffer
// or batch tools mutate papers, the shell snapshots the research graph (citekeys, tags, reading
// stages, highlights, box notes) and diffs it after each persisted change. The diff yields typed
// events that fan out to the Obsidian literature notes, Notion @Paper relations, Dataview, Anki,
// Synthesis Matrix, Citation Galaxy and Writer Pro bibliographies, each carrying provenance back
// to the exact PDF page and bounding box.

import { asRecord } from './local_store';
import { activePdfId, validPdfId } from './pdf_file_details';
import { renameLiteratureKey } from './literature_source';
import type { VaultNote } from './knowledge_types';
import type { WordDocumentModelDto } from './bridge';
import { matrixLibraryKey, officeLibraryKey } from './studio_vault_core';
import { WRITER_KEY, writingInlineParts, writingLines } from './writing_citations';
import { rebaseTrackedChanges, type TextEdit } from './writing_changes';
import { moveCaptures, overlaps, quotedText, setWordText, verifiedCaptures, type TextRange } from './writing_ranges';
import { applyMatrixCitationEdits } from './matrix_authorship';
import type { MatrixCellData } from './matrix_store';

export interface ProvenanceRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Provenance {
  docId: string;
  libraryId?: string;
  pdfId?: string;
  documentOnly?: boolean;
  citekey: string;
  page: number;
  rect?: ProvenanceRect;
  annotationId?: string;
}

export type ResearchEvent =
  | { type: 'highlight.added'; prov: Provenance; text: string; label: string; color: string; comment: string }
  | { type: 'highlight.removed'; prov: Provenance; text: string; label: string }
  | { type: 'highlight.edited'; prov: Provenance; text: string; label: string; comment: string }
  | { type: 'box.added'; prov: Provenance; comment: string }
  | { type: 'box.removed'; prov: Provenance; comment: string }
  | { type: 'doc.tags'; docId: string; citekey: string; added: string[]; removed: string[] }
  | { type: 'doc.stage'; docId: string; citekey: string; from: string; to: string }
  | { type: 'doc.citekey'; docId: string; from: string; to: string };

export interface HighlightSnap {
  id: string;
  page: number;
  text: string;
  label: string;
  color: string;
  comment: string;
  rect?: ProvenanceRect;
}

export interface BoxSnap {
  id: string;
  page: number;
  comment: string;
  rect: ProvenanceRect;
}

export interface DocSnap {
  citekey: string;
  pdfId?: string;
  tags: string[];
  stage: string;
  highlights: Record<string, HighlightSnap>;
  boxes: Record<string, BoxSnap>;
}

export type ResearchSnapshot = Record<string, DocSnap>;

export interface SnapshotDocInput {
  id: string;
  browserStoredPdf?: boolean;
  browserPdfId?: string;
  doc_kind?: import('./bridge').DocRecord['doc_kind'];
  content_blake3?: string | null;
  citekey: string;
  tags: string[];
  reading_stage: string;
}

export interface SnapshotExtraInput {
  highlights?: {
    id: string;
    page: number;
    text: string;
    semanticLabel: string;
    color: string;
    comment: string;
    rects?: { left?: number; top?: number; width?: number; height?: number; x?: number; y?: number; w?: number; h?: number }[];
  }[];
  boxAnnotations?: { id: string; page: number; left: number; top: number; width: number; height: number; text: string }[];
}

function rectOf(r?: { left?: number; top?: number; width?: number; height?: number; x?: number; y?: number; w?: number; h?: number }): ProvenanceRect | undefined {
  if (!r) return undefined;
  const x = r.left ?? r.x;
  const y = r.top ?? r.y;
  const w = r.width ?? r.w;
  const h = r.height ?? r.h;
  if ([x, y, w, h].some((v) => typeof v !== 'number' || !Number.isFinite(v))) return undefined;
  const round = (v: number) => Math.round(v * 10000) / 10000;
  return { x: round(x!), y: round(y!), w: round(w!), h: round(h!) };
}

export function buildResearchSnapshot(
  docs: SnapshotDocInput[],
  extraOf: (docId: string) => SnapshotExtraInput | undefined
): ResearchSnapshot {
  const out: ResearchSnapshot = {};
  for (const d of docs) {
    const ex = extraOf(d.id);
    const highlights: Record<string, HighlightSnap> = {};
    for (const h of ex?.highlights ?? []) {
      highlights[h.id] = {
        id: h.id,
        page: h.page,
        text: h.text ?? '',
        label: h.semanticLabel ?? '',
        color: h.color ?? '',
        comment: h.comment ?? '',
        rect: rectOf(h.rects?.[0]),
      };
    }
    const boxes: Record<string, BoxSnap> = {};
    for (const b of ex?.boxAnnotations ?? []) {
      boxes[b.id] = { id: b.id, page: b.page, comment: b.text ?? '', rect: rectOf(b)! };
    }
    out[d.id] = {
      citekey: d.citekey ?? '',
      pdfId: activePdfId(d),
      tags: [...(d.tags ?? [])].sort(),
      stage: d.reading_stage ?? '',
      highlights,
      boxes,
    };
  }
  return out;
}

/** Computes the typed events between two snapshots. Documents new to `next` emit nothing (imports). */
export function diffResearchSnapshots(prev: ResearchSnapshot, next: ResearchSnapshot): ResearchEvent[] {
  const events: ResearchEvent[] = [];
  for (const [docId, n] of Object.entries(next)) {
    const p = prev[docId];
    if (!p) continue;
    if (p.citekey && n.citekey && p.citekey !== n.citekey) {
      events.push({ type: 'doc.citekey', docId, from: p.citekey, to: n.citekey });
    }
    const added = n.tags.filter((t) => !p.tags.includes(t));
    const removed = p.tags.filter((t) => !n.tags.includes(t));
    if (added.length || removed.length) events.push({ type: 'doc.tags', docId, citekey: n.citekey, added, removed });
    if (p.stage !== n.stage) events.push({ type: 'doc.stage', docId, citekey: n.citekey, from: p.stage, to: n.stage });

    // A newly selected file has its own existing annotations, like an import.
    // Hiding marks on the previous file must never retract their Matrix lines.
    if (p.pdfId !== n.pdfId) continue;
    const file = n.pdfId ? { pdfId: n.pdfId } : {};
    for (const [hid, h] of Object.entries(n.highlights)) {
      const old = p.highlights[hid];
      const prov: Provenance = { ...file, docId, citekey: n.citekey, page: h.page, rect: h.rect, annotationId: hid };
      if (!old) {
        events.push({ type: 'highlight.added', prov, text: h.text, label: h.label, color: h.color, comment: h.comment });
      } else if (old.page !== h.page || old.text !== h.text || old.label !== h.label || old.comment !== h.comment) {
        events.push({ type: 'highlight.edited', prov, text: h.text, label: h.label, comment: h.comment });
      }
    }
    for (const [hid, h] of Object.entries(p.highlights)) {
      if (!n.highlights[hid]) {
        events.push({
          type: 'highlight.removed',
          prov: { ...file, docId, citekey: n.citekey, page: h.page, rect: h.rect, annotationId: hid },
          text: h.text,
          label: h.label,
        });
      }
    }
    for (const [bid, b] of Object.entries(n.boxes)) {
      if (!p.boxes[bid]) {
        events.push({ type: 'box.added', prov: { ...file, docId, citekey: n.citekey, page: b.page, rect: b.rect, annotationId: bid }, comment: b.comment });
      }
    }
    for (const [bid, b] of Object.entries(p.boxes)) {
      if (!n.boxes[bid]) {
        events.push({ type: 'box.removed', prov: { ...file, docId, citekey: n.citekey, page: b.page, rect: b.rect, annotationId: bid }, comment: b.comment });
      }
    }
  }
  return events;
}

// ---------------------------------------------------------------------------
// Provenance deep links: folio://doc/<docId>?page=N&rect=x,y,w,h&ann=<id>
// ---------------------------------------------------------------------------

export function provenanceUrl(p: Provenance): string {
  const q = new URLSearchParams();
  q.set('page', String(Math.max(1, Math.round(p.page || 1))));
  if (p.libraryId) q.set('library', p.libraryId);
  if (p.pdfId) q.set('pdf', p.pdfId);
  if (p.rect) q.set('rect', [p.rect.x, p.rect.y, p.rect.w, p.rect.h].join(','));
  if (p.annotationId) q.set('ann', p.annotationId);
  const id = encodeURIComponent(p.docId).replaceAll('(', '%28').replaceAll(')', '%29');
  return `folio://doc/${id}?${q.toString()}`;
}

export function parseProvenanceUrl(url: string, noteLibraryId?: string): Provenance | null {
  const m = /^folio:\/\/doc\/([^?#\s]+)(?:\?([^#\s]*))?(?:#\S*)?$/.exec(url.trim());
  if (!m) return null;
  const q = new URLSearchParams(m[2] ?? '');
  let docId: string;
  try { docId = decodeURIComponent(m[1]); } catch { return null; }
  const origins = q.getAll('library');
  if (origins.length > 1 || origins.some((id) => !id.trim())) return null;
  const libraryId = origins[0] ?? noteLibraryId;
  const files = q.getAll('pdf');
  if (files.length > 1 || files.some((value) => !validPdfId(value))) return null;
  const page = Number(q.get('page') || '1');
  const rectParts = (q.get('rect') || '').split(',').map(Number);
  return {
    docId, ...(libraryId ? { libraryId } : {}),
    ...(files.length ? { pdfId: files[0] } : {}),
    ...(!q.has('page') && !q.has('ann') && !q.has('rect') && !files.length && { documentOnly: true }),
    citekey: '',
    page: Number.isFinite(page) && page >= 1 ? Math.round(page) : 1,
    rect: rectParts.length === 4 && rectParts.every(Number.isFinite) ? { x: rectParts[0], y: rectParts[1], w: rectParts[2], h: rectParts[3] } : undefined,
    annotationId: q.get('ann') || undefined,
  };
}

// ---------------------------------------------------------------------------
// Citation edits require both library ownership and a known editable field.
// ---------------------------------------------------------------------------

/** Parse the author's Markdown before editing. A serialized store is never input
 * to this function. Preserve literal passages, destinations, examples and code. */
export function rewriteCitekeyInText(text: string, from: string, to: string, edits?: TextEdit[], captures?: TextRange[]): { text: string; count: number } {
  if (!WRITER_KEY.test(from) || !WRITER_KEY.test(to) || from === to) return { text, count: 0 };
  const key = from.toLowerCase();
  const protectedText = [...verifiedCaptures(text, captures), ...quotedText(text)];
  let out = '';
  let cursor = 0;
  let count = 0;
  function change(start: number, end: number) {
    if (overlaps(protectedText, start, end)) return;
    if (text.slice(start, end) === to) return;
    edits?.push({ start, end, replacement: to });
    out += text.slice(cursor, start) + to;
    cursor = end;
    count++;
  }
  const spans = verifiedCaptures(text, captures);
  for (const { raw, syntax, start, code } of writingLines(text, spans)) {
    if (code || /^\s*>/.test(syntax) || !(raw.includes('@') || raw.includes('\\'))) continue;
    for (const part of writingInlineParts(raw, start, spans)) {
      if (part.kind === 'citation') {
        for (const token of part.citations ?? []) {
          if (token.supported && token.key.toLowerCase() === key) change(token.start + 1, token.end);
        }
      } else if (part.kind === 'text' && part.text.includes('\\')) {
        // Allow explicit LaTeX citation commands in manuscripts, never an
        // arbitrary JSON string, command argument, e-mail or linked filename.
        for (const m of part.text.matchAll(/\\(?:cite[a-zA-Z]*|parencite|textcite|autocite)(?:\[[^\]]*\])*\{([^{}]+)\}/g)) {
          // Optional arguments may contain their own braces.
          const offset = part.start + m.index! + m[0].length - m[1].length - 1;
          for (const item of m[1].matchAll(/[^,]+/g)) {
            if (item[0].trim().toLowerCase() !== key) continue;
            const at = offset + item.index! + item[0].search(/\S/);
            change(at, at + from.length);
          }
        }
      }
    }
  }
  return { text: out + text.slice(cursor), count };
}

/** Edit only authored prose, never a Word quotation block or data table. */
export function renameWordCitations(document: WordDocumentModelDto, from: string, to: string): number {
  let count = 0;
  for (const block of document.blocks) {
    if (block.kind === 'table' || block.kind === 'quote') continue;
    const edits: TextEdit[] = [];
    const result = rewriteCitekeyInText(block.text, from, to, edits, block.captured);
    if (result.count) setWordText(block, result.text, edits, { from, to });
    count += result.count;
  }
  return count;
}

const NOTES = 'folio_knowledge_suites_v1';

export function citationStores(libraryId: string) {
  const matrix = matrixLibraryKey(libraryId);
  return { office: officeLibraryKey(libraryId), notes: NOTES, matrix };
}

/** Only private, library-owned writing and verified source metadata follow a
 * rename. Never substitute into serialized snapshots or unowned vault notes. */
export function renameSuiteCitations(
  record: Record<string, unknown>,
  storageKey: string,
  libraryId: string,
  change: { from: string; to: string; docId?: string },
): number {
  const { from, to, docId } = change;
  if (!WRITER_KEY.test(from) || !WRITER_KEY.test(to) || from === to) return 0;
  const stores = citationStores(libraryId);
  let count = 0;
  function edit(text: string) {
    const result = rewriteCitekeyInText(text, from, to);
    count += result.count;
    return result.text;
  }
  function field(obj: Record<string, unknown> | null, name: string, spansField?: string) {
    if (!obj || typeof obj[name] !== 'string') return;
    const original = obj[name];
    const spans = spansField ? obj[spansField] as TextRange[] | undefined : undefined;
    const edits: TextEdit[] = [];
    const result = rewriteCitekeyInText(original, from, to, edits, spans);
    if (spansField && spans) obj[spansField] = moveCaptures(original, result.text, spans, edits);
    obj[name] = result.text;
    count += result.count;
  }
  if (storageKey === stores.office && record.libraryId === libraryId) {
    const writer = asRecord(record.writer);
    if (writer && typeof writer.bodyMarkdown === 'string') {
      const edits: TextEdit[] = [];
      const spans = writer.captured as TextRange[] | undefined;
      const result = rewriteCitekeyInText(writer.bodyMarkdown, from, to, edits, spans);
      if (spans) writer.captured = moveCaptures(writer.bodyMarkdown, result.text, spans, edits);
      if (edits.length && Array.isArray(writer.trackedChanges)) {
        rebaseTrackedChanges(writer.trackedChanges, writer.bodyMarkdown, result.text, edits, true);
      }
      writer.bodyMarkdown = result.text;
      count += result.count;
    }
    field(writer, 'abstractText', 'abstractCaptured');
    field(writer, 'baselineSnapshot', 'baselineCaptured');
    const slides = asRecord(record.slides)?.slides;
    if (Array.isArray(slides)) for (const item of slides) {
      const slide = asRecord(item);
      if (!slide) continue;
      field(slide, 'speakerNotes');
      for (const name of ['bullets', 'rightColBullets']) {
        const items = slide[name];
        if (Array.isArray(items)) slide[name] = items.map((v) => typeof v === 'string' ? edit(v) : v);
      }
    }
  } else if (storageKey === stores.notes) {
    const notes = asRecord(record.obsidian)?.notes;
    if (Array.isArray(notes)) for (const item of notes) {
      const note = asRecord(item);
      if (!note || note.citationLibraryId !== libraryId) continue;
      if (note.citationSource === 'draft') field(note, 'body', 'captured');
      if (note.citationSource !== 'literature') continue;
      const meta = asRecord(note.frontmatter);
      if (!meta || !docId || meta.docId !== docId || typeof meta.citekey !== 'string'
        || meta.citekey.toLowerCase() !== from.toLowerCase()) continue;
      if (typeof note.body !== 'string') continue;
      renameLiteratureKey(item as VaultNote, to);
      count++;
    }
  } else if (storageKey === stores.matrix && (record.libraryId === undefined || record.libraryId === libraryId)) {
    for (const row of Object.values(asRecord(record.cells) ?? {})) {
      for (const value of Object.values(asRecord(row) ?? {})) {
        const cell = asRecord(value);
        if (cell?.citationLibraryId !== libraryId || cell.autoExtracted !== false || cell.sourceQuote || typeof cell.value !== 'string') continue;
        const edits: TextEdit[] = [];
        rewriteCitekeyInText(cell.value, from, to, edits);
        count += applyMatrixCitationEdits(value as MatrixCellData, libraryId, edits);
      }
    }
  }
  return count;
}

/** Pure preview for imports, migrations and tests. No unrelated JSON is parsed. */
export function rewriteCitekeyAcrossPayloads(
  payloads: Record<string, string>, from: string, to: string, libraryId = 'default', docId?: string
): { changed: Record<string, string>; total: number } {
  const changed: Record<string, string> = {};
  let total = 0;
  for (const key of Object.values(citationStores(libraryId))) {
    if (!payloads[key]) continue;
    let data: Record<string, unknown> | null;
    try { data = asRecord(JSON.parse(payloads[key])); } catch { continue; }
    if (!data) continue;
    const count = renameSuiteCitations(data, key, libraryId, { from, to, docId });
    if (count) {
      changed[key] = JSON.stringify(data);
      total += count;
    }
  }
  return { changed, total };
}

// ---------------------------------------------------------------------------
// Semantic highlight colour → Synthesis Matrix column
// ---------------------------------------------------------------------------

export function matrixColumnForLabel(label: string): string | null {
  const l = label.toLowerCase();
  if (l.includes('method')) return 'methodology';
  if (l.includes('dataset') || l.includes('sample') || l.includes('code')) return 'dataset';
  if (l.includes('result') || l.includes('evidence') || l.includes('finding') || l.includes('key claim')) return 'metric';
  if (l.includes('critique') || l.includes('caveat') || l.includes('limit')) return 'limitations';
  if (l.includes('question') || l.includes('objective')) return 'objective';
  return null;
}

export function removeBulletFromCell(value: string, text: string, authored: { start: number; end: number }[] = []): string {
  const needle = text.trim();
  if (!needle) return value;
  const lines = value.split('\n');
  let pos = 0;
  const rest = lines.filter((line) => {
    const start = pos;
    pos += line.length + 1;
    return line.replace(/^•\s*/, '').trim() !== needle ||
      authored.some((span) => span.start < pos - 1 && span.end > start);
  });
  return rest.length === lines.length ? value : rest.join('\n').replace(/^•\s*/, '');
}
