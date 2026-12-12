// Turns things dropped on a JSON Canvas board (Library papers, Clipboard Manager clips, vault
// notes, links and plain text) into canvas cards. Pure, so it is unit-tested.
import type { DocRecord } from './bridge';
import { CLIPS_MIME, DOC_IDS_MIME } from './drag_mime';
import type { JsonCanvasNode, VaultNote } from './knowledge_types';
import { notePaperIndex } from './note_sources';
import { pdfSourceAvailable, validPdfId } from './pdf_file_details';
import { newId } from './new_id';

export interface CanvasDropPayload {
  clipsJson?: string;
  docIdsJson?: string;
  noteId?: string;
  uriList?: string;
  text?: string;
}

interface DroppedClip {
  text?: string;
  note?: string;
  citekey?: string;
  sourceDocId?: string;
  sourceLibraryId?: string;
  sourcePdfId?: string;
  title?: string;
  page?: number;
  pageEnd?: number;
}

/** Vault-note drags from the sidebar carry this type with the note id. */
export const NOTE_ID_MIME = 'application/x-folio-note-id';

export function readCanvasDrop(dt: DataTransfer): CanvasDropPayload {
  const get = (t: string) => {
    try {
      return dt.getData(t) || undefined;
    } catch {
      return undefined;
    }
  };
  return {
    clipsJson: get(CLIPS_MIME),
    docIdsJson: get(DOC_IDS_MIME),
    noteId: get(NOTE_ID_MIME),
    uriList: get('text/uri-list'),
    text: get('text/plain'),
  };
}

function parseArray<T>(raw: string | undefined): T[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

/** An old text card with a bare docId cannot establish which library owned it. */
export function canvasClipPaper(
  source: Pick<JsonCanvasNode, 'sourceLibraryId' | 'sourceDocId' | 'sourceCitekey' | 'sourcePdfId' | 'sourcePage'>,
  docs: DocRecord[], libraryId?: string, index = notePaperIndex(docs, libraryId),
) {
  if (!libraryId || source.sourceLibraryId !== libraryId || !source.sourceDocId ||
      typeof source.sourceCitekey !== 'string' || !source.sourceCitekey) return;
  const doc = index.byId(source.sourceDocId);
  if (!doc || index.resolve(undefined, source.sourceCitekey) !== doc ||
      doc.citekey?.toLowerCase() !== source.sourceCitekey.toLowerCase()) return;
  if (source.sourcePdfId !== undefined && !validPdfId(source.sourcePdfId)) return;
  return pdfSourceAvailable(doc, { pdfId: source.sourcePdfId, page: source.sourcePage }) ? doc : undefined;
}

/** Cards for a drop at canvas coordinates (x, y), stacked so they do not cover each other. */
export function canvasNodesFromDrop(
  p: CanvasDropPayload,
  docs: DocRecord[],
  notes: VaultNote[],
  x: number,
  y: number,
  libraryId?: string,
): JsonCanvasNode[] {
  const out: JsonCanvasNode[] = [];
  const at = (i: number) => ({ x: Math.max(0, Math.round(x + i * 28)), y: Math.max(0, Math.round(y + i * 28)) });

  const clips = parseArray<DroppedClip>(p.clipsJson).filter((c) => c && typeof c.text === 'string' && c.text.trim());
  if (clips.length > 0) {
    const index = notePaperIndex(docs, libraryId);
    clips.forEach((c, i) => {
      const key = typeof c.citekey === 'string' ? c.citekey : '';
      const source = {
        sourceLibraryId: typeof c.sourceLibraryId === 'string' ? c.sourceLibraryId : undefined,
        sourceDocId: typeof c.sourceDocId === 'string' ? c.sourceDocId : undefined,
        sourceCitekey: key,
        sourcePdfId: typeof c.sourcePdfId === 'string' ? c.sourcePdfId : undefined,
        sourcePage: typeof c.page === 'number' ? c.page : undefined,
      };
      const doc = c.sourcePdfId !== undefined && !validPdfId(c.sourcePdfId)
        ? undefined : canvasClipPaper(source, docs, libraryId, index);
      const pages = c.page ? (c.pageEnd && c.pageEnd !== c.page ? `pp. ${c.page}–${c.pageEnd}` : `p. ${c.page}`) : '';
      const label = doc ? `[[@${key}${c.page ? `#p${c.page}` : ''}]]` : key;
      const cite = [label, pages].filter(Boolean).join(' ');
      const quote = c.text!.trim().split(/\r?\n/).map((l) => `> ${l}`).join('\n');
      const text = [quote, cite, typeof c.note === 'string' ? c.note.trim() : ''].filter(Boolean).join('\n\n');
      out.push({ id: newId('cnode'), type: 'text', ...at(i), width: 280, height: 160, text, ...source, docId: doc?.id, color: '2' });
    });
    return out;
  }

  const docIds = parseArray<string>(p.docIdsJson).filter((id) => typeof id === 'string');
  if (docIds.length > 0) {
    let i = 0;
    for (const id of docIds) {
      const doc = docs.find((d) => d.id === id);
      if (!doc) continue;
      out.push({ id: newId('cnode'), type: 'link', ...at(i++), width: 260, height: 135, docId: doc.id, url: `folio://doc/${doc.id}`, color: '6' });
    }
    return out;
  }

  if (p.noteId) {
    const note = notes.find((n) => n.id === p.noteId);
    if (note) return [{ id: newId('cnode'), type: 'file', ...at(0), width: 250, height: 150, noteId: note.id, file: note.title, color: '5' }];
  }

  const urls = (p.uriList ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && /^https?:\/\//i.test(l));
  if (urls.length > 0) {
    return urls.map((url, i) => ({ id: newId('cnode'), type: 'link' as const, ...at(i), width: 260, height: 110, url, color: '4' }));
  }

  const text = p.text?.trim();
  if (text) {
    if (/^https?:\/\/\S+$/i.test(text)) return [{ id: newId('cnode'), type: 'link', ...at(0), width: 260, height: 110, url: text, color: '4' }];
    return [{ id: newId('cnode'), type: 'text', ...at(0), width: 260, height: 140, text, color: '2' }];
  }
  return out;
}
