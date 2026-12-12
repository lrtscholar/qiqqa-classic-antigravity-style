// Note and memo editors can outlive the record they originally displayed.
// Keep their exact input and comparison base across a deferred save or remount.
import { html, setHtml } from './html_util';
import { notePaperScope } from './knowledge_md_frontmatter';
import { applyRawYamlFrontmatterToNote } from './knowledge_markdown';
import { acknowledgeField, commitSuiteState, refreshActiveMountUnlessEditing, withKnowledgeWrite } from './knowledge_state';
import type { PersistedKnowledgeSuitesState as Suite, VaultNote } from './knowledge_types';
import { nativeSaveWarning } from './native_close';
import { newId } from './new_id';

type Field = { id: string; kind: 'body' | 'yaml' | 'title' } | { id: string; dbId: string; kind: 'memo' | 'rowTitle' };
interface Editor {
  field: Field;
  key: string;
  view: Suite;
  before: string | undefined;
}
interface Draft {
  editor: Editor;
  text: string;
  status: 'saving' | 'unsaved' | 'conflict';
}

const drafts = new Map<string, Draft>();
let recovery: HTMLElement | null = null;
const closeGuard = nativeSaveWarning('Review unsaved writing in Knowledge before closing.', () => drafts.size > 0);
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeunload', (event) => {
    if (!drafts.size) return;
    event.preventDefault();
    event.returnValue = true;
  });
}

function note(state: Suite, field: Field) {
  const notes = state.obsidian.notes.filter((item) => item.id === field.id);
  if (notes.length === 1) return notes[0];
}

function row(state: Suite, field: Field) {
  if (!('dbId' in field)) return;
  const dbs = state.notion.databases.filter((item) => item.id === field.dbId);
  if (dbs.length !== 1) return;
  const rows = dbs[0].rows.filter((item) => item.id === field.id);
  if (rows.length === 1) return rows[0];
}

/** Compare the actual fields in the editor. An unrelated pin or tag change
 * must survive, while the YAML editor also owns the title and frontmatter. */
function read(state: Suite, field: Field): string | undefined {
  if ('dbId' in field) {
    const item = row(state, field);
    if (item) return field.kind === 'memo' ? item.notesMd : String(item.cells.title ?? '');
    return;
  }
  const item = note(state, field);
  if (!item) return;
  const value = field.kind === 'yaml' ? [item.body, item.title, item.frontmatter]
    : field.kind === 'title' ? item.title : item.body;
  return JSON.stringify([value, item.frontmatter?.docId, notePaperScope(item)]);
}

function changeNote(item: VaultNote, field: Field, text: string, now: string): void {
  if (field.kind === 'yaml') applyRawYamlFrontmatterToNote(item, text);
  else if (field.kind === 'title') item.title = text.trim() || 'Untitled note';
  else item.body = text;
  item.updatedAt = now;
}

function apply(state: Suite, field: Field, text: string, now: string): void {
  if ('dbId' in field) {
    const target = row(state, field);
    if (!target) return;
    if (field.kind === 'memo') target.notesMd = text;
    else target.cells.title = text;
    return;
  }
  const target = note(state, field);
  if (target) changeNote(target, field, text, now);
}

/** The old record can be deleted or belong to a different source. A recovered
 * draft is a new, unlinked note and never silently recreates that record. */
function addCopy(state: Suite, draft: Draft, now: string): void {
  const folder = '00 Inbox / Fleeting';
  const id = newId('note');
  state.obsidian.notes.unshift({
    id, title: 'Recovered ' + ('dbId' in draft.editor.field ? 'row text' : 'note'), folder,
    body: draft.text, pinned: false, createdAt: now, updatedAt: now,
    // A recovery copy may outlive its source. Never infer an owner from the text.
    citationSource: 'snapshot', capturedPapers: [],
    frontmatter: { tags: [], aliases: [], status: 'seedling', citekey: '' },
  });
  if (!state.obsidian.folders.includes(folder)) state.obsidian.folders.push(folder);
  state.obsidian.activeNoteId = id;
  state.activeSubSuite = 'obsidian';
}

async function commit(draft: Draft, asCopy = false): Promise<void> {
  const { editor, text } = draft;
  const { field, key } = editor;
  if (drafts.get(key) !== draft) return;
  draft.status = 'saving';
  const failure = await withKnowledgeWrite<'conflict' | 'unsaved' | null>((state) => {
    // Newer input supersedes a queued keystroke. Do not advance its base on failure.
    if (drafts.get(key) !== draft) return null;
    const now = new Date().toISOString();
    if (asCopy) addCopy(state, draft, now);
    else {
      const current = read(state, field);
      if (current === undefined || current !== editor.before) return 'conflict';
      apply(state, field, text, now);
    }
    if (!commitSuiteState(state)) return 'unsaved';
    drafts.delete(key);
    closeGuard();
    if (!asCopy) {
      editor.before = read(state, field);
      acknowledgeField(editor.view, (target) => apply(target, field, text, now));
    }
    return null;
  }, 'unsaved');
  if (failure && drafts.get(key) === draft) draft.status = failure;
  if (failure || !recovery?.hidden) renderRecovery();
  if (asCopy && !drafts.has(key)) refreshActiveMountUnlessEditing();
}

export function hasPendingBoardEdit(dbId: string, rowId: string): boolean {
  return ['rowTitle', 'memo'].some((kind) => drafts.has(JSON.stringify([dbId, rowId, kind])));
}

export function bindKnowledgeText(
  input: HTMLInputElement | HTMLTextAreaElement, view: Suite, field: Field, preview?: (body: string) => void,
): void {
  const key = JSON.stringify(['dbId' in field ? field.dbId : null, field.id, field.kind]);
  const previous = drafts.get(key);
  const editor = previous?.editor ?? { key, view, field, before: read(view, field) };
  editor.view = view;
  if (previous) input.value = previous.text;
  input.addEventListener('input', () => {
    const draft: Draft = { editor, text: input.value, status: 'saving' };
    drafts.set(key, draft);
    closeGuard();
    void commit(draft);
    if (preview) {
      const target = note(view, field);
      if (!target) return;
      const copy = structuredClone(target);
      changeNote(copy, field, draft.text, new Date().toISOString());
      preview(copy.body);
    }
  });
}

export function mountKnowledgeRecovery(container: HTMLElement): void {
  recovery = container;
  renderRecovery();
}

function renderRecovery(): void {
  if (!recovery?.isConnected) return;
  const failed = Array.from(drafts.values()).filter((item) => item.status !== 'saving');
  recovery.hidden = !failed.length;
  setHtml(recovery, html`${failed.map((draft, index) => html`
    <div class="fks-recover-row">
      <span>${draft.status === 'conflict' ? 'The saved text changed.' : 'Could not save your writing.'}
        This draft is only in this window. A new note keeps the text without paper links.</span>
      <textarea readonly rows="2" data-draft="${index}" aria-label="Unsaved draft"></textarea>
      <button type="button" class="fks-btn" data-retry-draft="${index}">Retry save</button>
      <button type="button" class="fks-btn" data-recover-draft="${index}">Save as new note</button>
    </div>`)}`);
  failed.forEach((draft, index) => {
    const text = recovery?.querySelector<HTMLTextAreaElement>(`[data-draft="${index}"]`);
    if (text) text.value = draft.text;
    const trySave = (copy: boolean) => {
      void commit(draft, copy);
      renderRecovery();
    };
    recovery?.querySelector(`[data-retry-draft="${index}"]`)?.addEventListener('click', () => trySave(false));
    recovery?.querySelector(`[data-recover-draft="${index}"]`)?.addEventListener('click', () => trySave(true));
  });
}
