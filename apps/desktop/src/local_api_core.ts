// Answers for the local read API (`/api/...` on the connector; see crates/folio-app/src/local_api.rs,
// which checks the token, the switches and the parameters before a request reaches the window).
// Pure apart from the data source it is given, so every answer is unit-tested.

import type { DocRecord, NoteRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import type { LibraryCollection } from './library_collections';
import { docToCslItem } from './csl_items_core';
import { evaluateQiqqaAdvancedQuery } from './synthetic_pdf';
import { defaultFieldFor, snippetText, type FullTextHit, type QuickSearchMode } from './quick_search_core';

/** A request as the Rust side sends it (serde, camelCase). */
export type ApiRequest =
  | { kind: 'collections' }
  | { kind: 'searchItems'; q: string; mode: 'titleCreatorYear' | 'all' | 'everything'; limit: number; collection: string | null; tag: string | null }
  | { kind: 'getItem'; id: string }
  | { kind: 'itemAnnotations'; id: string }
  | { kind: 'itemNotes'; id: string }
  | { kind: 'fulltext'; q: string; item: string | null; limit: number }
  | { kind: 'bibliography'; items: string[]; style: string | null; locale: string | null; format: 'text' | 'html'; mode: 'bibliography' | 'citation' }
  | { kind: 'export'; format: 'bibtex' | 'biblatex' | 'csljson' | 'ris'; items: string[]; collection: string | null; tag: string | null }
  | { kind: 'addTags'; id: string; tags: string[] }
  | { kind: 'addNote'; id: string; text: string };

export interface ApiAnswer {
  status: number;
  body: unknown;
}

export interface SavedSearchInfo {
  id: string;
  name: string;
  description: string;
}

/** Where the answers come from (the app's state, or test fixtures). */
export interface LocalApiData {
  docs: DocRecord[];
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  collections: LibraryCollection[];
  docIdsInCollection: (id: string) => Set<string>;
  collectionIdsOfDoc: (docId: string) => string[];
  savedSearches: SavedSearchInfo[];
  /** Records a saved search shows, or null when there is no such search. */
  docsInSavedSearch: (id: string) => DocRecord[] | null;
  /** Notes linked to the record (vault notes that cite it). */
  notesFor: (d: DocRecord) => { id: string; title: string; markdown: string }[];
  /**
   * Full-text hits (one or more per paper), or an error message when the index cannot be
   * searched. With `docId` the search itself is limited to that paper, so its passages are
   * never crowded out by better matches elsewhere.
   */
  fullText: (q: string, limit: number, docId?: string) => Promise<FullTextHit[] | { error: string }>;
  renderBibliography: (docs: DocRecord[], opts: { style: string | null; locale: string | null; mode: 'bibliography' | 'citation' }) => Promise<{ style: string; pieces: { text: string; html: string }[] } | { error: string }>;
  exportText: (docs: DocRecord[], format: 'bibtex' | 'biblatex' | 'csljson' | 'ris') => string;
  addTags: (d: DocRecord, tags: string[]) => Promise<boolean>;
  addNote: (d: DocRecord, markdown: string) => Promise<boolean>;
}

/** The vault folder notes added through the API go to. */
export const API_NOTES_FOLDER = '00 Inbox / Fleeting';

/** A vault note for `POST /api/items/{id}/notes`, linked to the record by docId and citekey. */
export function apiNoteFor(d: DocRecord, markdown: string, id: string, nowIso: string) {
  return {
    id,
    title: `Note on ${d.title.slice(0, 60)}`,
    folder: API_NOTES_FOLDER,
    pinned: false,
    frontmatter: { tags: [] as string[], aliases: [] as string[], status: 'seedling' as const, citekey: d.citekey ?? '', docId: d.id },
    body: markdown,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/** Notes about a record: linked by docId, or citing its citekey (`@key`). */
export function notesLinkedTo(notes: NoteRecord[], d: DocRecord, libraryId?: string): NoteRecord[] {
  const key = d.citekey?.trim();
  const re = key ? new RegExp(`@${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_:.-]*[A-Za-z0-9_])`, 'i') : null;
  return notes.filter((n) => n.source_scope
    ? !!libraryId && n.source_scope.libraryId === libraryId && n.source_scope.docIds.includes(d.id)
    : n.doc_id === d.id || (re !== null && re.test(n.markdown_cache)));
}

const ok = (body: unknown): ApiAnswer => ({ status: 200, body });
const fail = (status: number, error: string, message: string): ApiAnswer => ({ status, body: { error, message } });
const noItem = (id: string) => fail(404, 'NOT_FOUND', `no item with id "${id}"`);

function modeOf(m: string): QuickSearchMode {
  return m === 'titleCreatorYear' ? 'fields' : m === 'everything' ? 'everything' : 'all';
}

/** A short description of a record for search results. */
export function itemSummary(d: DocRecord, ex: DocExtraUserMeta) {
  const csl = docToCslItem(d, ex);
  return {
    id: d.id,
    title: d.title,
    creators: d.authors_display,
    year: d.year,
    publication: d.venue,
    doi: d.doi,
    citekey: d.citekey,
    itemType: String(csl.type ?? ''),
    tags: d.tags,
    hasAttachment: d.doc_kind !== 'vanilla',
  };
}

/** Finds a collection (by id, else by name, case ignored) or a saved search the same way. */
function resolveScope(data: LocalApiData, name: string): { ids: Set<string> } | null {
  const want = name.trim().toLowerCase();
  const col = data.collections.find((c) => c.id === name) ?? data.collections.find((c) => c.name.trim().toLowerCase() === want);
  if (col) return { ids: data.docIdsInCollection(col.id) };
  const ss = data.savedSearches.find((s) => s.id === name) ?? data.savedSearches.find((s) => s.name.trim().toLowerCase() === want);
  if (ss) {
    const docs = data.docsInSavedSearch(ss.id);
    if (docs) return { ids: new Set(docs.map((d) => d.id)) };
  }
  return null;
}

function scopedDocs(data: LocalApiData, collection: string | null, tag: string | null): DocRecord[] | ApiAnswer {
  let docs = data.docs;
  if (collection) {
    const scope = resolveScope(data, collection);
    if (!scope) return fail(404, 'NOT_FOUND', `no collection or saved search named "${collection}"`);
    docs = docs.filter((d) => scope.ids.has(d.id));
  }
  if (tag) {
    const t = tag.toLowerCase();
    docs = docs.filter((d) => d.tags.some((x) => x.toLowerCase() === t));
  }
  return docs;
}

async function search(data: LocalApiData, req: Extract<ApiRequest, { kind: 'searchItems' }>): Promise<ApiAnswer> {
  const scoped = scopedDocs(data, req.collection, req.tag);
  if (!Array.isArray(scoped)) return scoped;
  const mode = modeOf(req.mode);
  const q = req.q.trim();
  let ft = new Map<string, FullTextHit>();
  let note = '';
  if (q && mode === 'everything') {
    const res = await data.fullText(q, 200);
    if (Array.isArray(res)) {
      for (const h of res) if (!ft.has(h.docId) || h.score > ft.get(h.docId)!.score) ft.set(h.docId, h);
    } else note = res.error;
  }
  const rows: { d: DocRecord; score: number; hit?: FullTextHit }[] = [];
  for (const d of scoped) {
    const ex = data.getExtra(d);
    let score = q ? evaluateQiqqaAdvancedQuery(d, q, ex, defaultFieldFor(mode)) : 1;
    const hit = ft.get(d.id);
    if (score <= 0 && hit) score = 20;
    if (score > 0) rows.push({ d, score, hit });
  }
  rows.sort((a, b) => b.score - a.score || a.d.title.localeCompare(b.d.title));
  const items = rows.slice(0, req.limit).map(({ d, score, hit }) => ({
    ...itemSummary(d, data.getExtra(d)),
    score,
    ...(hit ? { fullText: { page: hit.page, where: hit.where, snippet: snippetText(hit.snippet) } } : {}),
  }));
  return ok({ total: rows.length, items, ...(note ? { note } : {}) });
}

function annotationsOf(ex: DocExtraUserMeta) {
  const marks = (ex.highlights ?? []).map((h) => ({
    id: h.id,
    type: h.style ?? 'highlight',
    page: h.page,
    text: h.text,
    comment: h.comment,
    tags: h.tags,
    color: h.color,
    label: h.semanticLabel,
    created: h.createdAt,
  }));
  const boxes = (ex.boxAnnotations ?? []).map((b) => ({
    id: b.id,
    type: 'box',
    page: b.page,
    text: b.extractedText ?? '',
    comment: b.text,
    tags: b.tags,
    color: b.color,
    label: '',
    created: b.createdAt ?? '',
  }));
  return [...marks, ...boxes].sort((a, b) => a.page - b.page);
}

/** Answers one request. */
export async function answerApiRequest(req: ApiRequest, data: LocalApiData): Promise<ApiAnswer> {
  const byId = (id: string) => data.docs.find((d) => d.id === id);
  switch (req.kind) {
    case 'collections': {
      const counts = new Map(data.collections.map((c) => [c.id, data.docIdsInCollection(c.id).size]));
      return ok({
        collections: data.collections.map((c) => ({ id: c.id, name: c.name, parentId: c.parent_id, itemCount: counts.get(c.id) ?? 0 })),
        savedSearches: data.savedSearches,
      });
    }
    case 'searchItems':
      return search(data, req);
    case 'getItem': {
      const d = byId(req.id);
      if (!d) return noItem(req.id);
      const ex = data.getExtra(d);
      return ok({
        ...docToCslItem(d, ex),
        id: d.id,
        folio: {
          citekey: d.citekey,
          tags: d.tags,
          autoTags: d.auto_tags,
          readingStage: d.reading_stage,
          rating: d.rating,
          starred: d.is_favourite,
          collections: data.collectionIdsOfDoc(d.id),
          attachment: d.doc_kind === 'vanilla' ? null : d.doc_kind.startsWith('epub') ? 'epub' : 'pdf',
          pages: d.page_or_spine_cnt || null,
          dateAdded: ex.dateAdded || null,
          comment: ex.comments || '',
          annotationCount: (ex.highlights?.length ?? 0) + (ex.boxAnnotations?.length ?? 0),
        },
      });
    }
    case 'itemAnnotations': {
      const d = byId(req.id);
      if (!d) return noItem(req.id);
      return ok({ id: d.id, title: d.title, annotations: annotationsOf(data.getExtra(d)) });
    }
    case 'itemNotes': {
      const d = byId(req.id);
      if (!d) return noItem(req.id);
      const ex = data.getExtra(d);
      return ok({ id: d.id, title: d.title, comment: ex.comments || '', notes: data.notesFor(d) });
    }
    case 'fulltext': {
      if (req.item && !byId(req.item)) return noItem(req.item);
      const res = req.item ? await data.fullText(req.q, req.limit * 3, req.item) : await data.fullText(req.q, req.limit * 3);
      if (!Array.isArray(res)) return fail(503, 'FULLTEXT_UNAVAILABLE', res.error);
      const titles = new Map(data.docs.map((d) => [d.id, d.title]));
      const passages = res
        .filter((h) => titles.has(h.docId) && (!req.item || h.docId === req.item))
        .sort((a, b) => b.score - a.score)
        .slice(0, req.limit)
        .map((h) => ({ id: h.docId, title: titles.get(h.docId), page: h.page, where: h.where, text: snippetText(h.snippet) }));
      return ok({ query: req.q, passages });
    }
    case 'bibliography': {
      const docs = req.items.map(byId);
      const missing = req.items.filter((_, i) => !docs[i]);
      if (missing.length) return fail(404, 'NOT_FOUND', `no items with id ${missing.map((m) => `"${m}"`).join(', ')}`);
      const res = await data.renderBibliography(docs as DocRecord[], { style: req.style, locale: req.locale, mode: req.mode });
      if ('error' in res) return fail(400, 'STYLE', res.error);
      const pieces = res.pieces.map((p) => (req.format === 'html' ? p.html : p.text));
      return ok({ style: res.style, mode: req.mode, format: req.format, entries: pieces, text: pieces.join('\n') });
    }
    case 'export': {
      let docs: DocRecord[];
      if (req.items.length) {
        const found = req.items.map(byId);
        const missing = req.items.filter((_, i) => !found[i]);
        if (missing.length) return fail(404, 'NOT_FOUND', `no items with id ${missing.map((m) => `"${m}"`).join(', ')}`);
        docs = found as DocRecord[];
      } else {
        const scoped = scopedDocs(data, req.collection, req.tag);
        if (!Array.isArray(scoped)) return scoped;
        docs = scoped;
      }
      return ok({ format: req.format, count: docs.length, text: data.exportText(docs, req.format) });
    }
    case 'addTags': {
      const d = byId(req.id);
      if (!d) return noItem(req.id);
      const fresh = req.tags.filter((t) => !d.tags.includes(t));
      if (fresh.length && !(await data.addTags(d, fresh))) return fail(500, 'NOT_SAVED', 'the tags could not be saved');
      return ok({ id: d.id, added: fresh, tags: d.tags });
    }
    case 'addNote': {
      const d = byId(req.id);
      if (!d) return noItem(req.id);
      const key = d.citekey ? `[[@${d.citekey}]]` : `"${d.title}"`;
      const md = `## Note on ${key}\n\n${req.text}\n`;
      if (!(await data.addNote(d, md))) return fail(500, 'NOT_SAVED', 'the note could not be saved');
      return ok({ id: d.id, saved: true, where: `Notes, ${API_NOTES_FOLDER}` });
    }
  }
}
