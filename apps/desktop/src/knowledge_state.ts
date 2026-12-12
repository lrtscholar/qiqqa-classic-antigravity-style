// Loading and saving the knowledge suites' state in localStorage, with recovery of unreadable data.
import { createDefaultState } from './knowledge_seed';
import { purgeUntouchedSamples } from './knowledge_sample_purge';
import { asRecord, isLocalStoreLocked, preserveUnreadable, readLocal, reportLocalStoreProblem, saveLocal } from './local_store';
import { mergeDisplayedEdit } from './knowledge_changes';
import { KNOWLEDGE_KEY, withKnowledgeLock } from './knowledge_store_lock';
import type { KnowledgeSuiteCtx, PersistedKnowledgeSuitesState } from './knowledge_types';

export const STORAGE_KEY = KNOWLEDGE_KEY;
type Suite = PersistedKnowledgeSuitesState;
const subject = 'the Obsidian, Notion and Anki data';
const readRaw = () => readLocal(STORAGE_KEY, undefined, subject);

let cachedSuiteState: Suite | null = null;
let transaction: { view: Suite; raw: string | null } | undefined;
// A view's displayed fields can differ from the stored bytes (defaults, legacy
// migration, pending input or remote edits). Never use the mutated view as its base.
const snapshots = new WeakMap<Suite, string | null>();
const displayed = new WeakMap<Suite, string>();
const queued = new WeakMap<Suite, object>();

function remember(view: Suite, raw: string | null, contents = JSON.stringify(view)): Suite {
  snapshots.set(view, raw);
  displayed.set(view, contents);
  return view;
}

export function loadSuiteState(): Suite {
  if (transaction) return transaction.view;
  // Storage events may arrive late, in the wrong order or not at all.
  const cached = cachedSuiteState;
  if (cached && queued.has(cached)) return cached;
  const raw = readRaw();
  if (cached && snapshots.get(cached) === raw && !isLocalStoreLocked(STORAGE_KEY)) return cached;
  return cachedSuiteState = readSuiteState(raw) ?? createDefaultState();
}

// Allow missing preferences in older profiles, never repair a damaged collection
// by silently replacing user records with the empty template during an export.
function readableCollections(parsed: Partial<Suite>): boolean {
  if (!asRecord(parsed) || (parsed.version !== undefined && parsed.version !== 1)) return false;
  const { obsidian, notion, anki } = parsed;
  const records = (items: unknown) => items === undefined || (Array.isArray(items) && items.every(asRecord));
  const strings = (items: unknown) => items === undefined || (Array.isArray(items) && items.every((n) => typeof n === 'string'));
  return (obsidian === undefined || (!!asRecord(obsidian) && strings(obsidian.folders) && records(obsidian.notes) && records(obsidian.canvases)))
    && (notion === undefined || (!!asRecord(notion) && records(notion.databases)
      && (notion.databases === undefined || notion.databases.every((db) => Array.isArray(db.rows) && records(db.rows) && records(db.properties)))))
    && (anki === undefined || (!!asRecord(anki) && strings(anki.decks) && records(anki.cards)
      && (anki.cardMeta === undefined || !!asRecord(anki.cardMeta)) && (anki.reviewHistoryByDay === undefined || !!asRecord(anki.reviewHistoryByDay))))
    && strings(parsed.legacyImported);
}

function readSuiteState(raw: string | null): Suite | null {
  if (isLocalStoreLocked(STORAGE_KEY)) return null;
  const fallback = createDefaultState();
  try {
    // An empty default written before desktop vault hydration could replace the vault's copy.
    if (raw === null) return remember(fallback, raw);
    const parsed = JSON.parse(raw) as Partial<Suite>;
    if (!readableCollections(parsed)) throw new Error('Invalid knowledge data.');
    const merged: Suite = {
      ...parsed,
      version: 1,
      activeSubSuite:
        parsed.activeSubSuite === 'notion' || parsed.activeSubSuite === 'anki'
          ? parsed.activeSubSuite
          : 'obsidian',
      obsidian: {
        ...fallback.obsidian,
        ...(parsed.obsidian ?? {}),
        folders:
          Array.isArray(parsed.obsidian?.folders) && parsed.obsidian.folders.length > 0
            ? parsed.obsidian.folders
            : fallback.obsidian.folders,
        notes: Array.isArray(parsed.obsidian?.notes) ? parsed.obsidian.notes : fallback.obsidian.notes,
        canvases: Array.isArray(parsed.obsidian?.canvases) ? parsed.obsidian.canvases : fallback.obsidian.canvases,
      },
      notion: {
        ...fallback.notion,
        ...(parsed.notion ?? {}),
        databases: Array.isArray(parsed.notion?.databases) ? parsed.notion.databases : fallback.notion.databases,
      },
      anki: {
        ...fallback.anki,
        ...(parsed.anki ?? {}),
        decks:
          Array.isArray(parsed.anki?.decks) && parsed.anki.decks.length > 0
            ? parsed.anki.decks
            : fallback.anki.decks,
        // An empty list is the user's choice (everything deleted); only a missing list gets the empty defaults.
        cards: Array.isArray(parsed.anki?.cards) ? parsed.anki.cards : fallback.anki.cards,
        cardMeta: parsed.anki?.cardMeta ?? fallback.anki.cardMeta,
        reviewHistoryByDay: parsed.anki?.reviewHistoryByDay ?? fallback.anki.reviewHistoryByDay,
      },
      legacyImported: Array.isArray(parsed.legacyImported) ? parsed.legacyImported : [],
      samplesPurged: parsed.samplesPurged === true,
    };
    // Older releases filled new profiles with made-up samples; drop the ones exactly as shipped,
    // once. Not saved here (the vault may still be loading); it is saved with the next change.
    purgeUntouchedSamples(merged);
    return remember(merged, raw);
  } catch {
    // Never let the empty defaults silently replace unreadable data: keep a copy first, or lock the
    // key so the defaults are never saved over it.
    preserveUnreadable(STORAGE_KEY, 'Obsidian, Notion and Anki data');
    return null;
  }
}

/** Only synchronous jobs run inside the shared writer. Failed jobs never publish
 * their private, partially mutated snapshot to a subsequent reader. */
export function withKnowledgeWrite<T>(job: (fresh: Suite) => T, failure: T): Promise<T> {
  return withKnowledgeLock(() => {
    const raw = readRaw();
    const view = readSuiteState(raw);
    if (!view) return failure;
    transaction = { view, raw };
    try { return job(view); }
    finally { transaction = undefined; }
  }, failure);
}

/** Commit while holding the writer. Repeat the byte comparison after
 * serialization to catch a concurrent import from an older application. */
export function commitSuiteState(next: Suite): boolean {
  if (!transaction) {
    reportLocalStoreProblem('The knowledge suite needs exclusive access. Reopen the view and retry.');
    return false;
  }
  let saved: string;
  try { saved = JSON.stringify(next); }
  catch (error) {
    reportLocalStoreProblem(`Could not prepare the knowledge edit. ${String(error)}`);
    return false;
  }
  if (readRaw() !== transaction.raw || isLocalStoreLocked(STORAGE_KEY)) {
    reportLocalStoreProblem('The knowledge suite changed during the save. Review the latest version and retry.');
    return false;
  }
  if (!saveLocal(STORAGE_KEY, saved, subject)) return false;
  transaction = { view: next, raw: saved };
  remember(next, saved, saved);
  if (!cachedSuiteState || !queued.has(cachedSuiteState)) cachedSuiteState = next;
  return true;
}

/** A live editor just saved a particular field. Advance that field alone in
 * the displayed comparison base. The rest of the view may still be stale. */
export function acknowledgeField(view: Suite, apply: (target: Suite) => void): void {
  const before = displayed.get(view);
  if (!before) return;
  const base = JSON.parse(before) as Suite;
  apply(base);
  apply(view);
  displayed.set(view, JSON.stringify(base));
  if (transaction && displayed.get(view) === transaction.raw) snapshots.set(view, transaction.raw);
}

/** Existing controls edit a mutable view and immediately redraw it. Take the
 * before/after snapshots now and apply only their differences under the writer.
 * Never infer a change from the entire contents of a stale view. */
export function saveSuiteState(view: Suite): Promise<boolean> {
  const before = displayed.get(view);
  if (before === undefined) {
    reportLocalStoreProblem('The knowledge suite could not be read safely. Reopen the view before editing.');
    return Promise.resolve(false);
  }
  let after: string;
  try { after = JSON.stringify(view); }
  catch (error) {
    reportLocalStoreProblem(`Could not prepare the knowledge edit. ${String(error)}`);
    return Promise.resolve(false);
  }
  const ticket = {};
  displayed.set(view, after);
  queued.set(view, ticket);
  cachedSuiteState = view;
  const complete = (ok: boolean, current?: Suite) => {
    if (queued.get(view) !== ticket) return ok;
    queued.delete(view);
    if (current && snapshots.get(current) === after) {
      snapshots.set(view, after);
    } else if (cachedSuiteState === view) {
      cachedSuiteState = current ?? null;
      refreshActiveMountUnlessEditing();
    }
    return ok;
  };
  return withKnowledgeWrite((fresh) => {
    const next = mergeDisplayedEdit<Suite>(JSON.parse(before), JSON.parse(after), fresh);
    if (!next) {
      reportLocalStoreProblem('Another window changed the same item. Review the latest version and retry your edit.');
      return complete(false);
    }
    return commitSuiteState(next) ? complete(true, next) : complete(false);
  }, false).then((ok) => {
    if (!ok) complete(false);
    return ok;
  });
}

/** Standalone Knowledge imports must not race an append while the file is being read. */
export function restoreKnowledgeSnapshot(view: Suite, parsed: Partial<Suite>): Promise<boolean> {
  const expected = snapshots.get(view);
  return withKnowledgeWrite((current) => {
    if (expected === undefined || snapshots.get(current) !== expected || !readableCollections(parsed)) {
      reportLocalStoreProblem('The knowledge suite changed or the backup is unreadable. Review the latest version before restoring.');
      return false;
    }
    return commitSuiteState({ ...current, ...parsed, version: 1 });
  }, false);
}

// Another window (a popped-out pane) saved the suites: drop the cache so this window does not
// write its older copy back over that change.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (ev) => {
    if (ev.key !== STORAGE_KEY && ev.key !== null) return;
    if (cachedSuiteState && queued.has(cachedSuiteState)) return;
    cachedSuiteState = null;
    refreshActiveMountUnlessEditing();
  });
}

/** v1.1.0: lets the research bus drop this module's cache after rewriting its stored payload. */
export function invalidateKnowledgeSuiteCache(): void {
  cachedSuiteState = null;
}


type SuiteRenderer = (container: HTMLElement, ctx: KnowledgeSuiteCtx) => void;
let activeMount: { container: HTMLElement; ctx: KnowledgeSuiteCtx; render: SuiteRenderer } | null = null;

/** Records the mounted suite so programmatic actions (quick capture, note creation) can refresh it. */
export function setActiveMount(container: HTMLElement, ctx: KnowledgeSuiteCtx, render: SuiteRenderer): void {
  activeMount = { container, ctx, render };
}

export function getActiveMountCtx(): KnowledgeSuiteCtx | null {
  return activeMount?.ctx ?? null;
}

export function refreshActiveMountIfConnected(): void {
  if (activeMount && activeMount.container.isConnected) {
    activeMount.render(activeMount.container, activeMount.ctx);
  }
}

/**
 * Refreshes the open suite view after a change made elsewhere (Home's to-do sync), but never while
 * the user is typing in it: re-rendering would throw away what they typed. The refresh then runs
 * once focus leaves the view.
 */
/** The view whose refresh waits for focus to leave it (null when none is waiting). */
let deferredFor: HTMLElement | null = null;
let deferredListener: ((e: FocusEvent) => void) | null = null;

function clearDeferred(): void {
  if (deferredFor && deferredListener) deferredFor.removeEventListener('focusout', deferredListener);
  deferredFor = null;
  deferredListener = null;
}

function isEditingInside(container: HTMLElement): boolean {
  const focused = typeof document === 'undefined' ? null : document.activeElement;
  return (
    !!focused &&
    container.contains(focused) &&
    (focused.matches('input, textarea, select') || (focused as HTMLElement).isContentEditable)
  );
}

export function refreshActiveMountUnlessEditing(): void {
  const mount = activeMount;
  if (!mount || !mount.container.isConnected) return;
  const container = mount.container;
  if (isEditingInside(container)) {
    // One waiting refresh per live view; a swapped-out or removed view gets a fresh one.
    if (deferredFor === container && container.isConnected) return;
    clearDeferred();
    const onOut = (e: FocusEvent) => {
      const next = e.relatedTarget as Node | null;
      if (next && container.contains(next)) return;
      clearDeferred();
      refreshActiveMountIfConnected();
    };
    deferredFor = container;
    deferredListener = onOut;
    container.addEventListener('focusout', onOut);
    return;
  }
  // Nothing is being typed (the focused input may have been removed without a focusout): refresh now.
  clearDeferred();
  refreshActiveMountIfConnected();
}
