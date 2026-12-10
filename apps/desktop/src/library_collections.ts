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
import { adoptNativeMarks } from './library_marks';
import { asRecord, editSavedLocalRecord, loadLocalJson, saveLocalJson } from './local_store';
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

interface NativeCollection {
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

const LOCAL_KEY = 'folio_library_collections_v1';

let backend: LibraryModelBackend = { kind: 'local' };
let collections: LibraryCollection[] = [];
let members = new Map<string, Set<string>>();
let relations = new Set<string>();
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

const pairKey = (a: string, b: string) => (a <= b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

/** Wall time of a sortable HLC ("<16 hex digits ms>-<counter>-<device>"), or now when unreadable. */
export function hlcWallMs(hlc: string): number {
  const hex = /^([0-9a-f]{16})-/i.exec(hlc)?.[1];
  const n = hex ? parseInt(hex, 16) : NaN;
  return Number.isFinite(n) && n > 0 ? n : Date.now();
}

function fromNative(c: NativeCollection): LibraryCollection {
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

function normalizeLocal(v: unknown): LocalModel | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Partial<LocalModel>;
  const cols = Array.isArray(o.collections)
    ? o.collections.filter((c): c is LibraryCollection => !!c && typeof c.id === 'string' && typeof c.name === 'string').map((c) => ({
        id: c.id,
        parent_id: typeof c.parent_id === 'string' ? c.parent_id : null,
        name: c.name,
        sort_order: Number(c.sort_order) || 0,
        created_at_ms: Number(c.created_at_ms) || 0,
        modified_at_ms: Number(c.modified_at_ms) || 0,
        deleted_at_ms: typeof c.deleted_at_ms === 'number' ? c.deleted_at_ms : null,
      }))
    : [];
  const mem: Record<string, string[]> = {};
  if (o.members && typeof o.members === 'object') {
    for (const [k, ids] of Object.entries(o.members)) if (Array.isArray(ids)) mem[k] = ids.filter((x) => typeof x === 'string');
  }
  const rel = Array.isArray(o.relations) ? o.relations.filter((p) => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'string')) : [];
  return { collections: cols, members: mem, relations: rel as [string, string][] };
}

/** Saves a proposed model before readers can see its changes. */
function saveLocalModel(next: {
  collections?: LibraryCollection[];
  members?: Map<string, Set<string>>;
  relations?: Set<string>;
}): boolean {
  const nextCollections = next.collections ?? collections;
  const nextMembers = next.members ?? members;
  const nextRelations = next.relations ?? relations;
  const data: LocalModel = {
    collections: nextCollections,
    members: Object.fromEntries([...nextMembers].filter(([, s]) => s.size).map(([k, s]) => [k, [...s].sort()])),
    relations: [...nextRelations].map((k) => k.split('\u0000') as [string, string]),
  };
  if (!saveLocalJson(LOCAL_KEY, data, 'the collections')) return false;
  collections = nextCollections;
  members = nextMembers;
  relations = nextRelations;
  changed();
  return true;
}

function adopt(cols: LibraryCollection[], mem: Iterable<[string, string]>, rel: Iterable<[string, string]>): void {
  collections = cols;
  members = new Map();
  for (const [c, d] of mem) (members.get(c) ?? members.set(c, new Set()).get(c)!).add(d);
  relations = new Set([...rel].map(([a, b]) => pairKey(a, b)));
}

/** Loads collections, membership and relations for the backend (and makes it current). */
export async function loadLibraryModel(next: LibraryModelBackend): Promise<boolean> {
  backend = next;
  if (next.kind === 'local') {
    const m = loadLocalJson(LOCAL_KEY, 'the collections', normalizeLocal, () => ({ collections: [], members: {}, relations: [] }));
    adopt(m.collections, Object.entries(m.members).flatMap(([c, ids]) => ids.map((d) => [c, d] as [string, string])), m.relations);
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
  adopt(st.collections.map(fromNative), st.memberships, st.relations);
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

function nextSortOrder(parentId: string | null): number {
  const sib = collections.filter((c) => c.parent_id === parentId);
  return sib.length ? Math.max(...sib.map((c) => c.sort_order)) + 1 : 0;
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
    return made ? fromNative(made) : null;
  }
  if (parentId && !collections.some((c) => c.id === parentId && c.deleted_at_ms === null)) {
    report('The parent collection is no longer there.');
    return null;
  }
  const now = Date.now();
  const c: LibraryCollection = { id: newId('col'), parent_id: parentId, name: clean, sort_order: nextSortOrder(parentId), created_at_ms: now, modified_at_ms: now, deleted_at_ms: null };
  return saveLocalModel({ collections: [...collections, c] }) ? c : null;
}

export async function renameCollection(id: string, name: string): Promise<boolean> {
  const clean = name.trim();
  if (!clean) {
    report('A collection needs a name.');
    return false;
  }
  if (backend.kind === 'native') return (await nativeStep('rename_collection', { collectionId: id, name: clean }, 'rename the collection')) !== null;
  const c = collections.find((x) => x.id === id);
  if (!c) return false;
  const renamed = { ...c, name: clean, modified_at_ms: Date.now() };
  return saveLocalModel({ collections: collections.map((x) => x === c ? renamed : x) });
}

/** Moves a collection under `parentId` (null = top level). Refuses moves into itself. */
export async function moveCollection(id: string, parentId: string | null, sortOrder?: number): Promise<boolean> {
  if (wouldCycle(collections, id, parentId)) {
    report('A collection cannot go inside itself or one of its subcollections.');
    return false;
  }
  if (backend.kind === 'native') {
    return (await nativeStep('move_collection', { collectionId: id, parentId, sortOrder: sortOrder ?? null }, 'move the collection')) !== null;
  }
  const c = collections.find((x) => x.id === id);
  if (!c) return false;
  const moved = { ...c, parent_id: parentId, sort_order: sortOrder ?? nextSortOrder(parentId), modified_at_ms: Date.now() };
  return saveLocalModel({ collections: collections.map((x) => x === c ? moved : x) });
}

/** Moves a collection and its subcollections to the trash; their items stay in the library. */
export async function trashCollection(id: string): Promise<boolean> {
  if (backend.kind === 'native') return (await nativeStep<number>('trash_collection', { collectionId: id }, 'move the collection to the trash')) !== null;
  const now = Date.now();
  const ids = new Set(descendantIds(collections, id));
  const next = collections.map((c) => ids.has(c.id) && c.deleted_at_ms === null ? { ...c, deleted_at_ms: now } : c);
  return saveLocalModel({ collections: next });
}

/** Restores a trashed collection with its subcollections and any trashed parents. */
export async function restoreCollection(id: string): Promise<boolean> {
  if (backend.kind === 'native') return (await nativeStep<number>('restore_collection', { collectionId: id }, 'restore the collection')) !== null;
  const ids = new Set(descendantIds(collections, id));
  let up = collections.find((c) => c.id === id)?.parent_id ?? null;
  while (up && !ids.has(up)) {
    ids.add(up);
    up = collections.find((c) => c.id === up)?.parent_id ?? null;
  }
  const next = collections.map((c) => ids.has(c.id) ? { ...c, deleted_at_ms: null } : c);
  return saveLocalModel({ collections: next });
}

/** Deletes a trashed collection and its subcollections for good (items are not touched). */
export async function purgeCollection(id: string): Promise<boolean> {
  if (backend.kind === 'native') return ((await nativeStep<number>('purge_collection', { collectionId: id }, 'delete the collection')) ?? 0) > 0;
  return (purgeLocalCollections((saved) => {
    const root = saved.find((c) => c.id === id);
    if (!root) return [];
    if (root.deleted_at_ms === null) {
      report('Move the collection to the trash before deleting it permanently.');
      return [];
    }
    const subtree = new Set(descendantIds(saved, id));
    return saved.filter((c) => c.deleted_at_ms !== null && subtree.has(c.id)).map((c) => c.id);
  }) ?? 0) > 0;
}

/** Browser: empty only collections that meet the cutoff themselves; keep younger subcollections. */
export function emptyLocalCollectionTrash(olderThanMs: number | null): number | null {
  return purgeLocalCollections((saved) => saved
    .filter(({ deleted_at_ms: deletedAt }) =>
      deletedAt !== null && (olderThanMs === null || (deletedAt > 0 && deletedAt < olderThanMs)))
    .map((c) => c.id));
}

function purgeLocalCollections(select: (saved: LibraryCollection[]) => string[]): number | null {
  let latest: LocalModel = { collections: [], members: {}, relations: [] };
  let count = 0;
  const ok = editSavedLocalRecord(LOCAL_KEY, 'the collections', (raw) => {
    const saved = normalizeLocal(raw);
    if (!saved) return false;
    const gone = new Set(select(saved.collections));
    const remaining = saved.collections.filter((c) => !gone.has(c.id))
      .map((c) => c.parent_id && gone.has(c.parent_id) ? { ...c, parent_id: null } : c);
    const savedMembers = asRecord(raw.members);
    for (const id of gone) {
      delete saved.members[id];
      if (savedMembers) delete savedMembers[id];
    }
    latest = { ...saved, collections: remaining };
    count = gone.size;
    if (count && Array.isArray(raw.collections)) {
      raw.collections = raw.collections.filter((value) => {
        const collection = asRecord(value);
        return typeof collection?.id !== 'string' || !gone.has(collection.id);
      }).map((value) => {
        const collection = asRecord(value);
        return typeof collection?.parent_id === 'string' && gone.has(collection.parent_id)
          ? { ...collection, parent_id: null }
          : value;
      });
    }
    return count > 0;
  });
  if (!ok) return null;
  adopt(latest.collections, Object.entries(latest.members).flatMap(([id, docs]) =>
    docs.map((doc) => [id, doc] as [string, string])), latest.relations);
  changed();
  return count;
}

/** Adds documents to a collection. Returns how many were added (already-filed ones count 0), or null on failure. */
export async function addDocsToCollection(collectionId: string, docIds: string[]): Promise<number | null> {
  return setMembership(collectionId, docIds, true);
}

/** Takes documents out of a collection (they stay in the library). */
export async function removeDocsFromCollection(collectionId: string, docIds: string[]): Promise<number | null> {
  return setMembership(collectionId, docIds, false);
}

async function setMembership(collectionId: string, docIds: string[], present: boolean): Promise<number | null> {
  const ids = [...new Set(docIds)];
  if (!ids.length) return 0;
  if (backend.kind === 'native') {
    return nativeStep<number>('set_collection_membership', { collectionId, docIds: ids, present }, present ? 'add the items to the collection' : 'remove the items from the collection');
  }
  if (!collections.some((c) => c.id === collectionId && c.deleted_at_ms === null)) {
    report('That collection is no longer there.');
    return null;
  }
  const set = new Set(members.get(collectionId));
  let n = 0;
  for (const d of ids) {
    if (set.has(d) === present) continue;
    if (present) set.add(d);
    else set.delete(d);
    n++;
  }
  if (n === 0) return 0;
  const next = new Map(members);
  next.set(collectionId, set);
  return saveLocalModel({ members: next }) ? n : null;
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
  const next = new Set(relations);
  if (present) next.add(pairKey(docA, docB));
  else next.delete(pairKey(docA, docB));
  return saveLocalModel({ relations: next });
}

/** Browser build: drops memberships and relations of documents deleted for good. */
export function forgetDocsLocally(docIds: string[]): boolean {
  if (backend.kind !== 'local' || !docIds.length) return true;
  const gone = new Set(docIds);
  const removed = (id: unknown) => typeof id === 'string' && gone.has(id);
  if (!editSavedLocalRecord(LOCAL_KEY, 'the collections', (model) => {
    let changed = false;
    const savedMembers = asRecord(model.members);
    for (const [key, ids] of Object.entries(savedMembers ?? {})) {
      if (!savedMembers || !Array.isArray(ids)) continue;
      const kept = ids.filter((id) => !removed(id));
      if (kept.length === ids.length) continue;
      if (kept.length) savedMembers[key] = kept;
      else delete savedMembers[key];
      changed = true;
    }
    if (Array.isArray(model.relations)) {
      const kept = model.relations.filter((pair) => !Array.isArray(pair) || !pair.some(removed));
      if (kept.length !== model.relations.length) {
        model.relations = kept;
        changed = true;
      }
    }
    return changed;
  })) return false;
  const nextMembers = new Map(members);
  let removedMembership = false;
  for (const [id, docs] of members) {
    if (!docIds.some((docId) => docs.has(docId))) continue;
    nextMembers.set(id, new Set([...docs].filter((docId) => !gone.has(docId))));
    removedMembership = true;
  }
  const nextRelations = new Set([...relations].filter((key) => !key.split('\u0000').some((docId) => gone.has(docId))));
  if (removedMembership || nextRelations.size !== relations.size) {
    members = nextMembers;
    relations = nextRelations;
    changed();
  }
  return true;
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
