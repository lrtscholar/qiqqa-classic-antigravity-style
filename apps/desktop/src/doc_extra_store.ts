// Document details are mutable in the reader. Keep an independent copy of the fields this
// window actually saw. A refresh must not acknowledge local edits or rebase a conflict.
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { ensureDocExtraNormalized } from './qiqqa_doc_extra';
import {
  asRecord, isLocalStoreLocked, preserveUnreadable, readLocal, reportLocalStoreProblem, saveLocalJson,
} from './local_store';
import { stableHash } from './import_merge_core';
import { selectPdf, validPdfId } from './pdf_file_details';

type Extras = Record<string, DocExtraUserMeta>;
type Fields = Record<string, unknown>;
const subject = 'the extra document details';

interface NoteConflict {
  saved: string;
  combine: () => boolean;
}
const unresolved = new WeakMap<DocExtraUserMeta, NoteConflict>();

/** The editor can show the saved note beside this window's draft even after navigating away. */
export function readingNoteConflict(extra: DocExtraUserMeta): NoteConflict | undefined {
  return unresolved.get(extra);
}

function same(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** A stale Open record action is not a user draft to recover after permanent deletion. */
function hasEdits(local: DocExtraUserMeta, before?: DocExtraUserMeta): boolean {
  if (!before) return true;
  return !same({ ...local, dateLastRead: before.dateLastRead }, before);
}

/** Sparse records from older releases are valid. A malformed collection must not be
 * silently replaced by an empty one when an unrelated field is saved. */
export function readableDocExtra(value: unknown): boolean {
  const record = asRecord(value);
  if (!record || (record.comments !== undefined && typeof record.comments !== 'string')) return false;
  if (record.primaryFileName !== undefined && typeof record.primaryFileName !== 'string') return false;
  if (record.pdfPassword !== undefined && typeof record.pdfPassword !== 'string') return false;
  if (record.browserPdfId !== undefined && !validPdfId(record.browserPdfId)) return false;
  if (record.otherPdfFiles !== undefined) {
    const files = asRecord(record.otherPdfFiles);
    if (!files || !Object.entries(files).every(([id, item]) => {
      const file = asRecord(item);
      return validPdfId(id) && id !== record.browserPdfId && file
        && !Object.hasOwn(file, 'otherPdfFiles') && !Object.hasOwn(file, 'browserPdfId') && readableDocExtra(file);
    })) return false;
  }
  return ['highlights', 'boxAnnotations', 'customBibFields', 'userOutline'].every((key) => {
    const items = record[key];
    return items === undefined || (Array.isArray(items) && items.every(asRecord));
  }) && ['ocrPages', 'deepOcrPages', 'inkStrokes'].every((key) => record[key] === undefined || asRecord(record[key]));
}

function read(key: string): Extras | null {
  const raw = readLocal(key, undefined, subject);
  if (isLocalStoreLocked(key)) return null;
  if (raw === null) return Object.create(null);
  try {
    const map = asRecord(JSON.parse(raw));
    if (map && Object.values(map).every(readableDocExtra)) return Object.assign(Object.create(null), map);
  } catch {
    // Preserve the user's original bytes and refuse to replace them with a partial catalog.
  }
  preserveUnreadable(key, subject);
  return null;
}

interface Merge {
  live: unknown;
  base: unknown;
  disk: unknown;
  conflict: boolean;
}

const accepted = (value: unknown): Merge => ({ live: value, base: value, disk: value, conflict: false });

/** Only split collections with unambiguous identities. Never drop a duplicate or damaged entry. */
function byId(items: unknown, key: 'id' | 'key'): Fields | null {
  if (items === undefined) return {};
  if (!Array.isArray(items)) return null;
  const records: Fields = Object.create(null);
  for (const item of items) {
    const id = asRecord(item)?.[key];
    if (typeof id !== 'string' || !id || Object.hasOwn(records, id)) return null;
    records[id] = item;
  }
  return records;
}

function own(record: Fields, key: string) {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** Open inspectors hold references to individual marks as well as to the parent paper. */
function publish(current: Fields, next: Fields, document = false) {
  for (const key of Object.keys(current)) if (!Object.hasOwn(next, key)) delete current[key];
  for (const [key, value] of Object.entries(next)) {
    const existing = own(current, key);
    if (same(existing, value)) continue;
    if (document && ['highlights', 'boxAnnotations', 'userOutline'].includes(key) &&
      Array.isArray(existing) && Array.isArray(value)) {
      const prior = byId(existing, 'id');
      if (prior && byId(value, 'id')) {
        existing.length = 0;
        for (const item of value) {
          const previous = asRecord(prior[item.id]);
          if (previous) publish(previous, item);
          existing.push(previous ?? item);
        }
        continue;
      }
    }
    Object.defineProperty(current, key, { value, writable: true, enumerable: true, configurable: true });
  }
}

function fields(base: Fields, local: Fields, peer: Fields, save: boolean, kind: 'document' | 'marks' | 'values' = 'values') {
  const live: Fields = Object.create(null), known: Fields = Object.create(null), disk: Fields = Object.create(null);
  const result = { live, base: known, disk, conflict: false };
  // Keep the saved order and append any independent additions in this window.
  for (const key of new Set([...Object.keys(peer), ...Object.keys(local), ...Object.keys(base)])) {
    const a = own(base, key), b = own(local, key), c = own(peer, key);
    const merged: Merge = kind === 'marks' && a && b && c
      ? fields(a as Fields, b as Fields, c as Fields, save)
      : merge(a, b, c, save, kind === 'document' ? key : '');
    if (merged.conflict) result.conflict = true;
    for (const version of ['live', 'base', 'disk'] as const) {
      if (merged[version] !== undefined) result[version][key] = merged[version];
    }
  }
  return result;
}

function merge(base: unknown, local: unknown, peer: unknown, save: boolean, field: string): Merge {
  if (same(local, base) || same(local, peer)) return accepted(peer);
  if (same(peer, base)) return save ? accepted(local) : { live: local, base, disk: peer, conflict: false };
  // Two edits on different highlights or pages need not conflict. A deletion racing an
  // edit to the same mark does conflict, so neither side can silently discard the other.
  if (['highlights', 'boxAnnotations', 'userOutline', 'customBibFields'].includes(field)) {
    const key = field === 'customBibFields' ? 'key' : 'id';
    const a = byId(base, key), b = byId(local, key), c = byId(peer, key);
    if (a && b && c) {
      const result: Merge = fields(a, b, c, save, 'marks');
      for (const v of ['live', 'base', 'disk'] as const) result[v] = Object.values(result[v] as Fields);
      return result;
    }
  }
  if (['inkStrokes', 'ocrPages', 'deepOcrPages', 'otherPdfFiles'].includes(field)) {
    const a = asRecord(base ?? {}), b = asRecord(local), c = asRecord(peer);
    if (a && b && c) return fields(a, b, c, save);
  }
  return { live: local, base, disk: peer, conflict: true };
}

interface SaveOptions {
  /** Native Zotero drafts are atomic: publish them to the reader only on a successful save. */
  replacements?: Extras;
  /** All durable deletion markers, including those whose cleanup already ran. */
  purged?: ReadonlySet<string>;
  /** Cleanup never commits unrelated edits. */
  cleanup?: boolean;
  /** A prior asynchronous write can finish after the reader has begun typing a new note. */
  editingNote?: string;
}

interface SaveResult {
  saved: boolean;
  changed: Set<string>;
  conflicts: Set<string>;
}

interface PendingNote {
  readonly id: string;
  readonly text: string;
  readonly phase: 'typing' | 'submitted';
}

export class DocExtraStore {
  readonly records: Extras;
  private readonly key: string;
  private base: Extras;
  private readonly activeFiles = new Map<string, string>();
  private readonly changedFiles = new Set<string>();
  // Looking at a paper materializes its defaults. Their empty strings and arrays are not edits.
  private readonly defaults = new Map<string, DocExtraUserMeta>();
  // A focused note belongs to the live record so a redraw can restore it. Unrelated
  // saves leave it alone until the editor commits, even if another write was queued.
  private readonly pendingNotes = new Map<string, PendingNote>();
  onNoteProtectionChanged?: () => void;

  constructor(key: string) {
    this.key = key;
    this.records = read(key) ?? Object.create(null);
    for (const record of Object.values(this.records)) ensureDocExtraNormalized(record);
    this.base = structuredClone(this.records);
  }

  rememberDefaults(id: string, extra: DocExtraUserMeta) {
    const file = this.activeFiles.get(id);
    if (file) extra.browserPdfId = file;
    this.defaults.set(id, structuredClone(extra));
  }

  /** Switch the working view and its edit baseline together. A peer still on
   * an earlier PDF can update that file without moving marks to this one. */
  selectFile(id: string, file: string | undefined, changed = false) {
    if (!file) return;
    if (changed) this.changedFiles.add(id);
    else if (this.activeFiles.get(id) !== file) this.changedFiles.delete(id);
    this.activeFiles.set(id, file);
    const show = (extra: DocExtraUserMeta) => ensureDocExtraNormalized(selectPdf(extra, file));
    if (this.records[id]) this.records[id] = show(this.records[id]);
    if (this.base[id]) this.base[id] = show(this.base[id]);
    const defaults = this.defaults.get(id);
    if (defaults) this.defaults.set(id, show(defaults));
  }

  get hasPendingNotes(): boolean {
    return this.pendingNotes.size > 0;
  }

  /** A Reader can redraw before a write finishes. Research Bus must see
   * only acknowledged marks, projected to the currently displayed file. */
  savedAnnotations(id: string) {
    const saved = this.base[id];
    return { highlights: saved?.highlights, boxAnnotations: saved?.boxAnnotations };
  }

  /** A separate portal opens its own copy of the saved PDF. Use only the
   * password already stored for that file, without changing the active view. */
  savedPdfPassword(id: string, file: string) {
    if (!Object.hasOwn(this.base, id) || !validPdfId(file)) return;
    return selectPdf(this.base[id], file).pdfPassword;
  }

  editNote(id: string, text: string, phase: PendingNote['phase']): void {
    const editor = this.records[id];
    const original = this.base[id] ?? this.defaults.get(id);
    const protectedBefore = this.hasPendingNotes;
    editor.comments = text;
    if (text === (original?.comments ?? '')) this.pendingNotes.delete(id);
    else this.pendingNotes.set(id, { id, text, phase });
    if (protectedBefore !== this.hasPendingNotes) this.onNoteProtectionChanged?.();
  }

  /** Only offer recovery after the editor has yielded its current text. */
  unsavedNote(ids?: ReadonlySet<string>): PendingNote | undefined {
    return [...this.pendingNotes.values()].find((note) => note.phase === 'submitted' && (!ids || ids.has(note.id)));
  }

  discardNote(note: PendingNote): boolean {
    if (this.pendingNotes.get(note.id) !== note) return false;
    this.pendingNotes.delete(note.id);
    const editor = this.records[note.id];
    if (editor) editor.comments = (this.base[note.id] ?? this.defaults.get(note.id))?.comments ?? '';
    if (!this.hasPendingNotes) this.onNoteProtectionChanged?.();
    // Re-read the peer's latest text without writing any of the discarded draft.
    this.refresh();
    return true;
  }

  revision = (): string => stableHash(readLocal(this.key, undefined, subject));

  refresh(): SaveResult {
    return this.reconcile(false, {});
  }

  save(options: SaveOptions = {}): SaveResult {
    return this.reconcile(true, options);
  }

  private reconcile(write: boolean, { replacements, purged, cleanup, editingNote }: SaveOptions): SaveResult {
    const conflicts = new Set<string>();
    const changed = new Set<string>();
    const failed = { saved: false, changed, conflicts };
    const stored = read(this.key);
    if (!stored) {
      if (write) reportLocalStoreProblem('Could not read the saved document details. Your edits are still in this window.');
      return failed;
    }
    const original = write ? JSON.stringify(stored) : undefined;
    const next: Extras = Object.create(null);
    const known: Extras = Object.create(null);
    const ids = new Set([...Object.keys(this.records), ...Object.keys(stored), ...Object.keys(this.base)]);
    for (const id of Object.keys(replacements ?? {})) ids.add(id);
    for (const id of ids) {
      const replaced = !!replacements && Object.hasOwn(replacements, id);
      const save = write && !cleanup && (!replacements || replaced);
      const local = replaced ? replacements![id] : this.records[id];
      const previous = Object.hasOwn(this.base, id) ? this.base[id] : undefined;
      const initial = this.defaults.get(id);
      const note = this.pendingNotes.get(id);
      const typing = note?.phase === 'typing';
      if (replaced && note && local.comments !== note.text) {
        reportLocalStoreProblem('Save or discard your unsaved reading note before importing changes to the same paper.');
        return failed;
      }
      const file = this.activeFiles.get(id);
      const peer = stored[id] && ensureDocExtraNormalized(file ? selectPdf({ ...stored[id] }, file) : { ...stored[id] });
      if (purged?.has(id) || (previous && !peer)) {
        delete stored[id];
        // A removed paper must not return on the next save. Leave a competing draft in
        // this window for copying only. A clean removal needs no recovery.
        if (local && hasEdits(local, previous ?? initial)) {
          next[id] = local;
          if (previous) known[id] = previous;
          conflicts.add(id);
        }
        continue;
      }
      if (!local) {
        if (!peer) continue;
        if (previous && save && same(previous, peer)) {
          delete stored[id];
        } else if (previous) {
          known[id] = previous;
          if (!same(previous, peer)) conflicts.add(id);
        } else {
          next[id] = known[id] = peer;
        }
        continue;
      }
      if (!peer) {
        next[id] = local;
        if (save) stored[id] = known[id] = typing ? { ...local, comments: initial?.comments ?? '' } : local;
        continue;
      }
      const before = asRecord(previous ?? initial) ?? {};
      const result = fields(before, asRecord(local)!, asRecord(peer)!, save, 'document');
      if (typing || (id === editingNote && before.comments === local.comments)) {
        // The in-flight text has not fired change yet. Do not tell the next save it
        // was written against a newer note the reader has never seen.
        result.live.comments = local.comments;
        result.base.comments = before.comments;
        result.disk.comments = peer.comments;
      }
      next[id] = result.live as unknown as DocExtraUserMeta;
      known[id] = result.base as unknown as DocExtraUserMeta;
      if (save && (this.changedFiles.has(id) || !same(peer, result.disk))) {
        const data = result.disk as unknown as DocExtraUserMeta;
        const active = stored[id].browserPdfId;
        // A delayed edit in an old tab must not republish the previous primary.
        stored[id] = file && active && file !== active && !this.changedFiles.has(id) ? selectPdf(data, active) : data;
      }
      if (result.conflict) conflicts.add(id);
    }

    const conflict = [...conflicts].some((id) => !replacements || Object.hasOwn(replacements, id));
    if (conflict && !cleanup) {
      reportLocalStoreProblem('Another tab changed the same document details. Your conflicting edits are only in this window. Copy them before reloading.');
      if (replacements) return failed;
    }
    if (write && original !== JSON.stringify(stored) && !saveLocalJson(this.key, stored, subject)) return failed;
    if (write && !cleanup && !replacements) this.changedFiles.clear();
    // Editors retain their extra object. Change fields in place without invalidating their
    // event handlers, and never let an editor mutate the baseline through a shared reference.
    this.base = structuredClone(known);
    const protectedBefore = this.hasPendingNotes;
    for (const id of ids) {
      if (known[id] || !next[id]) this.defaults.delete(id);
      const existing = this.records[id];
      const note = this.pendingNotes.get(id);
      if (note && known[id]?.comments === note.text) this.pendingNotes.delete(id);
      if (existing && this.updateNoteConflict(id, existing, next[id], stored[id])) changed.add(id);
      if (same(existing, next[id])) continue;
      changed.add(id);
      if (!next[id]) delete this.records[id];
      else if (!existing) this.records[id] = next[id];
      else publish(asRecord(existing)!, asRecord(next[id])!, true);
    }
    if (protectedBefore !== this.hasPendingNotes) this.onNoteProtectionChanged?.();
    return { saved: cleanup || !conflict, changed, conflicts };
  }

  private updateNoteConflict(id: string, editor: DocExtraUserMeta, draft?: DocExtraUserMeta, peer?: DocExtraUserMeta): boolean {
    const previous = unresolved.get(editor);
    const base = this.base[id];
    if (!draft || !peer || !base || draft.comments === peer.comments ||
        draft.comments === base.comments || peer.comments === base.comments) {
      return unresolved.delete(editor);
    }
    const saved = peer.comments ?? '';
    if (previous?.saved === saved) return false;
    const conflict: NoteConflict = {
      saved,
      combine: () => {
        if (unresolved.get(editor) !== conflict || this.records[id] !== editor) return false;
        // The user's explicit choice is valid only against the version they reviewed.
        // A third edit before the next locked write will raise a new conflict.
        this.base[id].comments = saved;
        this.editNote(id, [saved, editor.comments].filter(Boolean).join('\n\n'), 'submitted');
        unresolved.delete(editor);
        return true;
      },
    };
    unresolved.set(editor, conflict);
    return true;
  }
}
