// Loading and saving the knowledge suites' state in localStorage, with recovery of unreadable data.
import { createDefaultState } from './knowledge_seed';
import { readableCollections } from './knowledge_snapshot';
import { applyKnowledgeChanges } from './knowledge_changes';
import { hasStepDraft } from './knowledge_insert_drafts';
import { purgeUntouchedSamples } from './knowledge_sample_purge';
import { KNOWLEDGE_KEY, knowledgeRevision, withHomeKnowledgeWrite } from './knowledge_store_lock';
import { isLocalStoreLocked, preserveUnreadable, readLocal, reportLocalStoreProblem, saveLocal } from './local_store';
import { nativeSaveWarning } from './native_close';
import { newId } from './new_id';
import { mergeDatabaseInPlace } from './notion_db_merge';
import { blockedMoves, wipBlockedMessage, wipBlocks } from './knowledge_db_wip';
import type { DbCellValue, DbPropertyDef, KnowledgeSuiteCtx, PersistedKnowledgeSuitesState, ResearchDatabase, VaultNote } from './knowledge_types';

export const STORAGE_KEY = KNOWLEDGE_KEY;

let cachedSuiteState: PersistedKnowledgeSuitesState | null = null;
let transaction: { saved: boolean; editor?: PersistedKnowledgeSuitesState } | undefined;
// Match the actual snapshot too. Older versions and imports can change content
// without changing the revision, and a failed mutable view must not leak later.
const snapshots = new WeakMap<PersistedKnowledgeSuitesState, string | null>();
const rejected = new WeakSet<PersistedKnowledgeSuitesState>();
// These are the displayed JSON fields, not a claim about what is on disk.
// Consecutive input events can be staged before the previous save completes.
const displayed = new WeakMap<PersistedKnowledgeSuitesState, string>();
const lastChange = new WeakMap<PersistedKnowledgeSuitesState, object>();
let pendingChanges = 0;
const updateCloseGuard = nativeSaveWarning(
  'A Knowledge edit is still unsaved. Return to Knowledge to save or review your work before closing.',
  () => !!(edits.size || fieldEdits.size || pendingChanges),
);

export function loadSuiteState(): PersistedKnowledgeSuitesState {
  if (cachedSuiteState) return cachedSuiteState;
  const view = readSuiteState() ?? createDefaultState();
  if (!transaction && snapshots.has(view)) displayed.set(view, JSON.stringify(view));
  return cachedSuiteState = view;
}

/** Read a chooser's options without replacing an active editor's draft. */
export function readSuiteState(): PersistedKnowledgeSuitesState | null {
  const fallback = createDefaultState();
  try {
    const raw = readLocal(STORAGE_KEY, undefined, 'Obsidian, Notion and Anki data');
    if (isLocalStoreLocked(STORAGE_KEY)) return null;
    if (raw === null) {
      // Not saved here: an empty default written before the desktop vault has loaded could replace
      // the vault's copy. It is saved with the user's first change.
      snapshots.set(fallback, raw);
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedKnowledgeSuitesState>;
    if (!readableCollections(parsed)) throw new Error('Invalid knowledge data.');
    const merged: PersistedKnowledgeSuitesState = {
      // Preserve fields written by other versions. Normalize the fields this reader owns below.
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
      ...(typeof parsed.knowledgeRevision === 'string' && { knowledgeRevision: parsed.knowledgeRevision }),
      ...(typeof parsed.knowledgeReceipt === 'string' && { knowledgeReceipt: parsed.knowledgeReceipt }),
    };
    // Older releases filled new profiles with made-up samples; drop the ones exactly as shipped,
    // once. Not saved here (the vault may still be loading); it is saved with the next change.
    purgeUntouchedSamples(merged);
    reconcileCramQueue(merged.anki);
    snapshots.set(merged, raw);
    return merged;
  } catch {
    // Never let the empty defaults silently replace unreadable data: keep a copy first, or lock the
    // key so the defaults are never saved over it.
    preserveUnreadable(STORAGE_KEY, 'Obsidian, Notion and Anki data');
    return null;
  }
}

/** Reads inside the shared Home/Knowledge lock. The job must be synchronous. A failed
 * insert never replaces a live editor's cache with a partially mutated object. */
export function withKnowledgeWrite<T>(job: () => T, failure: T,
  verify?: (commit: () => boolean) => Promise<boolean>,
): Promise<T> {
  return withHomeKnowledgeWrite(() => {
    const fresh = readSuiteState();
    if (!fresh) return failure;
    const previous = cachedSuiteState;
    const current = { saved: false, editor: activeBoardEditor() };
    transaction = current;
    cachedSuiteState = fresh;
    try {
      return job();
    } finally {
      transaction = undefined;
      if (!current.saved) {
        cachedSuiteState = previous && snapshots.get(previous) === snapshots.get(fresh) ? previous : null;
      }
    }
  }, failure, verify);
}

/** Keep the close warning active while a view or rating waits on the writer. */
export async function trackKnowledgeEdit<T>(job: () => Promise<T>): Promise<T> {
  pendingChanges++;
  updateCloseGuard();
  try {
    return await job();
  } finally {
    pendingChanges--;
    updateCloseGuard();
  }
}

/** UI handlers mutate their own view. Capture that change before yielding, then
 * apply it to a fresh snapshot in the same transaction used by external inserts.
 * Never let a detached or rejected view become the next writer's starting point. */
export async function persistSuiteView(view: PersistedKnowledgeSuitesState): Promise<boolean> {
  const before = displayed.get(view) ?? snapshots.get(view);
  if (cachedSuiteState === view) cachedSuiteState = null;
  if (!before || rejected.has(view)) {
    reportLocalStoreProblem('The knowledge suite could not be read safely. Reopen the view before editing.');
    return false;
  }
  let after: string;
  try {
    after = JSON.stringify(view);
  } catch (error) {
    reportLocalStoreProblem(`Could not prepare the knowledge edit. ${String(error)}`);
    return false;
  }
  const change = {};
  lastChange.set(view, change);
  displayed.set(view, after);
  return trackKnowledgeEdit(async () => {
    const saved = await withKnowledgeWrite(() => {
      const current = loadSuiteState();
      const databases = new Map(current.notion.databases.map((db) => [db.id, db]));
      if (!applyKnowledgeChanges(JSON.parse(before), JSON.parse(after), current)) {
        reportLocalStoreProblem('Another window changed the same knowledge item. Your change was not saved. Review the latest version and retry.');
        return false;
      }
      for (const db of current.notion.databases) {
        const original = databases.get(db.id);
        const blocked = original && blockedMoves(original, db);
        if (blocked) {
          reportLocalStoreProblem(blocked);
          return false;
        }
      }
      return saveSuiteState(current);
    }, false);
    // An older input must not replace a newer draft or steal its selection.
    if (lastChange.get(view) !== change) return false;
    if (!saved) refreshActiveMountUnlessEditing();
    return saved;
  });
}

// Older versions deleted cards without removing their Cram entries. Use
// the same live queue for display and rating. Keep its order, and a retry
// of a card, intact. Only a confirmed write persists the repair.
function reconcileCramQueue(anki: PersistedKnowledgeSuitesState['anki']): void {
  if (anki.cramQueueIds.length) {
    const live = new Set(anki.cards.map((card) => card.id));
    anki.cramQueueIds = anki.cramQueueIds.filter((id) => live.has(id));
  }
  if (!anki.cramQueueIds.length) anki.cramActive = false;
}

/** Synchronous commit for a caller already inside withKnowledgeWrite. Headless
 * model tests have no competing browser contexts. */
export function saveSuiteState(
  state: PersistedKnowledgeSuitesState,
  { publishAfterSave = false } = {},
): boolean {
  const refuse = () => {
    if (!transaction && !publishAfterSave) {
      rejected.add(state);
      if (cachedSuiteState === state) cachedSuiteState = null;
    }
    return false;
  };
  if (!transaction && (typeof window !== 'undefined' || typeof indexedDB !== 'undefined')) {
    reportLocalStoreProblem('The knowledge suite needs exclusive access. Reopen this view and retry the change.');
    return refuse();
  }
  const raw = readLocal(STORAGE_KEY, undefined, 'the knowledge suite');
  if (isLocalStoreLocked(STORAGE_KEY)) return refuse();
  // A staged Zotero update copies the live object. Its base is still that
  // exact live snapshot. Detached, older views never inherit the latest id.
  const base = snapshots.get(!snapshots.has(state) && publishAfterSave && cachedSuiteState
    && cachedSuiteState.knowledgeRevision === state.knowledgeRevision ? cachedSuiteState : state);
  if (base !== undefined ? base !== raw : knowledgeRevision() !== state.knowledgeRevision) {
    reportLocalStoreProblem('The knowledge suite changed in another window. Copy any pending edits and reopen the view.');
    return refuse();
  }
  let saved: string;
  try {
    reconcileCramQueue(state.anki);
    // A live note writes on every keystroke. Serialize it only once.
    const unchanged = !transaction && raw !== null && JSON.stringify(state) === raw;
    if (rejected.has(state) && !unchanged) {
      reportLocalStoreProblem('A previous edit did not save. Reopen this view before making another change.');
      return false;
    }
    if (unchanged) {
      saved = raw;
      rejected.delete(state);
    } else {
      const revision = newId('knowledge');
      const receipt = transaction ? undefined : state.knowledgeReceipt ?? state.knowledgeRevision ?? '';
      saved = JSON.stringify({ ...state, knowledgeRevision: revision, knowledgeReceipt: receipt });
      // A large import may take long enough for another window to save while
      // serializing the payload. Refuse that stale write at the last moment.
      if (readLocal(STORAGE_KEY, undefined, 'the knowledge suite') !== raw) {
        reportLocalStoreProblem('The knowledge suite changed before the save finished. Reopen the view and retry.');
        return refuse();
      }
      if (!saveLocal(STORAGE_KEY, saved, 'the Obsidian, Notion and Anki data')) return refuse();
      state.knowledgeRevision = revision;
      if (receipt === undefined) delete state.knowledgeReceipt;
      else state.knowledgeReceipt = receipt;
    }
  } catch (error) {
    reportLocalStoreProblem(`Could not save the knowledge suite. ${String(error)}`);
    return refuse();
  }
  if (transaction) transaction.saved = true;
  snapshots.set(state, saved);
  displayed.delete(state);
  cachedSuiteState = publishToBoardEditor(transaction?.editor, state);
  return true;
}

// An insertion from another pane can change the active note while this pane is
// still typing. Commit just the edited fields by id, never a whole old snapshot.
interface NoteEditor {
  view: PersistedKnowledgeSuitesState;
  visible: VaultNote;
  /** The fields as last displayed or acknowledged in this specific editor. */
  base: string;
  yaml: boolean;
}
interface NoteEdit {
  editor: NoteEditor;
  draft: VaultNote;
  text: string;
  status: 'saving' | 'conflict' | 'unsaved';
}

const edits = new Map<string, NoteEdit>();
let showRecovery: (() => void) | undefined;

export function watchNoteRecovery(refresh: () => void): void {
  showRecovery = refresh;
  refresh();
}

export function failedNoteEdits(): Readonly<NoteEdit>[] {
  return Array.from(edits.values()).filter((edit) => edit.status !== 'saving');
}

function editableValue(note: VaultNote, yaml: boolean): string {
  return JSON.stringify([note.body, note.captured, note.bindings, note.citationLibraryId,
    note.citationSource, note.capturedPapers, note.frontmatter.docId, ...(yaml ? [note.title, note.frontmatter] : [])]);
}

/** A remount must inherit the in-flight text and its original comparison base.
 * Never infer the displayed text from a mutable note after the user starts typing. */
export function openNoteEditor(view: PersistedKnowledgeSuitesState, visible: VaultNote, yaml: boolean) {
  const pending = edits.get(visible.id);
  const editor = pending?.editor ?? { view, visible, yaml, base: editableValue(visible, yaml) };
  editor.view = view;
  editor.visible = visible;
  return { editor, pending };
}

export function hasPendingNote(id: string): boolean {
  return edits.has(id);
}

export function displayedNote(note: VaultNote): VaultNote {
  return edits.get(note.id)?.draft ?? note;
}

export function saveLiveNote(
  view: PersistedKnowledgeSuitesState, visible: VaultNote, draft: VaultNote, text: string, yaml: boolean,
  editor = openNoteEditor(view, visible, yaml).editor,
): Promise<boolean> {
  const previous = edits.get(visible.id);
  if (previous && previous.editor !== editor) {
    reportLocalStoreProblem('Another editor has an unsaved draft of this note. Resolve it before continuing.');
    return Promise.resolve(false);
  }
  const edit: NoteEdit = { editor, draft, text, status: 'saving' };
  edits.set(visible.id, edit);
  updateCloseGuard();
  if (previous && previous.status !== 'saving') showRecovery?.();
  return commitNoteEdit(edit, false);
}

export function retryNoteEdit(id: string, asCopy: boolean): Promise<boolean> {
  const edit = edits.get(id);
  if (!edit || edit.status === 'saving') return Promise.resolve(false);
  edit.status = 'saving';
  showRecovery?.();
  return commitNoteEdit(edit, asCopy);
}

async function commitNoteEdit(edit: NoteEdit, asCopy: boolean): Promise<boolean> {
  const { draft, editor } = edit;
  const id = editor.visible.id;
  const result = await withKnowledgeWrite<'saved' | 'conflict' | 'unsaved'>(() => {
    if (edits.get(id) !== edit) return 'unsaved'; // a later input superseded this queued keystroke
    const { visible, view, yaml, base } = editor;
    const latest = loadSuiteState();
    const sameView = snapshots.get(latest) === snapshots.get(view) && !rejected.has(view);
    const target = latest.obsidian.notes.find((n) => n.id === id);
    if (asCopy) {
      const copy = { ...draft, id: newId('note'), title: `${draft.title} (recovered)`, createdAt: new Date().toISOString() };
      delete copy.nativeId;
      delete copy.importHash;
      if (copy.citationSource === 'literature') {
        // Keep a readable snapshot without creating a second automatic sync target.
        copy.citationSource = 'snapshot';
        copy.capturedPapers = copy.citationLibraryId && copy.frontmatter.docId
          ? [{ libraryId: copy.citationLibraryId, docId: copy.frontmatter.docId, citekey: copy.frontmatter.citekey }] : [];
        delete copy.literatureSource;
      }
      latest.obsidian.notes.unshift(copy);
      latest.obsidian.activeNoteId = copy.id;
    } else {
      if (!target || editableValue(target, yaml) !== base) return 'conflict';
      target.body = draft.body;
      target.captured = draft.captured;
      target.bindings = draft.bindings;
      target.updatedAt = draft.updatedAt;
      if (yaml) {
        target.title = draft.title;
        target.frontmatter = draft.frontmatter;
      }
    }
    if (!saveSuiteState(latest)) return 'unsaved';
    // Publish synchronously, before the next keystroke can compare its base.
    edits.delete(id);
    updateCloseGuard();
    if (!asCopy) {
      Object.assign(visible, target);
      editor.base = editableValue(visible, yaml);
      if (sameView) {
        // Keep existing handlers attached to the editor and its vault. Adopt
        // the complete confirmed state, never just one note and a newer id.
        const vault = view.obsidian;
        Object.assign(vault, latest.obsidian, {
          notes: latest.obsidian.notes.map((note) => note.id === id ? visible : note),
        });
        Object.assign(view, latest, { obsidian: vault });
        if (latest.knowledgeReceipt === undefined) delete view.knowledgeReceipt;
        snapshots.set(view, snapshots.get(latest)!);
        displayed.delete(view);
      }
    }
    return 'saved';
  }, 'unsaved');
  if (result !== 'saved' && edits.get(id) === edit) {
    edit.status = result;
    showRecovery?.();
  }
  return result === 'saved';
}

// The drawer, table and note header can outlive a remote refresh. Compare
// against the actual displayed field, separate from the mutable record.
type KnowledgeField = 'title' | 'memo';
type Property = Pick<DbPropertyDef, 'id' | 'name' | 'type'>;
interface FieldEditor {
  key: string;
  /** Null identifies a vault note. A database id identifies a board row. */
  dbId: string | null;
  recordId: string;
  field: KnowledgeField | 'cell';
  property?: Property;
  /** Preserve typed distinctions (empty, zero, false and arrays) across refreshes. */
  version?: string;
  base: string;
}
export interface FieldEdit {
  editor: FieldEditor;
  text: string;
  reviewed?: string;
  reviewedVersion?: string;
  blocked?: string;
  status: 'editing' | 'saving' | 'conflict' | 'unsaved' | 'removed' | 'blocked';
}
type FieldChoice = 'retry' | 'mine' | 'saved' | 'both' | 'discard';
const fieldEdits = new Map<string, FieldEdit>();
let showFieldRecovery: (() => void) | undefined;

export function openFieldEditor(dbId: string | null, recordId: string, field: KnowledgeField, displayed: string) {
  const key = JSON.stringify([dbId, recordId, field]);
  const pending = fieldEdits.get(key);
  const editor = pending?.editor ?? { key, dbId, recordId, field, base: displayed };
  return { editor, text: pending?.text ?? displayed };
}

function cellText(value: DbCellValue): string {
  return Array.isArray(value) ? value.join(', ') : String(value ?? '');
}

function cellValue(property: Property, text: string): DbCellValue {
  if (property.type === 'tags') return text.split(',').map((tag) => tag.trim()).filter(Boolean);
  if (property.type === 'checkbox') return text === 'true';
  if (property.type === 'number' || property.type === 'rating') return Number(text);
  return text;
}

/** Capture once from the rendered database. The live database and row are
 * mutable while focused, so neither can act as the user's comparison base. */
export function openBoardCellEditor(db: ResearchDatabase, row: ResearchDatabase['rows'][number], propertyId: string) {
  const recordId = row.id;
  const key = JSON.stringify([db.id, recordId, 'cell', propertyId]);
  const pending = fieldEdits.get(key);
  if (pending) return { editor: pending.editor, draft: pending.text };
  const prop = db.properties.find((item) => item.id === propertyId);
  if (!prop) return;
  const value = row.cells[propertyId] ?? null;
  const editor: FieldEditor = {
    key, dbId: db.id, recordId, field: 'cell',
    property: { id: prop.id, type: prop.type, name: prop.name },
    base: cellText(value), version: JSON.stringify(value),
  };
  return { editor, draft: undefined };
}

export function canCombineField(editor: FieldEditor): boolean {
  return !editor.property || editor.property.type === 'text' || editor.property.type === 'tags';
}

export function bindKnowledgeField(
  input: HTMLInputElement | HTMLTextAreaElement, dbId: string | null, recordId: string, field: KnowledgeField,
): void {
  const { editor, text } = openFieldEditor(dbId, recordId, field, input.value);
  input.value = text;
  let draft: FieldEdit | undefined;
  input.addEventListener('input', () => {
    draft = stageFieldEdit(editor, input.value);
  });
  const save = () => {
    const value = dbId === null ? input.value.trim() : input.value;
    const edit = draft?.text === value ? draft : stageFieldEdit(editor, value);
    draft = undefined;
    void commitFieldEdit(edit);
  };
  input.addEventListener('change', save);
  input.addEventListener('blur', () => { if (draft) save(); });
}

export function stageFieldEdit(editor: FieldEditor, text: string): FieldEdit {
  const pending: FieldEdit = { editor, text, status: 'editing' };
  fieldEdits.set(editor.key, pending);
  updateCloseGuard();
  showFieldRecovery?.();
  return pending;
}

export function watchFieldRecovery(refresh: () => void): void {
  // A workspace rebuild can detach a focused field without sending change or
  // blur. Keep that exact input available to retry from the replacement view.
  for (const edit of fieldEdits.values()) {
    if (edit.status === 'editing') edit.status = 'unsaved';
  }
  showFieldRecovery = refresh;
  refresh();
}

export function failedFieldEdits(): Readonly<FieldEdit>[] {
  return Array.from(fieldEdits.values()).filter((edit) => edit.status !== 'saving' && edit.status !== 'editing');
}

export function hasPendingBoardEdit(dbId: string, rowId: string): boolean {
  return hasStepDraft(dbId, rowId)
    || Array.from(fieldEdits.values()).some(({ editor }) => editor.dbId === dbId && editor.recordId === rowId);
}

export async function commitFieldEdit(edit: FieldEdit, choice: FieldChoice = 'retry'): Promise<boolean> {
  const { editor, text, reviewed } = edit;
  const { key, dbId, recordId, field } = editor;
  if (fieldEdits.get(key) !== edit || edit.status === 'saving') return false;
  if (choice === 'discard') {
    if (edit.status !== 'removed' && edit.status !== 'blocked') return false;
    fieldEdits.delete(key);
    updateCloseGuard();
    showFieldRecovery?.();
    refreshActiveMountUnlessEditing();
    return true;
  }
  if (choice !== 'retry' && reviewed === undefined) return false;
  if (choice === 'both' && !canCombineField(editor)) return false;
  const expected = choice === 'retry' ? editor.version ?? editor.base : edit.reviewedVersion ?? reviewed;
  edit.blocked = undefined;
  edit.status = 'saving';
  showFieldRecovery?.();
  const result = await withKnowledgeWrite<'saved' | 'conflict' | 'unsaved' | 'removed' | 'blocked'>(() => {
    if (fieldEdits.get(key) !== edit) return 'unsaved';
    const state = loadSuiteState();
    const note = dbId === null ? state.obsidian.notes.find((item) => item.id === recordId) : undefined;
    const db = dbId !== null ? state.notion.databases.find((item) => item.id === dbId) : undefined;
    const row = db?.rows.find((item) => item.id === recordId);
    if (!row && !note) return 'removed';
    const property = editor.property;
    if (property && !db?.properties.some((p) => p.id === property.id && p.type === property.type)) return 'removed';
    const raw = property ? row?.cells[property.id] ?? null : null;
    const current = property ? cellText(raw)
      : note ? note.title : field === 'title' ? String(row?.cells.title ?? '') : row?.notesMd ?? '';
    const version = property ? JSON.stringify(raw) : current;
    const sameDraft = property ? version === JSON.stringify(cellValue(property, text)) : current === text;
    // A third edit while comparing two versions requires another review.
    if (version !== expected && !(choice === 'retry' && sameDraft)) {
      edit.reviewed = current;
      edit.reviewedVersion = version;
      return 'conflict';
    }
    const desired = choice === 'saved' ? current : choice === 'both'
      ? [current, text].filter(Boolean).join(property?.type === 'tags' ? ', ' : field === 'memo' ? '\n\n' : ' · ') : text;
    let value = property && choice !== 'saved' ? cellValue(property, desired) : raw;
    if (choice === 'both' && Array.isArray(value)) value = [...new Set(value)];
    if (typeof value === 'number' && !Number.isFinite(value)) {
      edit.blocked = 'Enter a valid number.';
      return 'blocked';
    }
    if (property ? version !== JSON.stringify(value) : current !== desired) {
      if (note) {
        note.title = desired || 'Untitled note';
        note.updatedAt = new Date().toISOString();
      } else if (property && row && db) {
        if (typeof value === 'string' && db.wipLimits?.[property.id]) {
          const limit = wipBlocks(db, property.id, value, row.id);
          if (limit.blocked && limit.limit !== undefined) {
            edit.blocked = wipBlockedMessage(value, limit.limit);
            return 'blocked';
          }
        }
        row.cells[property.id] = value;
      } else if (row) {
        if (field === 'title') row.cells.title = desired;
        else row.notesMd = desired;
      }
      if (!saveSuiteState(state)) return 'unsaved';
    }
    editor.base = property ? cellText(value) : note?.title ?? desired;
    if (property) editor.version = JSON.stringify(value);
    fieldEdits.delete(key);
    updateCloseGuard();
    return 'saved';
  }, 'unsaved');
  if (result !== 'saved' && fieldEdits.get(key) === edit) edit.status = result;
  showFieldRecovery?.();
  if (result === 'saved') {
    // 'Use saved' may not write anything, but must still paint the value just reviewed.
    if (choice === 'saved') invalidateKnowledgeSuiteCache();
    refreshActiveMountUnlessEditing();
  }
  return result === 'saved';
}

// Another window (a popped-out pane) saved the suites: drop the cache so this window does not
// write its older copy back over that change.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeunload', (ev) => {
    if (edits.size === 0 && fieldEdits.size === 0 && !pendingChanges) return;
    ev.preventDefault();
    ev.returnValue = true;
  });
  window.addEventListener('storage', (ev) => {
    if (ev.key !== STORAGE_KEY) return;
    const editor = activeBoardEditor();
    const updated = editor && readSuiteState();
    cachedSuiteState = updated ? publishToBoardEditor(editor, updated) : null;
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

/** After Enter, an acknowledged addition leaves an empty input focused.
 * Show the new item immediately without interrupting a newer draft. */
export function refreshAfterEntry(input: HTMLInputElement): void {
  if (document.activeElement !== input || input.value) return refreshActiveMountUnlessEditing();
  clearDeferred();
  refreshActiveMountIfConnected();
  document.getElementById(input.id)?.focus({ preventScroll: true });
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

// The board drawer holds references to the displayed database and row until
// blur. Keep those objects live across a successful transfer or a remote save.
function activeBoardEditor(): PersistedKnowledgeSuitesState | undefined {
  if (cachedSuiteState?.activeSubSuite !== 'notion' || !activeMount?.container.isConnected) return;
  if (isEditingInside(activeMount.container)) return cachedSuiteState;
}

function publishToBoardEditor(
  editor: PersistedKnowledgeSuitesState | undefined, next: PersistedKnowledgeSuitesState,
): PersistedKnowledgeSuitesState {
  if (!editor || editor === next) return next;
  const live = editor.notion;
  const byId = new Map(live.databases.map((db) => [db.id, db]));
  const databases = next.notion.databases.map((db) => {
    const matching = byId.get(db.id);
    if (!matching) return db;
    mergeDatabaseInPlace(matching, db);
    byId.delete(db.id);
    return matching;
  });
  // A drawer for a removed row uses the old rows array to detect the deletion.
  for (const removed of byId.values()) removed.rows.length = 0;
  Object.assign(live, next.notion, { databases });
  if (!next.notion.pendingHomeRows) delete live.pendingHomeRows;
  if (next.knowledgeReceipt === undefined) delete editor.knowledgeReceipt;
  snapshots.set(editor, snapshots.get(next)!);
  displayed.delete(editor);
  return Object.assign(editor, next, { notion: live });
}

export function refreshActiveMountUnlessEditing(): void {
  const mount = activeMount;
  if (!mount || !mount.container.isConnected) return;
  const container = mount.container;
  // A completed background save can run between pressing Study and
  // releasing the button. Replacing its node there cancels the click.
  // The navigation itself renders the current saved cards.
  if (isEditingInside(container) || container.querySelector('[data-ank-view]:active')) {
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
