// Scholarly Clipboard Manager — pure core (unit-tested, no DOM).
//
// A clip is one copied passage with its scholarly provenance (paper, citekey, page, colour,
// content type). The stack keeps clips in collection order so a researcher can gather 5, 10 or 30
// passages across papers and paste them all at once in one of the formats below.

import { clipLocator, clipTextKey, compatibleCapture, imageOrNull, keepClipOriginals, storedClipImage } from './clip_stack_capture';
export { imageOrNull, MAX_IMAGE_CHARS } from './clip_stack_capture';
import { parseQueueReceipt, type QueueReceipt } from './clip_stack_capture';
import { formatInTextAuthors, formatReferenceAuthors, parseAuthors, toSentenceCase } from './citation_format';
import { protectExcept, type TextRange } from './writing_ranges';
import { validPdfId } from './pdf_file_details';

export type ClipContentType = 'text' | 'quote' | 'citation' | 'equation' | 'table' | 'image';

export const CLIP_CONTENT_TYPES: ClipContentType[] = ['text', 'quote', 'citation', 'equation', 'table', 'image'];

/** Window event other modules dispatch to add a clip (Reader, EPUB, copilot…). */
export const FOLIO_CLIP_EVENT = 'folio:clip';

/**
 * Detail of a `folio:clip` CustomEvent. Every field is optional and validated on receipt.
 * `contentType` accepts 'cite' as an alias of 'citation'. Dispatch it with `cancelable: true`:
 * the Clipboard Stack calls preventDefault() once the clip is recorded, so a sender can tell
 * whether to fall back to the system clipboard.
 */
export interface FolioClipDetail {
  text?: string;
  latex?: string;
  contentType?: ClipContentType | 'cite';
  sourceDocId?: string;
  sourceLibraryId?: string;
  sourcePdfId?: string;
  citekey?: string;
  authors?: string;
  year?: number;
  page?: number;
  pageEnd?: number;
  highlightColor?: string;
  /** data:image/png|jpeg|webp URL. */
  imageDataUrl?: string;
  /** Structured table cells take precedence over a flattened selection. */
  tableRows?: string[][];
  /** Short note shown under the clip (e.g. the comment on an annotation). */
  note?: string;
  /** Deep link back to the source, e.g. folio://doc/<id>?page=N (validated before a reader jump). */
  provenanceUrl?: string;
  origin?: string;
  /** ISO time the excerpt was made. */
  createdAt?: string;
}

/** Maps a received content type (including the 'cite' alias) to a ClipContentType. */
export function clipTypeFromEvent(v: unknown): ClipContentType {
  if (v === 'cite') return 'citation';
  return CLIP_CONTENT_TYPES.find((t) => t === v) ?? 'quote';
}

export interface Clip {
  id: string;
  text: string;
  /** Short user note shown under the clip and in the evidence-table "Note" column. */
  note: string;
  sourceDocId: string | null;
  sourceLibraryId?: string;
  sourcePdfId?: string;
  citekey: string;
  authors: string;
  year: number | null;
  title: string;
  venue: string;
  page: number | null;
  provenanceUrl?: string;
  /** Last page when merged clips span several pages. */
  pageEnd: number | null;
  highlightColor: string | null;
  /** PNG/JPEG data URL for image and equation snapshots (kept small; see MAX_IMAGE_CHARS). */
  imageDataUrl: string | null;
  contentType: ClipContentType;
  tags: string[];
  pinned: boolean;
  createdAt: number;
  /** Where the copy happened (Reader, Notes, CPU AI Lab, …). */
  origin: string;
  /** How often Skip duplicates merged a new capture of this passage into the clip. */
  recaptures?: number;
}

export type ClipInput = Partial<Omit<Clip, 'id' | 'createdAt' | 'text'>> & { text: string };

export type PasteFormatId =
  | 'plain'
  | 'bulleted'
  | 'obsidian'
  | 'outline'
  | 'tsv'
  | 'mdtable'
  | 'apa'
  | 'ieee'
  | 'chicago';

export const PASTE_FORMATS: { id: PasteFormatId; label: string; hint: string }[] = [
  { id: 'plain', label: 'Plain joined', hint: 'Clips joined by the separator' },
  { id: 'bulleted', label: 'Bulleted with inline citations', hint: '- "excerpt" [@citekey, p. 4]' },
  { id: 'obsidian', label: 'Markdown blockquotes + Obsidian links', hint: '> "excerpt" / > — [[@citekey]] (p. 4)' },
  { id: 'outline', label: 'Numbered synthesis outline', hint: 'Grouped by paper, numbered' },
  { id: 'tsv', label: 'TSV evidence table', hint: 'Paper ⇥ Page ⇥ Excerpt ⇥ Note (pastes into Excel)' },
  { id: 'mdtable', label: 'Markdown evidence table', hint: '| Paper | Page | Excerpt | Note |' },
  { id: 'apa', label: 'APA 7 referenced quotes', hint: '"…" (Author, 2020, p. 4) + reference list' },
  { id: 'ieee', label: 'IEEE referenced quotes', hint: '"…" [1, p. 4] + numbered references' },
  { id: 'chicago', label: 'Chicago quotes with footnotes', hint: '"…"[^1] + notes' },
];

export interface ClipStackState {
  version: 1;
  clips: Clip[];
  /** When on, every in-app copy is added and the whole collection stays selected for paste-all. */
  collectionMode: boolean;
  /** Clips captured (or re-copied) at or after this time belong to the current collection. */
  collectionSince: number;
  /** When on, ordinary in-app copies are recorded in the history (Ditto-style). */
  captureAll: boolean;
  /** When on, copying the same passage again moves the existing clip instead of adding a twin. */
  dedupe: boolean;
  separator: string;
  format: PasteFormatId;
  /** FIFO paste queue: clip ids in paste order and the index of the clip on the clipboard now. */
  queue: { ids: string[]; index: number; receipt?: QueueReceipt } | null;
}

export const MAX_CLIPS = 500;

export function createClipStackState(): ClipStackState {
  return {
    version: 1,
    clips: [],
    collectionMode: false,
    collectionSince: 0,
    captureAll: true,
    dedupe: true,
    separator: '\n\n',
    format: 'bulleted',
    queue: null,
  };
}

const FORMAT_IDS = new Set<string>(PASTE_FORMATS.map((f) => f.id));
const TYPE_IDS = new Set<string>(CLIP_CONTENT_TYPES);

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Validates stored data; returns null when it is not a clip stack (so the loader can lock it). */
export function parseClipStackState(v: unknown): ClipStackState | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.clips)) return null;
  const base = createClipStackState();
  const clips: Clip[] = [];
  for (const raw of o.clips) {
    if (!raw || typeof raw !== 'object') continue;
    const c = raw as Record<string, unknown>;
    if (typeof c.id !== 'string' || typeof c.text !== 'string') continue;
    clips.push({
      id: c.id,
      text: c.text,
      note: str(c.note),
      sourceDocId: typeof c.sourceDocId === 'string' ? c.sourceDocId : null,
      ...(typeof c.sourceLibraryId === 'string' && c.sourceLibraryId && (c.sourcePdfId === undefined || validPdfId(c.sourcePdfId))
        ? { sourceLibraryId: c.sourceLibraryId } : {}),
      ...(validPdfId(c.sourcePdfId) ? { sourcePdfId: c.sourcePdfId } : {}),
      citekey: str(c.citekey),
      authors: str(c.authors),
      year: numOrNull(c.year),
      title: str(c.title),
      venue: str(c.venue),
      page: numOrNull(c.page),
      provenanceUrl: clipLocator(c.provenanceUrl, {
        sourceDocId: str(c.sourceDocId), page: numOrNull(c.page), sourceLibraryId: str(c.sourceLibraryId), sourcePdfId: str(c.sourcePdfId),
      }),
      pageEnd: numOrNull(c.pageEnd),
      highlightColor: typeof c.highlightColor === 'string' ? c.highlightColor : null,
      imageDataUrl: storedClipImage(c.imageDataUrl),
      contentType: TYPE_IDS.has(str(c.contentType)) ? (c.contentType as ClipContentType) : 'text',
      tags: Array.isArray(c.tags) ? c.tags.filter((t): t is string => typeof t === 'string') : [],
      pinned: c.pinned === true,
      createdAt: numOrNull(c.createdAt) ?? 0,
      origin: str(c.origin),
      ...(typeof c.recaptures === 'number' && c.recaptures > 0 ? { recaptures: Math.floor(c.recaptures) } : {}),
    });
  }
  const ids = new Set(clips.map((c) => c.id));
  let queue: ClipStackState['queue'] = null;
  const q = o.queue as { ids?: unknown; index?: unknown; receipt?: unknown } | null | undefined;
  if (q && Array.isArray(q.ids) && typeof q.index === 'number') {
    const qIds = q.ids.filter((x): x is string => typeof x === 'string' && ids.has(x));
    if (Number.isInteger(q.index) && q.index >= 0 && q.index < qIds.length) {
      queue = { ids: qIds, index: q.index, ...parseQueueReceipt(q.receipt, FORMAT_IDS) };
    }
  }
  return {
    version: 1,
    clips,
    collectionMode: o.collectionMode === true,
    collectionSince: numOrNull(o.collectionSince) ?? 0,
    captureAll: o.captureAll !== false,
    dedupe: o.dedupe !== false,
    separator: typeof o.separator === 'string' ? o.separator : base.separator,
    format: FORMAT_IDS.has(str(o.format)) ? (o.format as PasteFormatId) : base.format,
    queue,
  };
}

/**
 * Tidies text copied from a PDF text layer: joins words hyphenated across line breaks, turns
 * single line breaks into spaces, keeps paragraph breaks and trims. Tables and equations keep
 * their layout because tabs and spacing carry meaning there.
 */
export function normalizeClipText(text: string, type: ClipContentType = 'text'): string {
  const lines = text.replace(/\r\n?/g, '\n');
  if (type === 'table' || type === 'equation') return lines.trim() ? lines.replace(/\n$/, '') : '';
  const t = lines.replace(/ /g, ' ');
  return t
    .replace(/(\p{L})-\n(\p{Ll})/gu, '$1$2')
    .split(/\n{2,}/)
    .map((para) => para.replace(/\s*\n\s*/g, ' ').replace(/[ \t]{2,}/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n');
}

function dedupeKey(source: ClipInput, text = source.text): string {
  return JSON.stringify([source.sourceLibraryId, source.sourceDocId, source.sourcePdfId, clipTextKey(source.contentType, text)]);
}

export interface AddClipResult {
  state: ClipStackState;
  clip: Clip | null;
  /** True when the text matched an existing clip, which was moved to the end instead. */
  duplicate: boolean;
  /** Oldest unpinned clips (by capture time) dropped to stay within MAX_CLIPS. */
  evicted: number;
  /** True when the stack is full of pinned clips, so nothing was added. */
  full: boolean;
}

export function addClip(state: ClipStackState, input: ClipInput, now: number, id: string): AddClipResult {
  const type = input.contentType && TYPE_IDS.has(input.contentType) ? input.contentType : 'text';
  const text = normalizeClipText(input.text, type);
  if (!text) return { state, clip: null, duplicate: false, evicted: 0, full: false };
  const docId = input.sourceDocId ?? null;
  if (state.dedupe) {
    const key = dedupeKey(input, text);
    const twin = state.clips.find((c) => dedupeKey(c) === key && compatibleCapture(c, input));
    if (twin) {
      // The same copy can arrive twice (generic copy listener + the reader's own event); keep
      // whichever provenance is richer.
      const moved: Clip = {
        ...twin,
        note: twin.note || input.note || '',
        pinned: twin.pinned || input.pinned === true,
        citekey: twin.citekey || input.citekey || '',
        authors: twin.authors || input.authors || '',
        year: twin.year ?? input.year ?? null,
        title: twin.title || input.title || '',
        venue: twin.venue || input.venue || '',
        page: twin.page ?? input.page ?? null,
        pageEnd: twin.page != null ? twin.pageEnd : input.pageEnd ?? null,
        provenanceUrl: twin.provenanceUrl ?? clipLocator(input.provenanceUrl, input),
        highlightColor: twin.highlightColor ?? input.highlightColor ?? null,
        imageDataUrl: twin.imageDataUrl ?? imageOrNull(input.imageDataUrl),
        contentType: twin.contentType === 'text' && type !== 'text' ? type : twin.contentType,
        origin: twin.origin || input.origin || '',
        createdAt: Math.max(twin.createdAt, now),
        recaptures: (twin.recaptures ?? 0) + 1,
        tags: Array.from(new Set([...twin.tags, ...(input.tags ?? [])])),
      };
      const clips = [...state.clips.filter((c) => c.id !== twin.id), moved];
      return { state: { ...state, clips }, clip: moved, duplicate: true, evicted: 0, full: false };
    }
  }
  const clip: Clip = {
    id,
    text,
    note: input.note ?? '',
    sourceDocId: docId,
    ...(docId && input.sourceLibraryId ? { sourceLibraryId: input.sourceLibraryId } : {}),
    ...(docId && validPdfId(input.sourcePdfId) ? { sourcePdfId: input.sourcePdfId } : {}),
    citekey: input.citekey ?? '',
    authors: input.authors ?? '',
    year: input.year ?? null,
    title: input.title ?? '',
    venue: input.venue ?? '',
    page: input.page ?? null,
    pageEnd: input.pageEnd ?? null,
    provenanceUrl: clipLocator(input.provenanceUrl, input),
    highlightColor: input.highlightColor ?? null,
    imageDataUrl: imageOrNull(input.imageDataUrl),
    contentType: type,
    tags: Array.from(new Set((input.tags ?? []).map((t) => t.trim()).filter(Boolean))),
    pinned: input.pinned === true,
    createdAt: now,
    origin: input.origin ?? '',
  };
  // Make room among the clips already there, oldest capture first; the new clip is never the one dropped.
  const excess = state.clips.length + 1 - MAX_CLIPS;
  const drop = new Set<string>();
  if (excess > 0) {
    const unpinned = state.clips.filter((c) => !c.pinned).sort((a, b) => a.createdAt - b.createdAt);
    if (unpinned.length < excess) return { state, clip: null, duplicate: false, evicted: 0, full: true };
    for (const c of unpinned.slice(0, excess)) drop.add(c.id);
  }
  const clips = [...state.clips.filter((c) => !drop.has(c.id)), clip];
  const next = { ...state, clips };
  return { state: drop.size ? pruneQueue(next) : next, clip, duplicate: false, evicted: drop.size, full: false };
}

function pruneQueue(state: ClipStackState): ClipStackState {
  if (!state.queue) return state;
  const ids = new Set(state.clips.map((c) => c.id));
  const current = state.queue.ids[state.queue.index];
  const qIds = state.queue.ids.filter((x) => ids.has(x));
  if (qIds.length === 0) return { ...state, queue: null };
  const idx = qIds.indexOf(current);
  return { ...state, queue: { ...state.queue, ids: qIds, index: idx >= 0 ? idx : Math.min(state.queue.index, qIds.length - 1) } };
}

export function removeClips(state: ClipStackState, ids: Iterable<string>): ClipStackState {
  const drop = new Set(ids);
  return pruneQueue({ ...state, clips: state.clips.filter((c) => !drop.has(c.id)) });
}

/** What one undoable change did, recorded by the store at commit time. */
export interface ClipChange {
  /** Clips the change removed (deleted, cleared or merged away), as they were. */
  removed: Clip[];
  /** Clips the change created (a merge result), as they were right after it. */
  created: Clip[];
  /** Clips the change edited, as they were before and right after the edit. */
  edited: { before: Clip; after: Clip }[];
  /** Clip order before the change, used to put removed clips back where they were. */
  order: string[];
}

const EDIT_FIELDS = ['text', 'note', 'contentType', 'pinned', 'highlightColor'] as const;

function revertEdit(cur: Clip, before: Clip, after: Clip, keepText: boolean): Clip {
  const out: Clip = { ...cur };
  for (const f of EDIT_FIELDS) {
    if (f === 'text' && keepText) continue;
    if (before[f] !== after[f] && cur[f] === after[f]) (out as unknown as Record<string, unknown>)[f] = before[f];
  }
  const added = after.tags.filter((t) => !before.tags.includes(t));
  const dropped = before.tags.filter((t) => !after.tags.includes(t));
  if (added.length || dropped.length) {
    const tags = cur.tags.filter((t) => !added.includes(t));
    for (const t of dropped) if (!tags.includes(t)) tags.push(t);
    out.tags = tags;
  }
  return out;
}

/** Compares two states and records what changed, for undo. */
export function diffClipChange(before: ClipStackState, after: ClipStackState): ClipChange {
  const afterById = new Map(after.clips.map((c) => [c.id, c]));
  const beforeIds = new Set(before.clips.map((c) => c.id));
  return {
    removed: before.clips.filter((c) => !afterById.has(c.id)),
    created: after.clips.filter((c) => !beforeIds.has(c.id)),
    edited: before.clips.flatMap((c) => {
      const a = afterById.get(c.id);
      return a !== undefined && a !== c ? [{ before: c, after: a }] : [];
    }),
    order: before.clips.map((c) => c.id),
  };
}

/**
 * Reverts one recorded change on top of the current state, touching only what that change did:
 * removed clips come back at their old place, clips the change created go, and for an edit only
 * the fields the edit changed are put back (a field changed again since is left alone; tags the
 * edit added are removed and tags it removed come back, other tags stay). Everything done since
 * (new captures, pins, tags, reordering, settings) is kept. With Skip duplicates on, a removed
 * clip whose passage was captured again is not restored twice. Clips over MAX_CLIPS are trimmed
 * oldest-unpinned first, preferring clips that were not just restored.
 */
export interface RevertOutcome {
  state: ClipStackState;
  /** Removed clips put back as separate clips. */
  restored: number;
  /** Removed clips whose passage was captured again: folded into that clip instead. */
  folded: number;
  /** Merge results kept because they were pinned, noted, tagged or captured again since. */
  keptMerged: number;
  /** Edits whose text was kept because the passage was captured again since. */
  keptEditText: number;
  /** Clips dropped to stay within MAX_CLIPS (oldest unpinned first). */
  evicted: number;
}

/** Fills empty provenance on `into` from `from` (as the duplicate path of addClip does). */
function fillProvenance(into: Clip, from: Clip): Clip {
  return {
    ...into,
    sourceDocId: into.sourceDocId ?? from.sourceDocId,
    citekey: into.citekey || from.citekey,
    authors: into.authors || from.authors,
    year: into.year ?? from.year,
    title: into.title || from.title,
    venue: into.venue || from.venue,
    page: into.page ?? from.page,
    pageEnd: into.page != null ? into.pageEnd : from.pageEnd,
    provenanceUrl: into.provenanceUrl ?? from.provenanceUrl,
    highlightColor: into.highlightColor ?? from.highlightColor,
    imageDataUrl: into.imageDataUrl ?? from.imageDataUrl,
    contentType: into.contentType === 'text' && from.contentType !== 'text' ? from.contentType : into.contentType,
    note: into.note || from.note,
    tags: Array.from(new Set([...into.tags, ...from.tags])),
    pinned: into.pinned || from.pinned,
  };
}

function changedSince(cur: Clip, snap: Clip): boolean {
  return (
    cur.text !== snap.text ||
    cur.pinned !== snap.pinned ||
    cur.note !== snap.note ||
    cur.tags.join('\u0000') !== snap.tags.join('\u0000') ||
    (cur.recaptures ?? 0) !== (snap.recaptures ?? 0)
  );
}

/**
 * Reverts one recorded change on top of the current state, touching only what that change did:
 * removed clips come back at their old place, clips the change created go, and for an edit only
 * the fields the edit changed are put back (a field changed again since is left alone; tags the
 * edit added are removed and tags it removed come back, other tags stay). Everything done since
 * (new captures, pins, tags, reordering, settings) is kept:
 * - a merge result that was pinned, noted, tagged or captured again since stays next to the
 *   restored originals (reported as keptMerged), so nothing done to it is lost;
 * - with Skip duplicates on, a removed clip whose passage was captured again is folded into that
 *   clip (note, tags, pin and any missing paper details) instead of coming back twice, and an
 *   edit whose new text was captured again keeps that text.
 * Over MAX_CLIPS, the oldest unpinned clips (by capture time) make room.
 */
export function revertClipChange(now: ClipStackState, change: ClipChange): RevertOutcome {
  const createdById = new Map(change.created.map((c) => [c.id, c]));
  const editedById = new Map(change.edited.map((e) => [e.before.id, e]));
  let keptEditText = 0;
  let folded = 0;
  // A merge result the user changed since (pinned, noted, tagged or captured again) is kept
  // alongside the restored originals, so nothing done to it is lost; an untouched one goes.
  let keptMerged = 0;
  let clips = now.clips.filter((c) => {
    const snap = createdById.get(c.id);
    if (!snap) return true;
    if (changedSince(c, snap)) {
      keptMerged++;
      return true;
    }
    return false;
  });
  const keptMergedIds = new Set(clips.filter((c) => createdById.has(c.id)).map((c) => c.id));
  clips = clips.map((c, _i, all) => {
    const e = editedById.get(c.id);
    if (!e) return c;
    // Keep the current text when the edited passage was captured again since (Skip duplicates
    // merged that capture into this clip), or when the old text now lives in another clip.
    const recaptured = (c.recaptures ?? 0) > (e.after.recaptures ?? 0);
    const key = dedupeKey(c, e.before.text);
    const oldTextElsewhere = now.dedupe && all.some((other) =>
      other.id !== c.id && dedupeKey(other) === key && compatibleCapture(other, e.before));
    const keep = recaptured || Boolean(oldTextElsewhere);
    if (keep && e.before.text !== e.after.text) keptEditText++;
    return revertEdit(c, e.before, e.after, keep);
  });
  const present = new Set(clips.map((c) => c.id));
  const orderIdx = new Map(change.order.map((id, i) => [id, i]));
  const back: Clip[] = [];
  for (const c of change.removed) {
    if (present.has(c.id)) continue;
    const key = dedupeKey(c);
    const twinIdx = now.dedupe
      ? clips.findIndex((x) => !keptMergedIds.has(x.id) && dedupeKey(x) === key && compatibleCapture(x, c))
      : -1;
    if (twinIdx < 0) {
      back.push(c);
      continue;
    }
    clips = clips.map((x, i) => (i === twinIdx ? fillProvenance(x, c) : x));
    folded++;
  }
  for (const clip of back) {
    // Insert after the nearest earlier neighbour (in the old order) that is still here.
    const at = orderIdx.get(clip.id) ?? 0;
    let insertAt = 0;
    for (let j = at - 1; j >= 0; j--) {
      const idx = clips.findIndex((c) => c.id === change.order[j]);
      if (idx >= 0) {
        insertAt = idx + 1;
        break;
      }
    }
    clips = [...clips.slice(0, insertAt), clip, ...clips.slice(insertAt)];
  }
  // Over the limit, unpinned clips make room oldest first, in this order: clips that were already
  // there before the undone change, then the clips this undo brought back, and only then clips
  // captured after the change.
  const restoredIds = new Set(back.map((c) => c.id));
  const before = new Set(change.order);
  let evicted = 0;
  let evictedRestored = 0;
  const oldest = (pred: (c: Clip) => boolean) => {
    let idx = -1;
    for (let i = 0; i < clips.length; i++) {
      if (clips[i].pinned || !pred(clips[i])) continue;
      if (idx < 0 || clips[i].createdAt < clips[idx].createdAt) idx = i;
    }
    return idx;
  };
  while (clips.length > MAX_CLIPS) {
    let idx = oldest((c) => before.has(c.id) && !restoredIds.has(c.id));
    if (idx < 0) {
      idx = oldest((c) => restoredIds.has(c.id));
      if (idx >= 0) evictedRestored++;
    }
    if (idx < 0) idx = oldest(() => true);
    if (idx < 0) break;
    clips = clips.filter((_, i) => i !== idx);
    evicted++;
  }
  return {
    state: pruneQueue({ ...now, clips }),
    restored: back.length - evictedRestored,
    folded,
    keptMerged,
    keptEditText,
    evicted,
  };
}

/** True when saving `patch` would leave the clip's text, note and tags as they are. */
export function isNoopClipEdit(clip: Clip, patch: { text: string; note: string; tags: string[] }): boolean {
  const next = updateClip({ ...createClipStackState(), clips: [clip] }, clip.id, patch).clips[0];
  return next.text === clip.text && next.note === clip.note && next.tags.join('\u0000') === clip.tags.join('\u0000');
}

/** A `folio:clip` sender's ISO `createdAt` as epoch ms, when valid and not in the future; else `now`. */
export function clipTimeFromEvent(v: unknown, now: number): number {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) && t <= now ? t : now;
}

/** Clears every clip except pinned ones. */
export function clearUnpinned(state: ClipStackState): ClipStackState {
  return pruneQueue({ ...state, clips: state.clips.filter((c) => c.pinned) });
}

export function updateClip(state: ClipStackState, id: string, patch: Partial<Omit<Clip, 'id'>>): ClipStackState {
  return {
    ...state,
    clips: state.clips.map((c) => {
      if (c.id !== id) return c;
      const next = { ...c, ...patch };
      if (patch.text !== undefined) next.text = normalizeClipText(patch.text, next.contentType) || c.text;
      if (patch.tags) next.tags = Array.from(new Set(patch.tags.map((t) => t.trim()).filter(Boolean)));
      return next;
    }),
  };
}

/** Moves one clip to `toIndex` (clamped) in collection order. */
export function moveClip(state: ClipStackState, id: string, toIndex: number): ClipStackState {
  const from = state.clips.findIndex((c) => c.id === id);
  if (from < 0) return state;
  const clips = [...state.clips];
  const [c] = clips.splice(from, 1);
  const to = Math.max(0, Math.min(clips.length, toIndex));
  clips.splice(to, 0, c);
  return { ...state, clips };
}

/** Moves the given clips, keeping their relative order, so they start at `toIndex` of the rest. */
export function moveClipsTo(state: ClipStackState, ids: string[], toIndex: number): ClipStackState {
  const set = new Set(ids);
  const moving = state.clips.filter((c) => set.has(c.id));
  if (moving.length === 0) return state;
  const rest = state.clips.filter((c) => !set.has(c.id));
  const to = Math.max(0, Math.min(rest.length, toIndex));
  return { ...state, clips: [...rest.slice(0, to), ...moving, ...rest.slice(to)] };
}

function pageSpan(c: Pick<Clip, 'page' | 'pageEnd'>): [number, number] | null {
  if (c.page == null) return null;
  return [c.page, c.pageEnd != null && c.pageEnd > c.page ? c.pageEnd : c.page];
}

/**
 * Merges the clips (in collection order) into one clip placed where the first one was. Provenance
 * is kept when all clips come from the same paper; pages become a range.
 */
export function mergeClips(state: ClipStackState, ids: string[], now: number, newId: string, joiner = '\n\n'): ClipStackState {
  const set = new Set(ids);
  const parts = state.clips.filter((c) => set.has(c.id));
  if (parts.length < 2) return state;
  const keep = keepClipOriginals(parts);
  if (keep && state.clips.length >= MAX_CLIPS) return state;
  const first = parts[0];
  const samePaper = parts.every((p) => p.sourceDocId === first.sourceDocId && p.sourceLibraryId === first.sourceLibraryId &&
    p.sourcePdfId === first.sourcePdfId && p.citekey === first.citekey);
  const spans = parts.map(pageSpan).filter((s): s is [number, number] => s !== null);
  const merged: Clip = {
    ...first,
    id: newId,
    text: parts.map((p) => p.text).join(joiner),
    note: parts.map((p) => p.note).filter(Boolean).join(' · '),
    provenanceUrl: samePaper && parts.every((p) => p.provenanceUrl === first.provenanceUrl) ? first.provenanceUrl : undefined,
    sourceDocId: samePaper ? first.sourceDocId : null,
    sourceLibraryId: samePaper ? first.sourceLibraryId : undefined,
    sourcePdfId: samePaper ? first.sourcePdfId : undefined,
    citekey: samePaper ? first.citekey : '',
    authors: samePaper ? first.authors : '',
    year: samePaper ? first.year : null,
    title: samePaper ? first.title : '',
    venue: samePaper ? first.venue : '',
    page: samePaper && spans.length ? Math.min(...spans.map((s) => s[0])) : null,
    pageEnd: samePaper && spans.length ? Math.max(...spans.map((s) => s[1])) : null,
    contentType: parts.every((p) => p.contentType === first.contentType) ? first.contentType : 'text',
    tags: Array.from(new Set(parts.flatMap((p) => p.tags))),
    pinned: !keep && parts.some((p) => p.pinned),
    highlightColor: keep ? null : parts.find((p) => p.highlightColor)?.highlightColor ?? null,
    ...(keep && { contentType: 'text' as const, imageDataUrl: null,
      origin: 'Joined text', recaptures: 0 }),
    createdAt: now,
  };
  if (merged.page != null && merged.pageEnd === merged.page) merged.pageEnd = null;
  const clips: Clip[] = [];
  for (const c of state.clips) {
    if (c.id === first.id) clips.push(merged);
    if (keep || !set.has(c.id)) clips.push(c);
  }
  return pruneQueue({ ...state, clips });
}

export interface ClipFilter {
  query?: string;
  docId?: string;
  paperKey?: string;
  type?: ClipContentType | '';
  tag?: string;
  pinnedOnly?: boolean;
}

export function filterClips(clips: Clip[], f: ClipFilter): Clip[] {
  const q = (f.query ?? '').trim().toLowerCase();
  const terms = q ? q.split(/\s+/) : [];
  return clips.filter((c) => {
    if (f.docId && c.sourceDocId !== f.docId) return false;
    if (f.paperKey && clipPaperKey(c) !== f.paperKey) return false;
    if (f.type && c.contentType !== f.type) return false;
    if (f.tag && !c.tags.includes(f.tag)) return false;
    if (f.pinnedOnly && !c.pinned) return false;
    if (terms.length === 0) return true;
    const hay = `${c.text} ${c.note} ${c.citekey} ${c.title} ${c.authors} ${c.tags.join(' ')} ${c.origin}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

/** Ids from `anchorId` to `targetId` inclusive, in the order shown (Shift+Click range select). */
export function rangeIds(orderedIds: string[], anchorId: string, targetId: string): string[] {
  const a = orderedIds.indexOf(anchorId);
  const b = orderedIds.indexOf(targetId);
  if (a < 0 || b < 0) return b >= 0 ? [targetId] : [];
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  return orderedIds.slice(lo, hi + 1);
}

export interface PaperGroup {
  key: string;
  docId: string | null;
  label: string;
  count: number;
}

/** Papers present in the stack, in first-seen order ("Select by paper"). */
export function paperGroups(clips: Clip[]): PaperGroup[] {
  const out = new Map<string, PaperGroup>();
  for (const c of clips) {
    const key = clipPaperKey(c);
    const g = out.get(key);
    if (g) g.count++;
    else out.set(key, { key, docId: c.sourceDocId, label: key ? paperLabel(c) : 'No source paper', count: 1 });
  }
  return [...out.values()];
}

export function clipPaperKey(c: Clip): string {
  return c.sourceLibraryId && c.sourceDocId ? JSON.stringify([c.sourceLibraryId, c.sourceDocId]) : c.sourceDocId ?? (c.citekey ? `@${c.citekey}` : '');
}

export function allTags(clips: Clip[]): string[] {
  return Array.from(new Set(clips.flatMap((c) => c.tags))).sort((a, b) => a.localeCompare(b));
}

// ---------------------------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------------------------

function pageText(c: Clip, prefix = 'p. '): string {
  const s = pageSpan(c);
  if (!s) return '';
  return s[0] === s[1] ? `${prefix}${s[0]}` : `${prefix === 'p. ' ? 'pp. ' : prefix}${s[0]}–${s[1]}`;
}

function bare(c: Clip): string {
  return pageText(c, '').replace(/^pp?\. /, '');
}

function oneLine(t: string): string {
  return t.replace(/\s*\n+\s*/g, ' ').trim();
}

function quoted(c: Clip): string {
  if (c.contentType === 'equation' || c.contentType === 'table' || c.contentType === 'citation') return c.text;
  const t = c.text.trim();
  return /^["“].*["”]$/s.test(t) ? t : `“${t}”`;
}

/** "Smith & Jones (2020)" style label for a clip's paper. */
export function paperLabel(c: Clip): string {
  const people = parseAuthors(c.authors);
  const who = formatInTextAuthors(people) || (c.citekey ? `@${c.citekey}` : c.title.slice(0, 40) || 'Unknown source');
  return c.year != null ? `${who} (${c.year})` : who;
}

function inTextApa(c: Clip): string {
  const people = parseAuthors(c.authors);
  const who = formatInTextAuthors(people) || (c.title ? `“${c.title.slice(0, 40)}”` : c.citekey ? `@${c.citekey}` : '');
  const parts = [who, c.year != null ? String(c.year) : 'n.d.', pageText(c)].filter(Boolean);
  return who ? `(${parts.join(', ')})` : '';
}

function referenceApa(c: Clip): string {
  const people = parseAuthors(c.authors);
  const who = formatReferenceAuthors(people, 'apa7');
  const year = c.year != null ? `(${c.year}).` : '(n.d.).';
  const title = c.title ? `${toSentenceCase(c.title).replace(/\.$/, '')}.` : '';
  const venue = c.venue ? ` *${c.venue}*.` : '';
  return `${who ? `${who} ` : ''}${year} ${title}${venue}`.replace(/\s+/g, ' ').trim();
}

function referenceIeee(c: Clip, n: number): string {
  const who = formatReferenceAuthors(parseAuthors(c.authors), 'ieee');
  const bits = [who ? `${who},` : '', c.title ? `“${c.title.replace(/\.$/, '')},”` : '', c.venue ? `*${c.venue}*,` : '', c.year != null ? `${c.year}.` : ''].filter(Boolean);
  return `[${n}] ${bits.join(' ').replace(/,$/, '.')}`;
}

function chicagoFullNote(c: Clip): string {
  const people = parseAuthors(c.authors);
  const names = people.map((p) => (p.given ? `${p.given} ${p.family}` : p.family));
  const who = names.length === 0 ? '' : names.length <= 3 ? names.join(names.length === 2 ? ' and ' : ', ').replace(/, ([^,]+)$/, ', and $1') : `${names[0]} et al.`;
  const title = c.title ? `“${c.title.replace(/\.$/, '')},”` : '';
  const venue = c.venue ? ` *${c.venue}*` : '';
  const year = c.year != null ? ` (${c.year})` : '';
  const page = bare(c) ? `: ${bare(c)}` : '';
  return `${[who, title].filter(Boolean).join(', ')}${venue}${year}${page}.`.replace(/^,\s*/, '');
}

function chicagoShortNote(c: Clip): string {
  const who = formatInTextAuthors(parseAuthors(c.authors), 'and');
  const short = c.title ? `“${c.title.split(/[:.?]/)[0].split(/\s+/).slice(0, 4).join(' ')}”` : '';
  return `${[who, short, bare(c)].filter(Boolean).join(', ')}.`;
}

function sourceKey(c: Clip): string {
  return clipPaperKey(c);
}

function hasSource(c: Clip): boolean {
  return Boolean(c.sourceDocId || c.citekey || c.authors || c.title);
}

function tsvCell(t: string): string {
  return t.replace(/[\t\r\n]+/g, ' ').trim();
}

function mdCell(t: string): string {
  return oneLine(t).replace(/\|/g, '\\|');
}

function citeTag(c: Clip): string {
  if (!c.citekey) return '';
  const p = pageText(c);
  return `[@${c.citekey}${p ? `, ${p}` : ''}]`;
}

/** Formats clips (in the order given) for pasting. */
export function formatClips(clips: Clip[], format: PasteFormatId, separator = '\n\n', references?: TextRange[]): string {
  if (clips.length === 0) return '';
  let cursor = 0;
  function line(prefix: string, tag: string, suffix = '', gap = 1) {
    if (tag) references?.push({ start: cursor + prefix.length, text: tag });
    cursor += prefix.length + tag.length + suffix.length + gap;
    return prefix + tag + suffix;
  }
  switch (format) {
    case 'plain':
      return clips.map((c) => c.text).join(separator);
    case 'bulleted':
      return clips
        .map((c) => line(`- ${c.contentType === 'equation' ? `$${oneLine(c.text)}$` : oneLine(quoted(c))}${c.citekey ? ' ' : ''}`, citeTag(c)))
        .join('\n');
    case 'obsidian':
      return clips
        .map((c) => {
          const body =
            c.contentType === 'equation'
              ? ['$$', ...c.text.split('\n'), '$$']
              : c.contentType === 'table'
                ? c.text.split('\n')
                : quoted(c).split('\n');
          const lines = body.map((l) => `> ${l}`);
          const p = pageText(c);
          const note = c.note ? `\n> *${oneLine(c.note)}*` : '';
          const prefix = lines.join('\n') + (c.citekey || p ? '\n> — ' : '');
          const suffix = (p ? (c.citekey ? ' ' : '') + `(${p})` : '') + note;
          return line(prefix, c.citekey ? `[[@${c.citekey}]]` : '', suffix, 2);
        })
        .join('\n\n');
    case 'outline': {
      const groups: { c: Clip; items: Clip[] }[] = [];
      const byKey = new Map<string, { c: Clip; items: Clip[] }>();
      for (const c of clips) {
        const k = hasSource(c) ? `s:${sourceKey(c) || c.title}` : `x:${c.id}`;
        let g = byKey.get(k);
        if (!g) {
          g = { c, items: [] };
          byKey.set(k, g);
          groups.push(g);
        }
        g.items.push(c);
      }
      return groups
        .map((g, i) => {
          const head = hasSource(g.c)
            ? `${i + 1}. ${paperLabel(g.c)}${g.c.title ? ` — ${g.c.title}` : ''}${g.c.citekey ? ' ' : ''}`
            : `${i + 1}. ${oneLine(g.c.text)}${g.c.note ? ` — ${oneLine(g.c.note)}` : ''}`;
          // A clip without a source paper is its own group, so its text is the heading.
          const items = hasSource(g.c)
            ? g.items.map((c, j) => `   ${i + 1}.${j + 1} ${oneLine(quoted(c))}${pageText(c) ? ` (${pageText(c)})` : ''}${c.note ? ` — ${oneLine(c.note)}` : ''}`)
            : [];
          return line(head, g.c.citekey ? `[@${g.c.citekey}]` : '', items.length ? '\n' + items.join('\n') : '');
        })
        .join('\n');
    }
    case 'tsv':
      return [
        'Paper\tPage\tExcerpt\tNote',
        ...clips.map((c) => [hasSource(c) ? paperLabel(c) : '', bare(c), c.text, c.note].map(tsvCell).join('\t')),
      ].join('\n');
    case 'mdtable': {
      const header = '| Paper | Page | Excerpt | Note |\n| --- | --- | --- | --- |';
      cursor = header.length + 1;
      return [header, ...clips.map((c) => line(
        `| ${mdCell(hasSource(c) ? paperLabel(c) : '')}${c.citekey ? ' ' : ''}`,
        c.citekey ? `[@${mdCell(c.citekey)}]` : '',
        ` | ${mdCell(bare(c))} | ${mdCell(c.text)} | ${mdCell(c.note)} |`,
      ))].join('\n');
    }
    case 'apa': {
      const refs = new Map<string, string>();
      const body = clips.map((c) => {
        if (hasSource(c)) refs.set(sourceKey(c) || c.title, referenceApa(c));
        const cite = inTextApa(c);
        return `${quoted(c)}${cite ? ` ${cite}` : ''}`;
      });
      const list = [...refs.values()].sort((a, b) => a.localeCompare(b));
      return list.length ? `${body.join(separator)}\n\nReferences\n\n${list.join('\n\n')}` : body.join(separator);
    }
    case 'ieee': {
      const numbers = new Map<string, number>();
      const refs: string[] = [];
      const body = clips.map((c) => {
        if (!hasSource(c)) return quoted(c);
        const key = sourceKey(c) || c.title;
        let n = numbers.get(key);
        if (n === undefined) {
          n = numbers.size + 1;
          numbers.set(key, n);
          refs.push(referenceIeee(c, n));
        }
        const p = pageText(c);
        return `${quoted(c)} [${n}${p ? `, ${p}` : ''}]`;
      });
      return refs.length ? `${body.join(separator)}\n\nReferences\n\n${refs.join('\n')}` : body.join(separator);
    }
    case 'chicago': {
      const seen = new Set<string>();
      const notes: string[] = [];
      const body = clips.map((c) => {
        if (!hasSource(c)) return quoted(c);
        const key = sourceKey(c) || c.title;
        const note = seen.has(key) ? chicagoShortNote(c) : chicagoFullNote(c);
        seen.add(key);
        notes.push(note);
        return `${quoted(c)}[^${notes.length}]`;
      });
      return notes.length ? `${body.join(separator)}\n\n${notes.map((n, i) => `[^${i + 1}]: ${n}`).join('\n')}` : body.join(separator);
    }
  }
}

/** Only author edits and formatter-authored reference tags may follow a key
 * change. The same token occurring in the actual clip must remain literal. */
export function clipCaptures(clips: Clip[], format: PasteFormatId, body: string, separator = '\n\n') {
  const tags: TextRange[] = [];
  const expected = formatClips(clips, format, separator, tags);
  if (expected !== body) return protectExcept(body, []);
  const origin = (clip: Clip) => clip.sourceDocId && clip.sourceLibraryId
    ? { libraryId: clip.sourceLibraryId, docId: clip.sourceDocId, ...(clip.page && { page: clip.page }),
        ...(clip.sourcePdfId && { pdfId: clip.sourcePdfId }) }
    : undefined;
  if (format === 'plain') {
    let start = 0;
    const spans: TextRange[] = [];
    for (const clip of clips) {
      const source = origin(clip);
      if (clip.text) spans.push({ start, text: clip.text, ...(source && { source }) });
      start += clip.text.length;
      if (separator && start < body.length) spans.push({ start, text: separator });
      start += separator.length;
    }
    return spans;
  }
  // Only these two formatters prefix every nonempty line themselves.
  // A '>' or '-' at the start of a plain excerpt is part of the research.
  if (format === 'bulleted' || format === 'obsidian') {
    const prefix = format === 'bulleted' ? '- ' : '> ';
    let at = 0;
    for (const line of body.split('\n')) {
      if (line.startsWith(prefix)) tags.push({ start: at, text: prefix });
      at += line.length + 1;
    }
    tags.sort((a, b) => a.start - b.start);
  }
  const spans = protectExcept(body, tags);
  const source = clips.length === 1 && origin(clips[0]);
  if (source) for (const span of spans) span.source = source;
  return spans;
}

/** Rows for a spreadsheet paste: header, then Paper, Citekey, Page, Excerpt, Note, Type, Tags. */
export function clipsToRows(clips: Clip[]): string[][] {
  return [
    ['Paper', 'Citekey', 'Page', 'Excerpt', 'Note', 'Type', 'Tags'],
    ...clips.map((c) => [hasSource(c) ? paperLabel(c) : '', c.citekey, bare(c), c.text, c.note, c.contentType, c.tags.join(', ')]),
  ];
}

/** Turns Collection Mode on (starting a fresh collection) or off. */
export function setCollectionMode(state: ClipStackState, on: boolean, now: number): ClipStackState {
  return { ...state, collectionMode: on, collectionSince: on ? now : state.collectionSince };
}

/** Clips in the current collection, in collection order (empty when Collection Mode is off). */
export function collectionClips(state: ClipStackState): Clip[] {
  if (!state.collectionMode) return [];
  return state.clips.filter((c) => c.createdAt >= state.collectionSince);
}

/** Starts a FIFO queue over `ids` (in that order). */
export function startQueue(state: ClipStackState, ids: string[]): ClipStackState {
  const known = new Set(state.clips.map((c) => c.id));
  const qIds = ids.filter((x) => known.has(x));
  return { ...state, queue: qIds.length ? { ids: qIds, index: 0 } : null };
}

/** Moves the queue forward (or back with -1). Returns the state with `queue: null` after the last clip. */
export function stepQueue(state: ClipStackState, delta: 1 | -1 = 1): ClipStackState {
  if (!state.queue) return state;
  const index = state.queue.index + delta;
  if (index < 0) return state;
  if (index >= state.queue.ids.length) return { ...state, queue: null };
  return { ...state, queue: { ids: state.queue.ids, index } };
}

export function queueCurrent(state: ClipStackState): Clip | null {
  if (!state.queue) return null;
  const id = state.queue.ids[state.queue.index];
  return state.clips.find((c) => c.id === id) ?? null;
}

/** Drag payload MIME type for clips dropped on Notes, Writer or the canvas. */
export const CLIP_DRAG_MIME = 'application/x-folio-clips+json';
