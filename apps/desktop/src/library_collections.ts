// Library organisation API: nested manual collections, which items sit in which collections,
// and two-way related items. Other modules (the connector picker, Zotero import) call this API.
//
// Desktop (vault library): every change is a desktop command; the engine stores it in SQLite
// and syncs it to other devices through the op-log (extension ops). Browser build, and the
// desktop's built-in sample library: kept in this browser under folio_library_collections_v1.
//
// Reads are synchronous over an in-memory copy, loaded by loadLibraryModel() at start-up and
// whenever the active library changes. Changes return whether they worked; failures are
// reported through the reporter set with configureLibraryModel().

import { desktopStep, invokeDesktop } from './bridge';
import { catalogKey } from './browser_catalog';
import { adoptNativeMarks } from './library_marks';
import { asRecord, editSavedLocalRecord, loadLocalJson } from './local_store';
import { newId } from './new_id';

export interface LibraryCollection {
  id: string;
  parent_id: string | null;
  name: string;
  sort_order: number;
  created_at_ms: number;
  modified_at_ms: number;
  /** Set when the collection is in the trash (ms since the epoch). */
  deleted_at_ms: number | null;
}

export type LibraryModelBackend = { kind: 'native'; libraryId: string } | { kind: 'local' };

export interface NativeCollection {
  id: string;
  library_id: string;
  parent_id: string | null;
  name: string;
  sort_order: number;
  created_at_ms: number;
  modified_at_ms: number;
  deleted_hlc: string | null;
}

interface NativeModelState {
  collections: NativeCollection[];
  memberships: [string, string][];
  relations: [string, string][];
  /** (mark, key): "my-publication" on record ids, "not-duplicate" on "a|b" pairs. */
  marks?: [string, string][];
}

interface LocalModel {
  collections: LibraryCollection[];
  members: Record<string, string[]>;
  relations: [string, string][];
}

const LOCAL_KEY = catalogKey('folio_library_collections_v1');

let backend: LibraryModelBackend = { kind: 'local' };
let localReady = false;
let collections: LibraryCollection[] = [];
let members = new Map<string, Set<string>>();
let relations = new Set<string>();
let localFingerprint: string | null = null;
let report: (message: string) => void = () => {};
const listeners = new Set<() => void>();

/** Sets where failures are reported (the shell's status line). */
export function configureLibraryModel(opts: { report: (message: string) => void }): void {
  report = opts.report;
}

/** Called after every change and load. Returns a remover. */
export function onLibraryModelChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function changed(): void {
  for (const cb of listeners) cb();
}

export function libraryModelBackend(): LibraryModelBackend {
  return backend;
}

export function localLibraryModelReady(): boolean {
  return backend.kind === 'local' && localReady;
}

const pairKey = (a: string, b: string) => (a <= b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

/** Wall time of a sortable HLC ("<16 hex digits ms>-<counter>-<device>"), or now when unreadable. */
export function hlcWallMs(hlc: string): number {
  const hex = /^([0-9a-f]{16})-/i.exec(hlc)?.[1];
  const n = hex ? parseInt(hex, 16) : NaN;
  return Number.isFinite(n) && n > 0 ? n : Date.now();
}

export function fromNativeCollection(c: NativeCollection): LibraryCollection {
  return {
    id: c.id,
    parent_id: c.parent_id,
    name: c.name,
    sort_order: c.sort_order,
    created_at_ms: c.created_at_ms,
    modified_at_ms: c.modified_at_ms,
    deleted_at_ms: c.deleted_hlc ? hlcWallMs(c.deleted_hlc) : null,
  };
}

const emptyLocalModel = (): LocalModel => ({ collections: [], members: {}, relations: [] });

function isLocalCollection(value: unknown): value is LibraryCollection {
  const c = asRecord(value);
  return typeof c?.id === 'string' && typeof c.name === 'string';
}

function isLocalRelation(value: unknown): value is [string, string] {
  return Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === 'string');
}

function normalizeLocal(v: unknown): LocalModel | null {
  const model = asRecord(v);
  if (!model) return null;
  const collections = Array.isArray(model.collections)
    ? model.collections.filter(isLocalCollection).map((c) => ({
        ...c,
        parent_id: typeof c.parent_id === 'string' ? c.parent_id : null,
        sort_order: Number(c.sort_order) || 0,
        created_at_ms: Number(c.created_at_ms) || 0,
        modified_at_ms: Number(c.modified_at_ms) || 0,
        deleted_at_ms: typeof c.deleted_at_ms === 'number' ? c.deleted_at_ms : null,
      }))
    : [];
  const members = Object.fromEntries(Object.entries(asRecord(model.members) ?? {})
    .filter(([, ids]) => Array.isArray(ids))
    .map(([id, ids]) => [id, (ids as unknown[]).filter((doc) => typeof doc === 'string')]));
  const relations = Array.isArray(model.relations) ? model.relations.filter(isLocalRelation) : [];
  return { collections, members, relations };
}

/** Publishes the saved view only when it differs from the in-memory one. */
function adoptLocal(saved: LocalModel): boolean {
  const fingerprint = JSON.stringify(saved);
  if (fingerprint === localFingerprint) return false;
  adopt(saved.collections, Object.entries(saved.members).flatMap(([id, docs]) =>
    docs.map((doc) => [id, doc] as [string, string])), saved.relations);
  localFingerprint = fingerprint;
  return true;
}

/** Writes only changed parts of the collection record, leaving unrecognized data recoverable. */
function patchLocalRecord(raw: Record<string, unknown>, patch: Partial<LocalModel>): void {
  if (patch.collections) {
    const unknown = Array.isArray(raw.collections) ? raw.collections.filter((c) => !isLocalCollection(c)) : [];
    raw.collections = [...patch.collections, ...unknown];
  }
  if (patch.members) {
    const unknown = Object.entries(asRecord(raw.members) ?? {}).filter(([, ids]) => !Array.isArray(ids));
    raw.members = { ...Object.fromEntries(unknown), ...patch.members };
  }
  if (patch.relations) {
    const unknown = Array.isArray(raw.relations) ? raw.relations.filter((pair) => !isLocalRelation(pair)) : [];
    raw.relations = [...patch.relations, ...unknown];
  }
}

type LocalEdit<T> = { value: T; patch?: Partial<LocalModel> };

/** Runs a synchronous read, edit and write together under one lock shared by browser tabs. */
async function editLocalModel<T>(failure: T, edit: (saved: LocalModel) => LocalEdit<T>): Promise<T> {
  const run = (): T => {
    // The active library can change while this action waits for a lock.
    if (backend.kind !== 'local') return failure;
    let latest = emptyLocalModel();
    let result = failure;
    const ok = editSavedLocalRecord(LOCAL_KEY, 'the collections', (raw) => {
      const current = normalizeLocal(raw) ?? emptyLocalModel();
      const { value, patch } = edit(current);
      result = value;
      latest = { ...current, ...patch };
      if (!patch) return false;
      patchLocalRecord(raw, patch);
      return true;
    }, { createIfMissing: true });
    if (!ok) return failure;
    if (adoptLocal(latest)) changed();
    return result;
  };

  try {
    const locks = globalThis.navigator?.locks;
    return locks ? await locks.request(LOCAL_KEY, run) : run();
  } catch (error) {
    report(`Could not update the collections (${error instanceof Error ? error.message : String(error)}).`);
    return failure;
  }
}

function adopt(cols: LibraryCollection[], mem: Iterable<[string, string]>, rel: Iterable<[string, string]>): void {
  localFingerprint = null;
  collections = cols;
  members = new Map();
  for (const [c, d] of mem) (members.get(c) ?? members.set(c, new Set()).get(c)!).add(d);
  relations = new Set([...rel].map(([a, b]) => pairKey(a, b)));
}

/** Loads collections, membership and relations for the backend (and makes it current). */
export async function loadLibraryModel(next: LibraryModelBackend): Promise<boolean> {
  backend = next;
  if (next.kind === 'local') {
    adoptLocal(loadLocalJson(LOCAL_KEY, 'the collections', normalizeLocal, emptyLocalModel));
    localReady = true;
    await adoptNativeMarks(null, [], report);
    changed();
    return true;
  }
  const st = await invokeDesktop<NativeModelState>('get_library_model_state', { libraryId: next.libraryId });
  if (!st) {
    adopt([], [], []);
    changed();
    return false;
  }
  adopt(st.collections.map(fromNativeCollection), st.memberships, st.relations);
  await adoptNativeMarks(next.libraryId, st.marks ?? [], report);
  changed();
  return true;
}

async function reloadNative(): Promise<void> {
  if (backend.kind === 'native') await loadLibraryModel(backend);
}

async function nativeStep<T>(cmd: string, args: Record<string, unknown>, what: string): Promise<T | null> {
  const r = await desktopStep<T>(cmd, args, what, report);
  await reloadNative();
  return r.ok ? r.value : null;
}

// ---------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------

/** Collections (live ones; with `includeTrashed`, trashed ones too), siblings in display order. */
export function listCollections(opts: { includeTrashed?: boolean } = {}): LibraryCollection[] {
  return sortCollections(collections.filter((c) => opts.includeTrashed || c.deleted_at_ms === null));
}

export function getCollection(id: string): LibraryCollection | undefined {
  return collections.find((c) => c.id === id);
}

export function sortCollections(cols: LibraryCollection[]): LibraryCollection[] {
  return [...cols].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}

/**
 * Each collection's parent as the tree shows it: a parent that is missing stays as given (the
 * tree shows the collection at the top), and a parent loop (two devices each moving a
 * collection under the other) is cut in one fixed place: the collection in the loop that changed
 * last (then the larger id) goes to the top. The desktop engine cuts loops the same way (by the
 * HLC of the last move), so it never sends one; this keeps the browser build's synced copy safe.
 */
export function effectiveParents(cols: LibraryCollection[]): Map<string, string | null> {
  const parent = new Map<string, string | null>(cols.map((c) => [c.id, c.parent_id]));
  const byId = new Map(cols.map((c) => [c.id, c]));
  const done = new Set<string>();
  for (const c of cols) {
    const path: string[] = [];
    let at: string | null | undefined = c.id;
    while (at && byId.has(at) && !done.has(at)) {
      const pos = path.indexOf(at);
      if (pos >= 0) {
        const loop = path.slice(pos).map((id) => byId.get(id)!);
        const victim = loop.reduce((v, x) => (x.modified_at_ms > v.modified_at_ms || (x.modified_at_ms === v.modified_at_ms && x.id > v.id) ? x : v));
        parent.set(victim.id, null);
        break;
      }
      path.push(at);
      at = parent.get(at);
    }
    for (const id of path) done.add(id);
  }
  return parent;
}

/** Ids of `rootId` and every collection under it, in the tree with loops cut (see effectiveParents). */
export function descendantIds(cols: LibraryCollection[], rootId: string): string[] {
  const parents = effectiveParents(cols);
  const kids = new Map<string, string[]>();
  for (const c of cols) {
    const p = parents.get(c.id);
    if (p) (kids.get(p) ?? kids.set(p, []).get(p)!).push(c.id);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    stack.push(...(kids.get(id) ?? []));
  }
  return out;
}

/** True when moving `id` under `parentId` would put it inside itself. */
export function wouldCycle(cols: LibraryCollection[], id: string, parentId: string | null): boolean {
  return parentId !== null && descendantIds(cols, id).includes(parentId);
}

export interface CollectionTreeRow {
  collection: LibraryCollection;
  depth: number;
  hasChildren: boolean;
}

/**
 * Flattens live collections into display rows (children of expanded collections only). A
 * collection whose parent is missing or trashed shows at the top; parent loops are cut the
 * same way everywhere (see effectiveParents).
 */
export function buildCollectionTree(cols: LibraryCollection[], expanded: Set<string>): CollectionTreeRow[] {
  const live = cols.filter((c) => c.deleted_at_ms === null);
  const ids = new Set(live.map((c) => c.id));
  const parents = effectiveParents(live);
  const parentOf = (c: LibraryCollection): string | null => {
    const p = parents.get(c.id) ?? null;
    return p && ids.has(p) ? p : null;
  };
  const kids = new Map<string | null, LibraryCollection[]>();
  for (const c of live) {
    const p = parentOf(c);
    (kids.get(p) ?? kids.set(p, []).get(p)!).push(c);
  }
  const out: CollectionTreeRow[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const c of sortCollections(kids.get(parent) ?? [])) {
      const hasChildren = (kids.get(c.id)?.length ?? 0) > 0;
      out.push({ collection: c, depth, hasChildren });
      if (hasChildren && expanded.has(c.id)) walk(c.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** Documents in a collection; with `includeSubcollections`, also those in live collections under it. */
export function docIdsInCollection(id: string, includeSubcollections = false): Set<string> {
  const ids = includeSubcollections ? descendantIds(collections.filter((c) => c.deleted_at_ms === null || c.id === id), id) : [id];
  const out = new Set<string>();
  for (const cid of ids) for (const d of members.get(cid) ?? []) out.add(d);
  return out;
}

/** Live collections holding the document. */
export function collectionIdsOfDoc(docId: string): string[] {
  const live = new Set(collections.filter((c) => c.deleted_at_ms === null).map((c) => c.id));
  return [...members].filter(([cid, s]) => live.has(cid) && s.has(docId)).map(([cid]) => cid);
}

/** True when the document is in no live collection (the "Unfiled" view). */
export function isUnfiled(docId: string): boolean {
  return collectionIdsOfDoc(docId).length === 0;
}

export function relatedDocIds(docId: string): string[] {
  const out: string[] = [];
  for (const k of relations) {
    const [a, b] = k.split('\u0000');
    if (a === docId) out.push(b);
    else if (b === docId) out.push(a);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------------------------

function nextSortOrder(saved: readonly LibraryCollection[], parentId: string | null): number {
  const siblings = saved.filter((c) => c.parent_id === parentId);
  return siblings.length ? Math.max(...siblings.map((c) => c.sort_order)) + 1 : 0;
}

function existsLive(saved: readonly LibraryCollection[], id: string): boolean {
  return saved.some((c) => c.id === id && c.deleted_at_ms === null);
}

/** Creates a collection (at the top, or under `parentId`). Returns it, or null on failure. */
export async function createCollection(name: string, parentId: string | null = null): Promise<LibraryCollection | null> {
  const clean = name.trim();
  if (!clean) {
    report('A collection needs a name.');
    return null;
  }
  if (backend.kind === 'native') {
    const made = await nativeStep<NativeCollection>('create_collection', { libraryId: backend.libraryId, parentId, name: clean }, 'create the collection');
    return made ? fromNativeCollection(made) : null;
  }
  return editLocalModel<LibraryCollection | null>(null, ({ collections: saved }) => {
    if (parentId && !existsLive(saved, parentId)) {
      report('The parent collection is no longer there.');
      return { value: null };
    }
    const now = Date.now();
    const c: LibraryCollection = { id: newId('col'), parent_id: parentId, name: clean, sort_order: nextSortOrder(saved, parentId), created_at_ms: now, modified_at_ms: now, deleted_at_ms: null };
    return { value: c, patch: { collections: [...saved, c] } };
  });
}

export async function renameCollection(id: string, name: string): Promise<boolean> {
  const clean = name.trim();
  if (!clean) {
    report('A collection needs a name.');
    return false;
  }
  if (backend.kind === 'native') return (await nativeStep('rename_collection', { collectionId: id, name: clean }, 'rename the collection')) !== null;
  return editLocalModel(false, ({ collections: saved }) => {
    if (!existsLive(saved, id)) {
      report('That collection is no longer in the library.');
      return { value: false };
    }
    const next = saved.map((c) => c.id === id ? { ...c, name: clean, modified_at_ms: Date.now() } : c);
    return { value: true, patch: { collections: next } };
  });
}

/** Moves a collection under `parentId` (null = top level). Refuses moves into itself. */
export async function moveCollection(id: string, parentId: string | null, sortOrder?: number): Promise<boolean> {
  const cycleMessage = 'A collection cannot go inside itself or one of its subcollections.';
  if (backend.kind === 'native') {
    if (wouldCycle(collections, id, parentId)) {
      report(cycleMessage);
      return false;
    }
    return (await nativeStep('move_collection', { collectionId: id, parentId, sortOrder: sortOrder ?? null }, 'move the collection')) !== null;
  }
  return editLocalModel(false, ({ collections: saved }) => {
    if (!existsLive(saved, id) || (parentId && !existsLive(saved, parentId))) {
      report('The collection or its new parent is no longer in the library.');
      return { value: false };
    }
    if (wouldCycle(saved, id, parentId)) {
      report(cycleMessage);
      return { value: false };
    }
    const order = sortOrder ?? nextSortOrder(saved, parentId);
    const next = saved.map((c) => c.id === id ? { ...c, parent_id: parentId, sort_order: order, modified_at_ms: Date.now() } : c);
    return { value: true, patch: { collections: next } };
  });
}

/** Moves a collection and its subcollections to the trash; their items stay in the library. */
export async function trashCollection(id: string): Promise<boolean> {
  if (backend.kind === 'native') return (await nativeStep<number>('trash_collection', { collectionId: id }, 'move the collection to the trash')) !== null;
  return editLocalModel(false, ({ collections: saved }) => {
    if (!existsLive(saved, id)) {
      report('That collection is no longer in the library.');
      return { value: false };
    }
    const now = Date.now();
    const ids = new Set(descendantIds(saved, id));
    const next = saved.map((c) => ids.has(c.id) && c.deleted_at_ms === null ? { ...c, deleted_at_ms: now } : c);
    return { value: true, patch: { collections: next } };
  });
}

/** Restores a trashed collection with its subcollections and any trashed parents. */
export async function restoreCollection(id: string): Promise<boolean> {
  if (backend.kind === 'native') return (await nativeStep<number>('restore_collection', { collectionId: id }, 'restore the collection')) !== null;
  return editLocalModel(false, ({ collections: saved }) => {
    const root = saved.find((c) => c.id === id);
    if (!root || root.deleted_at_ms === null) {
      report('That collection is no longer in the trash.');
      return { value: false };
    }
    const ids = new Set(descendantIds(saved, id));
    const parents = effectiveParents(saved);
    let up = parents.get(id);
    while (up && !ids.has(up)) {
      ids.add(up);
      up = parents.get(up);
    }
    const next = saved.map((c) => ids.has(c.id) && c.deleted_at_ms !== null ? { ...c, deleted_at_ms: null } : c);
    return { value: true, patch: { collections: next } };
  });
}

/** Deletes a trashed collection and its trashed subcollections for good (items are not touched). */
export async function purgeCollection(id: string): Promise<boolean> {
  if (backend.kind === 'native') return ((await nativeStep<number>('purge_collection', { collectionId: id }, 'delete the collection')) ?? 0) > 0;
  const removed = await purgeLocalCollections((saved) => {
    const root = saved.find((c) => c.id === id);
    if (!root) {
      report('That collection is no longer in the trash.');
      return [];
    }
    if (root.deleted_at_ms === null) {
      report('Move the collection to the trash before deleting it permanently.');
      return [];
    }
    const subtree = new Set(descendantIds(saved, id));
    return saved.filter((c) => c.deleted_at_ms !== null && subtree.has(c.id)).map((c) => c.id);
  });
  return (removed ?? 0) > 0;
}

/** Browser: empty only collections that meet the cutoff themselves; keep younger subcollections. */
export function emptyLocalCollectionTrash(olderThanMs: number | null): Promise<number | null> {
  return purgeLocalCollections((saved) => saved
    .filter(({ deleted_at_ms: deletedAt }) =>
      deletedAt !== null && (olderThanMs === null || (deletedAt > 0 && deletedAt < olderThanMs)))
    .map((c) => c.id));
}

function purgeLocalCollections(select: (saved: LibraryCollection[]) => string[]): Promise<number | null> {
  return editLocalModel<number | null>(null, ({ collections: saved, members: savedMembers }) => {
    const gone = new Set(select(saved));
    if (!gone.size) return { value: 0 };
    const remaining = saved.filter((c) => !gone.has(c.id))
      .map((c) => c.parent_id && gone.has(c.parent_id) ? { ...c, parent_id: null } : c);
    const nextMembers = Object.fromEntries(Object.entries(savedMembers).filter(([id]) => !gone.has(id)));
    return { value: gone.size, patch: { collections: remaining, members: nextMembers } };
  });
}

/** Adds documents to a collection. Returns how many were added (already-filed ones count 0), or null on failure. */
export async function addDocsToCollection(collectionId: string, docIds: string[]): Promise<number | null> {
  return setMembership(collectionId, docIds, true);
}

/** Takes documents out of a collection (they stay in the library). Returns how many were removed, or null on failure. */
export async function removeDocsFromCollection(collectionId: string, docIds: string[]): Promise<number | null> {
  return setMembership(collectionId, docIds, false);
}

async function setMembership(collectionId: string, docIds: string[], present: boolean): Promise<number | null> {
  const ids = [...new Set(docIds)];
  if (!ids.length) return 0;
  if (backend.kind === 'native') {
    return nativeStep<number>('set_collection_membership', { collectionId, docIds: ids, present }, present ? 'add the items to the collection' : 'remove the items from the collection');
  }
  return editLocalModel<number | null>(null, ({ collections: saved, members: savedMembers }) => {
    if (!existsLive(saved, collectionId)) {
      report('That collection is no longer there.');
      return { value: null };
    }
    const next = new Map(Object.entries(savedMembers));
    const set = new Set(next.get(collectionId));
    let n = 0;
    for (const id of ids) {
      if (set.has(id) === present) continue;
      if (present) set.add(id);
      else set.delete(id);
      n++;
    }
    if (!n) return { value: 0 };
    if (set.size) next.set(collectionId, [...set].sort());
    else next.delete(collectionId);
    return { value: n, patch: { members: Object.fromEntries(next) } };
  });
}

/** Links (or unlinks) two documents as related, both ways. */
export async function setItemsRelated(docA: string, docB: string, present: boolean): Promise<boolean> {
  if (docA === docB) {
    report('An item cannot be related to itself.');
    return false;
  }
  if (backend.kind === 'native') {
    return (await nativeStep('set_item_relation', { docA, docB, present }, present ? 'relate the items' : 'unrelate the items')) !== null;
  }
  return editLocalModel(false, ({ relations: saved }) => {
    const key = pairKey(docA, docB);
    const existing = saved.some(([a, b]) => key === pairKey(a, b));
    if (present === existing) return { value: true };
    const next: [string, string][] = present
      ? [...saved, docA < docB ? [docA, docB] : [docB, docA]]
      : saved.filter(([a, b]) => key !== pairKey(a, b));
    return { value: true, patch: { relations: next } };
  });
}

/** Browser build: drops memberships and relations of documents deleted for good. */
export async function forgetDocsLocally(docIds: string[]): Promise<boolean> {
  if (backend.kind !== 'local' || !docIds.length) return true;
  const gone = new Set(docIds);
  return editLocalModel(false, ({ members: savedMembers, relations: savedRelations }) => {
    let removedMembership = false;
    const nextMembers = { ...savedMembers };
    for (const [id, docs] of Object.entries(savedMembers)) {
      const kept = docs.filter((doc) => !gone.has(doc));
      if (kept.length === docs.length) continue;
      if (kept.length) nextMembers[id] = kept;
      else delete nextMembers[id];
      removedMembership = true;
    }
    const nextRelations = savedRelations.filter(([a, b]) => !gone.has(a) && !gone.has(b));
    const removedRelation = savedRelations.length !== nextRelations.length;
    if (!removedMembership && !removedRelation) return { value: true };
    return {
      value: true,
      patch: {
        ...(removedMembership ? { members: nextMembers } : {}),
        ...(removedRelation ? { relations: nextRelations } : {}),
      },
    };
  });
}

/** Trashed collections, most recently trashed first. */
export function trashedCollections(): LibraryCollection[] {
  return collections.filter((c) => c.deleted_at_ms !== null).sort((a, b) => (b.deleted_at_ms ?? 0) - (a.deleted_at_ms ?? 0));
}

/** Test hook: replaces the in-memory model without touching storage. */
export function setLibraryModelForTests(cols: LibraryCollection[], mem: [string, string][], rel: [string, string][]): void {
  backend = { kind: 'local' };
  adopt(cols, mem, rel);
}

/** What the library list shows: everything, one collection, or a special view. */
export type LibraryScope =
  | { kind: 'library' }
  | { kind: 'collection'; id: string }
  | { kind: 'unfiled' }
  | { kind: 'duplicates' }
  | { kind: 'retracted' }
  | { kind: 'recent' }
  | { kind: 'mypubs' }
  | { kind: 'trash' };
