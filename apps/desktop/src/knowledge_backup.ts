// A backup always reads the latest confirmed record under the writer used by
// Home and Knowledge. The displayed editor may be several revisions behind.
import { html, setHtml } from './html_util';
import { createDefaultState } from './knowledge_seed';
import { parseKnowledgeSnapshot } from './knowledge_snapshot';
import { invalidateKnowledgeSuiteCache } from './knowledge_state';
import { KNOWLEDGE_KEY, withHomeKnowledgeWrite } from './knowledge_store_lock';
import type { KnowledgeSuiteCtx, PersistedKnowledgeSuitesState } from './knowledge_types';
import { todayIsoDate, triggerTextDownload } from './knowledge_util';
import { isLocalStoreLocked, localKeysWithPrefix, readLocal, removeLocal, saveLocal } from './local_store';
import { newId } from './new_id';
import { openStudioModal } from './ui_modal';

export const BEFORE_RESTORE = 'folio_knowledge_before_restore_v1';
const subject = 'Knowledge backup';
const copyName = 'the local copy from before the last Knowledge restore';

interface Snapshot {
  raw: string | null;
  state: PersistedKnowledgeSuitesState;
}

function readSnapshot(): Snapshot {
  const raw = readLocal(KNOWLEDGE_KEY, undefined, subject);
  if (isLocalStoreLocked(KNOWLEDGE_KEY)) throw new Error('Could not read the saved Knowledge data.');
  return { raw, state: raw === null ? createDefaultState() : parseKnowledgeSnapshot(raw) };
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : 'Check local storage and retry.';
}

interface Failed { error: string }
const unavailable = { error: 'Could not open Knowledge safely. Check local storage and retry.' };

export function confirmedKnowledge(): Promise<Snapshot | Failed> {
  return withHomeKnowledgeWrite<Snapshot | Failed>(() => {
    try { return readSnapshot(); }
    catch (error) { return { error: describe(error) }; }
  }, unavailable);
}

interface Review {
  current: Snapshot;
  previous: string | null;
  incoming: string;
  replacement: PersistedKnowledgeSuitesState;
  fromRecovery: boolean;
}

/** No file argument means the last pre-restore copy on this device. */
export function reviewKnowledgeRestore(file?: string): Promise<Review | Failed> {
  return withHomeKnowledgeWrite<Review | Failed>(() => {
    try {
      const previous = readLocal(BEFORE_RESTORE, undefined, copyName);
      if (isLocalStoreLocked(BEFORE_RESTORE)) return unavailable;
      const incoming = file ?? previous;
      if (incoming === null) return { error: 'There is no saved copy from before the last restore.' };
      const replacement = parseKnowledgeSnapshot(incoming);
      return { current: readSnapshot(), previous, incoming, replacement, fromRecovery: file === undefined };
    } catch (error) { return { error: describe(error) }; }
  }, unavailable);
}

type Result = 'changed' | 'copy-failed' | 'failed' | 'saved';

/** Recheck the actual bytes as well as their revision. Some legacy writers
 * have no revision. Even the recovery slot is part of the reviewed decision. */
export function replaceKnowledge(review: Review): Promise<Result> {
  return withHomeKnowledgeWrite<Result>(() => {
    const current = () => readLocal(KNOWLEDGE_KEY, undefined, subject);
    const previous = () => readLocal(BEFORE_RESTORE, undefined, copyName);
    const locked = () => isLocalStoreLocked(KNOWLEDGE_KEY) || isLocalStoreLocked(BEFORE_RESTORE);
    if (current() !== review.current.raw || previous() !== review.previous || locked()) return 'changed';
    let before: Snapshot;
    let replacement: PersistedKnowledgeSuitesState;
    try {
      before = readSnapshot();
      replacement = parseKnowledgeSnapshot(review.incoming);
    } catch { return 'failed'; }
    if (before.raw !== review.current.raw) return 'changed';
    replacement.knowledgeRevision = newId('knowledge');
    delete replacement.knowledgeReceipt;
    const after = JSON.stringify(replacement);
    const copy = before.raw ?? JSON.stringify(before.state);
    if (current() !== before.raw || previous() !== review.previous || locked()) return 'changed';
    if (!saveLocal(BEFORE_RESTORE, copy, copyName) || previous() !== copy || locked()) return 'copy-failed';
    const rollback = () => {
      if (previous() !== copy || locked()) return;
      if (review.previous === null) removeLocal(BEFORE_RESTORE, copyName);
      else saveLocal(BEFORE_RESTORE, review.previous, copyName);
    };
    if (current() !== before.raw || locked()) {
      rollback();
      return 'changed';
    }
    if (!saveLocal(KNOWLEDGE_KEY, after, 'the restored Knowledge backup')) {
      rollback();
      return 'failed';
    }
    invalidateKnowledgeSuiteCache();
    return 'saved';
  }, 'failed');
}

function counts(state: PersistedKnowledgeSuitesState) {
  const boards = state.notion.databases;
  const rows = boards.flatMap((db) => db.rows);
  return [
    ['Notes', state.obsidian.notes.length], ['Canvases', state.obsidian.canvases.length],
    ['Boards', boards.length], ['Rows', rows.length],
    ['Checklist steps', rows.reduce((sum, row) => sum + row.checklist.length, 0)],
    ['Decks', state.anki.decks.length], ['Cards', state.anki.cards.length],
  ] as const;
}

function download(raw: string, previous = false): void {
  triggerTextDownload(`folio-knowledge-suites-${previous ? 'before-restore' : 'backup'}-${todayIsoDate()}.json`,
    raw, 'application/json');
}

async function reviewFile(ctx: KnowledgeSuiteCtx, rerender: () => void, file?: string): Promise<void> {
  const result = await reviewKnowledgeRestore(file);
  if ('error' in result) return ctx.onToast(`Cannot restore Knowledge. ${result.error}`);
  let review = result;
  let busy = false;
  let warning = '';
  openStudioModal({
    id: 'fks-restore-review', title: 'Review Knowledge restore', width: '510px', canClose: () => !busy,
    render: (body, dialog) => {
      const before = counts(review.current.state);
      const after = counts(review.replacement);
      setHtml(body, html`
        <p role="alert" data-review-warning ${!warning && html`hidden`}>${warning}</p>
        <p>Replace all saved Knowledge data with ${review.fromRecovery ? 'the copy from before the last restore' : 'this file'}?
          The counts include saved work only. Unsaved drafts stay in this window.</p>
        <table aria-label="Replacement counts"><thead><tr><th>Content</th><th>Saved now</th><th>After restore</th></tr></thead>
          <tbody>${before.map(([name, total], i) => html`<tr><th scope="row">${name}</th><td>${total}</td><td>${after[i][1]}</td></tr>`)}</tbody>
        </table>
        <p>Folio will keep one copy of your current data on this device. Use “Before last restore” in Knowledge to recover it.</p>
        ${review.previous !== null && html`<p>This replaces the existing recovery copy.
          <button class="aug-small-btn" data-save-previous>Download existing copy</button></p>`}
        <button class="aug-small-btn" data-restore-cancel>Cancel</button>
        <button class="aug-small-btn primary" data-restore-confirm>Replace saved Knowledge</button>`);
      body.querySelector('[data-save-previous]')?.addEventListener('click', () => download(review.previous!, true));
      body.querySelector('[data-restore-cancel]')?.addEventListener('click', dialog.close);
      const confirm = body.querySelector<HTMLButtonElement>('[data-restore-confirm]')!;
      confirm.addEventListener('click', async () => {
        if (busy) return;
        busy = true;
        confirm.disabled = true;
        const status = await replaceKnowledge(review);
        if (status === 'saved') {
          busy = false;
          dialog.close();
          ctx.onMutateSrsCards?.([...review.replacement.anki.cards]);
          ctx.onToast('Restored Knowledge. A copy of your previous data is available on this device.');
          rerender();
          return;
        }
        if (status === 'changed') {
          const latest = await reviewKnowledgeRestore(file);
          if ('error' in latest) {
            busy = false;
            dialog.close();
            return ctx.onToast(`Restore stopped. ${latest.error}`);
          }
          review = latest;
          warning = 'Knowledge changed since your last review. Check the latest counts before replacing anything.';
        } else {
          warning = status === 'copy-failed'
            ? 'Could not save a recovery copy. Free space on this device and retry. Saved Knowledge is unchanged.'
            : 'Restore failed. Check local storage and retry. Saved Knowledge is unchanged.';
        }
        busy = false;
        dialog.rerender();
        body.querySelector<HTMLElement>('[data-restore-cancel]')?.focus();
      });
    },
  });
}

export function bindKnowledgeBackup(container: HTMLElement, ctx: KnowledgeSuiteCtx, rerender: () => void): void {
  container.querySelector('#fks-backup-export')?.addEventListener('click', async () => {
    const result = await confirmedKnowledge();
    if ('error' in result) return ctx.onToast(`Cannot export Knowledge. ${result.error}`);
    try {
      download(JSON.stringify(result.state, null, 2));
      ctx.onToast('Started a Knowledge backup download with the latest saved data.');
    } catch (error) { ctx.onToast(`Could not download the Knowledge backup. ${describe(error)}`); }
  });
  const recover = container.querySelector<HTMLButtonElement>('#fks-backup-recover')!;
  recover.hidden = !localKeysWithPrefix(BEFORE_RESTORE).includes(BEFORE_RESTORE);
  recover.addEventListener('click', () => void reviewFile(ctx, rerender));
  container.querySelector('#fks-backup-restore')?.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      try { await reviewFile(ctx, rerender, await file.text()); }
      catch (error) { ctx.onToast(`Could not read this backup. ${describe(error)}`); }
    });
    input.click();
  });
}
