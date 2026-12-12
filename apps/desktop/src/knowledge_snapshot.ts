// A Knowledge backup is a replacement, never a patch or a collection of
// defaults. Validate the persisted schema before a file can become live.
import type { PersistedKnowledgeSuitesState } from './knowledge_types';

type Check = (value: unknown) => boolean;
type Fields = Record<string, Check>;
const text = (v: unknown): v is string => typeof v === 'string';
const bool: Check = (v) => typeof v === 'boolean';
const number: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const count: Check = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const safeKey = (s: string) => !Object.hasOwn(Object.prototype, s) && s !== 'prototype';
const id: Check = (v) => text(v) && !!v.trim() && safeKey(v);
const oneOf = (...options: string[]): Check => (v) => text(v) && options.includes(v);
const nullable = (check: Check): Check => (v) => v === null || check(v);
const array = (check: Check): Check => (v) => Array.isArray(v) && v.every(check);
const strings = array(text);
const dict = (check: Check): Check => (v) => isObject(v) && Object.keys(v).every((k) => safeKey(k) && check(v[k]));
const shape = (required: Fields, optional: Fields = {}): Check => (v) => isObject(v)
  && Object.keys(v).every(safeKey)
  && Object.entries(required).every(([key, check]) => Object.hasOwn(v, key) && check(v[key]))
  && Object.entries(optional).every(([key, check]) => !Object.hasOwn(v, key) || check(v[key]));
const records = (required: Fields, optional?: Fields): Check => {
  const valid = shape({ id, ...required }, optional);
  return (v) => Array.isArray(v) && v.every(valid) && new Set(v.map((item) => item.id)).size === v.length;
};
const scalar: Check = (v) => text(v) || number(v) || bool(v) || strings(v);

const frontmatter = shape({
  // Early Zotero imports used "seed" for the current seedling status.
  tags: strings, aliases: strings, citekey: text, status: oneOf('seed', 'seedling', 'budding', 'evergreen', 'literature', 'log'),
}, {
  docId: text, props: dict(scalar), propTypes: dict(oneOf('text', 'list', 'number', 'checkbox', 'date')),
});
const provenance = { page: number, pdfId: text };
const notes = records({
  title: text, body: text, pinned: bool, folder: text, frontmatter, createdAt: text, updatedAt: text,
}, {
  nativeId: text, importHash: text, citationLibraryId: text, citationSource: oneOf('draft', 'snapshot', 'literature'),
  proposedSource: text, literatureSource: shape({
    title: text, beforeKey: text, citekey: text, afterKey: text, aliases: strings, tags: strings,
  }),
  capturedPapers: array(shape({ docId: nullable(text), citekey: text }, { libraryId: text })),
  captured: array(shape({ start: count, text }, {
    source: shape({ docId: text, libraryId: text }, provenance), markdownEscaped: bool, imported: oneOf('docx'),
  })),
  bindings: array(shape({ start: count, text, docId: nullable(text), libraryId: text }, provenance)),
});
const side = oneOf('top', 'right', 'bottom', 'left');
const canvases = records({
  title: text,
  nodes: records({ type: oneOf('text', 'file', 'link', 'group'), x: number, y: number, width: number, height: number }, {
    citationLibraryId: text, text, file: text, noteId: text, url: text, docId: text, label: text, color: text, kindTag: text,
  }),
  edges: records({ fromNode: text, toNode: text }, { fromSide: side, toSide: side, label: text, color: text }),
}, { nativeId: text });
const obsidian = shape({
  notes, canvases, folders: strings, activeNoteId: text, activeCanvasId: text,
  workspaceMode: oneOf('split', 'editor', 'preview', 'graph', 'canvas'),
  searchQuery: text, activeTagFilter: text, activeStatusFilter: text, showRawYaml: bool, calendarMonthIso: text,
  graphHops: oneOf('all', '1', '2'), graphShowPapers: bool, graphShowTags: bool, graphOrphansOnly: bool,
  graphPositions: dict(shape({ x: number, y: number })), canvasZoom: number, canvasPanX: number, canvasPanY: number,
});

const properties = records({
  name: text, type: oneOf('title', 'status', 'priority', 'select', 'tags', 'date', 'number', 'checkbox', 'rating',
    'paper_relation', 'formula', 'text', 'relation', 'rollup'),
}, {
  options: strings, formulaExpr: text, aggregation: oneOf('none', 'count', 'sum', 'avg', 'min', 'max', 'percent_done'),
  relationDbId: text, relationReversePropId: text, rollupRelationPropId: text, rollupTargetPropId: text,
  rollupFn: oneOf('show', 'count', 'count_values', 'sum', 'avg', 'min', 'max', 'percent_checked', 'earliest', 'latest'),
});
const rows = records({
  cells: dict(nullable(scalar)), notesMd: text, checklist: records({ text, done: bool }), createdAt: text,
});
const databases = records({
  name: text, icon: text, description: text, properties, rows,
  activeView: oneOf('table', 'kanban', 'calendar', 'gantt', 'gallery', 'list'),
  groupByPropId: text, calendarDatePropId: text, ganttStartPropId: text, ganttEndPropId: text,
  ganttScale: oneOf('weeks', 'months', 'quarter'), calendarMonthIso: text, filterCombine: oneOf('and', 'or'),
  filters: records({
    propId: text, op: oneOf('contains', 'equals', 'not_equals', 'gt', 'lt', 'is_checked', 'is_unchecked', 'is_empty'),
    value: text,
  }),
  sorts: records({ propId: text, dir: oneOf('asc', 'desc') }), searchQuery: text,
}, { wipLimits: dict(dict(count)) });
const notion = shape({ databases, activeDbId: text, peekRowId: nullable(text) }, {
  pendingHomeRows: dict(shape({ databaseId: text, rowHash: text, taskHash: text })),
});

const cards = records({
  card_kind: oneOf('basic', 'cloze', 'image_occlusion', 'math_formula'), source_label: text,
  front: text, back: text, stability: number, difficulty: number, reps: count,
}, {
  deck_id: text, source_anchor_id: nullable(text), lapses: count, state: count, due_at_ms: number, occlusion_labels: strings,
});
const cardMeta = dict(shape({
  tags: strings, flag: oneOf('none', 'red', 'orange', 'green', 'blue'), suspended: bool,
  buriedUntilDay: nullable(text), createdAtMs: number,
}, {
  docId: text, docPage: number, occlusionPreset: oneOf('transformer_attention', 'iv_causal_dag', 'euler_bellman',
    'prisma_flow', 'custom_image'),
  occlusionImageDataUrl: (v) => text(v) && (!v || /^data:image\/[\w.+-]+;base64,/i.test(v)),
  occlusionRects: records({ x: number, y: number, w: number, h: number, label: text }),
  activeMaskId: text, hideAllGuessOne: bool, lastReviewMs: number, typeAnswer: bool, ankiGuid: text,
  ankiNoteId: number, ankiMod: number, ankiFrontField: text, ankiBackField: text, ankiFieldsHtml: dict(text),
  ankiExtraFields: array((v) => Array.isArray(v) && v.length === 2 && v.every(text)), ankiSyncHash: text,
}));
const anki = shape({
  decks: strings, selectedDeck: text, subView: oneOf('study', 'create', 'browse', 'stats', 'sync'),
  creatorKind: oneOf('basic', 'bidirectional', 'cloze', 'occlusion'), desiredRetention: number,
  cards, cardMeta, reviewHistoryByDay: dict(count), cramActive: bool, cramDeck: text, cramTag: text,
  cramLeechesOnly: bool, cramQueueIds: strings, browserQuery: text, browserFilter: oneOf(
    'all', 'due', 'new', 'leech', 'suspended', 'flagged', 'cloze', 'occlusion'),
  ankiConnectUrl: text, lastAnkiConnectLog: text,
});

const header = shape({ version: (v) => v === 1, activeSubSuite: oneOf('obsidian', 'notion', 'anki') }, {
  knowledgeRevision: text, knowledgeRestoreId: text, knowledgeReceipt: text, legacyImported: strings, samplesPurged: bool,
});

/** The normal loader can migrate missing legacy preferences. A present but
 * invalid collection must never be silently converted to an empty array. */
export function readableCollections(value: unknown): boolean {
  // Older records can lack richer metadata. Keep the normal read compatible
  // and reserve full version-1 schema validation for replacement and export.
  return shape({}, {
    obsidian: shape({}, { folders: strings, notes: array(isObject), canvases: array(isObject) }),
    notion: shape({}, { databases: array(shape({ rows: array(isObject), properties: array(isObject) })) }),
    anki: shape({}, { decks: strings, cards: array(isObject), cardMeta: isObject, reviewHistoryByDay: isObject, cramQueueIds: strings }),
  })(value);
}

export function parseKnowledgeSnapshot(raw: string): PersistedKnowledgeSuitesState {
  let data: unknown;
  try { data = JSON.parse(raw); } catch { throw new Error('The file is not valid JSON.'); }
  if (!isObject(data) || !header(data)) throw new Error('Expected a complete version 1 Knowledge backup.');
  if (!obsidian(data.obsidian)) throw new Error('Invalid vault notes, canvases or settings.');
  if (!notion(data.notion)) throw new Error('Invalid database columns, rows or settings.');
  if (!anki(data.anki)) throw new Error('Invalid flashcards, metadata or deck settings.');
  return data as unknown as PersistedKnowledgeSuitesState;
}
