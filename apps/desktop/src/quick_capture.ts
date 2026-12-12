// Global quick-capture scratchpad modal (Alt+N).

import type { DocRecord } from './bridge';
import { copyTextReporting } from './copy_text';
import { localYmd } from './date_local';
import { captureBoardOptions, pendingBoardTasks, saveScratchBoard, scratchBoardId, STARTER_BOARD } from './focus_board';
import { KNOWLEDGE_KEY } from './knowledge_store_lock';
import { protectDraft } from './focus_draft_guard';
import { readScratchpad, saveScratchpadDraft, withFocusTextLock, type FocusTextWrite } from './focus_productivity';
import { html, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';

interface ScratchpadDraft {
  /** Exact saved text when the user began this edit. Keep it across dismissals and retries. */
  base: string;
  text: string;
}

let pendingDraft: ScratchpadDraft | undefined;
let scratchBoard: { id: string; name: string; text: string } | undefined;
let failedBoard: { id: string; text: string } | undefined;
let notifyEditor: ((result: FocusTextWrite) => void) | undefined;
let sending = false;
interface MissedCredit {
  kind: 'note';
  day: string;
  text: string;
}
interface TaskCredit {
  id: string;
  day: string;
  text: string;
  action: 'added' | 'completed' | 'capture';
}
// Retry the original confirmed transfer, never whatever happens to be in the
// scratchpad later. This also survives closing and reopening the dialog.
const missedCredits = new Set<MissedCredit>();
let refreshActions: (() => void) | undefined;

export type CaptureTaskResult =
  | { status: 'saved' | 'home-failed' | 'home-changed' | 'home-only' | 'board-missing' }
  | { status: 'activity-failed'; taskId: string; day: string }
  | { status: 'board-failed' | 'confirmation-failed' | 'board-changed'; taskId: string; reason?: string };

function setSending(active: boolean): void {
  sending = active;
  refreshActions?.();
}

/** Keep the user's original draft even if a requested conflict resolution cannot be committed. */
function submitDraft(draft: ScratchpadDraft, expected = draft.base, text = draft.text, useSaved = false): void {
  pendingDraft = draft;
  protectDraft('scratchpad', {
    text: draft.text,
    discard: () => { if (pendingDraft === draft) pendingDraft = undefined; },
  });
  const finish = (result: FocusTextWrite) => {
    if (pendingDraft !== draft) return;
    if (result.status === 'saved') {
      if (useSaved) scratchBoard = undefined;
      else if (scratchBoard) {
        const { id } = scratchBoard;
        failedBoard = saveScratchBoard(text, id) ? undefined : { id, text };
      }
      pendingDraft = undefined;
      protectDraft('scratchpad', undefined);
    }
    notifyEditor?.(result);
    refreshActions?.();
  };
  const commit = () => {
    // A later keystroke or an explicit discard supersedes a queued write.
    if (pendingDraft === draft) finish(saveScratchpadDraft(expected, text));
  };
  void withFocusTextLock('quickScratchpad', commit).then((ok) => {
    if (!ok) finish({ status: 'unsaved' });
  });
}

// ============================================================================
// 3. Global Quick-Capture Scratchpad Modal (`Alt+N` from anywhere!)
// ============================================================================

export function openGlobalQuickCaptureModal(opts: {
  docs: DocRecord[];
  onSendToObsidian: (markdown: string) => Promise<boolean>;
  onRecordActivity: (points: 1 | 2, day: string) => Promise<boolean>;
  taskStorageKey: string;
  pendingTaskActivity: () => TaskCredit[];
  retryTaskActivity: (id: string) => Promise<boolean>;
  onAddTodo: (taskText: string, retryId?: string, confirmationOnly?: boolean, boardId?: string) => Promise<CaptureTaskResult>;
  onKeepHomeOnly: (id: string, text: string) => Promise<'saved' | 'changed' | 'failed'>;
  onToast: (msg: string) => void;
}) {
  const existing = document.getElementById('folio-quick-capture-modal');
  if (existing) {
    existing.querySelector<HTMLButtonElement>('[data-close-modal]')?.click();
    return;
  }
  const taskUpdate = (event: StorageEvent) => {
    if (event.key === KNOWLEDGE_KEY || event.key === opts.taskStorageKey || !event.key) {
      refreshBoards();
      refreshActions?.();
    }
  };
  const { root: wrap, close } = openStudioModal({
    id: 'folio-quick-capture-modal',
    title: 'Quick capture · Research scratchpad',
    width: '620px',
    onClose: () => {
      notifyEditor = undefined;
      refreshActions = undefined;
      window.removeEventListener('storage', taskUpdate);
    },
    render: (body) => setHtml(body, html`
      <div class="ff-scratchpad">
        <div class="ff-scratch-row">
          <span>Capture an idea, equation or <code>@citekey</code> note.</span>
          <select id="qcm-insert-cite" aria-label="Insert citekey">
            <option value="">+ Insert @citekey…</option>
            ${opts.docs.map((d) => html`
              <option value="@${d.citekey}">@${d.citekey} — ${d.title.slice(0, 32)}</option>`)}
          </select>
        </div>
        <textarea id="qcm-editor" aria-label="Quick research scratchpad" placeholder="What would you like to follow up?"></textarea>
        <div class="ff-scratch-row">
          <label for="qcm-board">Task board</label>
          <select id="qcm-board" aria-describedby="qcm-board-note"></select>
          <span id="qcm-board-note" role="status"></span>
          <button class="aug-small-btn" id="qcm-board-retry" hidden>Retry board selection</button>
        </div>
        <div id="qcm-result" role="status" hidden></div>
        <div id="qcm-transfer" hidden>
          <button class="aug-small-btn" id="qcm-keep-home">Keep Home only</button>
          Leave the board unchanged and pause sync for this task.
        </div>
        <div id="qcm-credits" hidden></div>
        <div class="ff-scratch-row">
          <span id="qcm-wc"></span>
          <div class="ff-scratch-row">
            <button class="aug-small-btn" id="qcm-to-todo" title="Use the selection or first line as a task">Add to Home and board</button>
            <button class="aug-small-btn primary" id="qcm-to-obsidian">Send to Obsidian vault</button>
            <button class="aug-small-btn" id="qcm-copy">Copy</button>
            <button class="aug-small-btn" id="qcm-done">Done</button>
          </div>
        </div>
      </div>
    `),
  });
  const closeButton = wrap.querySelector<HTMLButtonElement>('[data-close-modal]')!;
  closeButton.id = 'qcm-close';
  closeButton.setAttribute('aria-label', 'Close quick capture');

  const ed = wrap.querySelector<HTMLTextAreaElement>('#qcm-editor')!;
  const stored = readScratchpad();
  let base = pendingDraft?.base ?? stored ?? '';
  let reviewed: string | undefined;
  ed.value = pendingDraft?.text ?? base;
  const recovery = document.createElement('div');
  recovery.setAttribute('role', 'status');
  setHtml(recovery, html`<span>Not saved. Retry or copy this draft before closing this window.</span>
    <button type="button" class="aug-small-btn" id="qcm-retry">Retry save</button>`);
  recovery.hidden = pendingDraft === undefined && stored !== null;
  const conflict = document.createElement('div');
  conflict.className = 'ff-draft-conflict';
  conflict.hidden = true;
  setHtml(conflict, html`
    <p role="status">The saved text changed. Your draft is above. Review the other version before saving.</p>
    <label>Saved version<textarea readonly aria-label="Saved version" rows="3"></textarea></label>
    <div>
      <button type="button" class="aug-small-btn" id="qcm-append">Append draft to saved text</button>
      <button type="button" class="aug-small-btn" id="qcm-use-draft">Replace saved text with draft</button>
      <button type="button" class="aug-small-btn" id="qcm-use-saved">Discard draft and load saved text</button>
    </div>`);
  ed.after(recovery, conflict);
  const wc = wrap.querySelector<HTMLElement>('#qcm-wc')!;
  const updateWc = (status = '') => {
    const words = ed.value.trim() ? ed.value.trim().split(/\s+/).length : 0;
    wc.textContent = `${words} word${words === 1 ? '' : 's'}${status ? ` · ${status}` : ''}`;
  };
  const showOtherVersion = (other: string) => {
    reviewed = other;
    conflict.querySelector('textarea')!.value = other;
    conflict.hidden = false;
    recovery.hidden = true;
    updateWc('Draft not saved');
  };
  const adopt = (text: string) => {
    base = text;
    reviewed = undefined;
    if (!scratchBoard) selected = savedTarget(text);
    if (ed.value !== text) {
      ed.value = text;
      resetDestinations();
    }
    recovery.hidden = true;
    conflict.hidden = true;
    updateWc('Saved locally');
  };
  notifyEditor = (result) => {
    const refocus = recovery.contains(document.activeElement) || conflict.contains(document.activeElement);
    if (result.status === 'saved') adopt(result.text);
    else if (result.status === 'conflict') showOtherVersion(result.current);
    else {
      recovery.hidden = false;
      updateWc();
    }
    if (refocus) ed.focus();
  };
  const edit = () => {
    updateWc('Saving');
    submitDraft({ base, text: ed.value });
  };
  const resolve = (append: boolean) => {
    if (reviewed === undefined) return;
    const text = append ? [reviewed, ed.value].filter(Boolean).join('\n\n') : ed.value;
    submitDraft({ base, text: ed.value }, reviewed, text);
  };
  recovery.querySelector('button')!.addEventListener('click', edit);
  conflict.querySelector('#qcm-append')!.addEventListener('click', () => resolve(true));
  conflict.querySelector('#qcm-use-draft')!.addEventListener('click', () => resolve(false));
  conflict.querySelector('#qcm-use-saved')!.addEventListener('click', () => {
    if (reviewed !== undefined) submitDraft({ base, text: ed.value }, reviewed, reviewed, true);
  });
  updateWc();
  if (pendingDraft && stored !== null && stored !== base && stored !== ed.value) showOtherVersion(stored);
  ed.addEventListener('input', edit);

  wrap.querySelector<HTMLSelectElement>('#qcm-insert-cite')?.addEventListener('change', (e) => {
    const sel = e.target as HTMLSelectElement;
    if (!sel.value) return;
    const pos = ed.selectionStart ?? ed.value.length;
    ed.value = `${ed.value.slice(0, pos)} ${sel.value} ${ed.value.slice(pos)}`;
    sel.value = '';
    ed.dispatchEvent(new Event('input', { bubbles: true }));
    ed.focus();
  });

  const feedback = wrap.querySelector<HTMLElement>('#qcm-result')!;
  const report = (message: string) => {
    feedback.textContent = message;
    feedback.hidden = false;
    opts.onToast(message);
  };
  const deliver = async (send: () => Promise<void>) => {
    if (sending) return;
    setSending(true);
    feedback.textContent = 'Saving…';
    feedback.hidden = false;
    try {
      await send();
    } catch (error) {
      report(`Could not confirm the save. Check the destination before retrying. ${String(error)}`);
    } finally {
      setSending(false);
    }
  };
  const toTask = wrap.querySelector<HTMLButtonElement>('#qcm-to-todo')!;
  const toNote = wrap.querySelector<HTMLButtonElement>('#qcm-to-obsidian')!;
  const transfer = wrap.querySelector<HTMLElement>('#qcm-transfer')!;
  const keep = wrap.querySelector<HTMLButtonElement>('#qcm-keep-home')!;
  const retryHost = wrap.querySelector<HTMLElement>('#qcm-credits')!;
  const boardPicker = wrap.querySelector<HTMLSelectElement>('#qcm-board')!;
  const boardNote = wrap.querySelector<HTMLElement>('#qcm-board-note')!;
  const boardRetry = wrap.querySelector<HTMLButtonElement>('#qcm-board-retry')!;
  const initial = captureBoardOptions();
  const savedTarget = (text: string) => {
    const id = scratchBoardId(text);
    return id === undefined ? initial.active : { id, name: '' };
  };
  let selected = scratchBoard?.text === ed.value && ed.value ? scratchBoard : savedTarget(ed.value);
  let boards = initial.boards;
  let pending = pendingBoardTasks();
  const sendLabel = toNote.textContent;
  let tasks: TaskCredit[] = [];
  let retryTask: { line: string; id: string; confirmationOnly: boolean } | undefined;
  let pendingChoice: { line: string; id: string } | undefined;
  const taskCreditFailed = 'Task saved on Home and on the board. Retry activity only to add the missing point.';
  const noteCreditFailed = 'Note saved. Activity could not be recorded. Retry to add the points without sending another note.';
  const taskLine = () => retryTask?.line || ed.value.slice(ed.selectionStart, ed.selectionEnd).trim()
    || ed.value.split('\n').map((l) => l.replace(/^[-*#\s]+/, '').trim()).find(Boolean) || '';

  function refreshBoards() {
    boards = captureBoardOptions().boards;
    pending = pendingBoardTasks();
    setHtml(boardPicker, html`<option value="" disabled>Choose a board…</option>
      ${boards.map((board) => html`<option value="${board.id}">${board.name}</option>`)}`);
  }
  refreshBoards();
  const saveSelection = async () => {
    if (pendingDraft || !selected || !ed.value.trim()) return;
    const id = selected.id;
    const text = ed.value;
    let saved = false;
    await withFocusTextLock('quickScratchpad', () => {
      if (scratchBoard?.id === id && scratchBoard.text === text && readScratchpad() === text) {
        saved = saveScratchBoard(text, id);
      }
    });
    if (scratchBoard?.id !== id || scratchBoard.text !== text) return;
    failedBoard = saved ? undefined : { text, id };
    refreshActions?.();
  };
  boardRetry.addEventListener('click', () => void saveSelection());
  boardPicker.addEventListener('change', () => {
    const board = boards.find((item) => item.id === boardPicker.value);
    if (!board || sending || retryTask) return;
    selected = board;
    feedback.hidden = true;
    updateLabels();
    void saveSelection();
  });

  const updateLabels = () => {
    const credits = Array.from(missedCredits);
    const noteSent = credits.some((c) => c.kind === 'note' && c.text === ed.value.trim());
    const taskSent = tasks.some((c) => c.action === 'capture' && c.text === taskLine());
    toNote.disabled = sending || noteSent;
    keep.disabled = sending;
    const original = [...(pending?.values() ?? [])].find((task) => task.text === taskLine());
    // A durable Home copy can outlive the dialog and this window. Let the
    // user keep it local without first attempting another board write.
    pendingChoice = original && { line: original.text, id: original.id };
    transfer.hidden = !retryTask && !pendingChoice;
    const id = original ? original.quickCaptureBoardId || STARTER_BOARD.id : selected?.id;
    const target = boards.find((board) => board.id === id);
    if (!original && target) selected = target;
    scratchBoard = selected && { ...selected, text: ed.value };
    boardPicker.value = target?.id ?? '';
    boardPicker.disabled = sending || !!retryTask || !!original || !boards.length;
    boardRetry.hidden = !target || !!original || !!retryTask || failedBoard?.id !== id || failedBoard?.text !== ed.value;
    boardRetry.disabled = sending || !!pendingDraft;
    boardNote.textContent = !target
      ? original || retryTask ? 'The original board is unavailable. Keep the task on Home or retry after restoring the board.'
        : boards.length ? 'The selected board is unavailable. Choose another board.' : 'Open Knowledge to check your boards.'
      : original || retryTask ? `Saved on Home · Original board · ${target.name}`
        : boardRetry.hidden ? '' : 'Board choice kept in this window only. Check your saved text and storage.';
    toTask.disabled = sending || taskSent || (!target && !retryTask && !original);
    toNote.textContent = noteSent ? 'Note already saved' : sendLabel;
    toTask.textContent = taskSent ? 'Task already saved'
      : retryTask ? retryTask.confirmationOnly ? 'Retry confirmation' : 'Retry board copy'
        : original ? 'Retry board transfer' : `Add to Home and ${target?.name ?? 'board'}`;
  };
  function resetDestinations() {
    retryTask = undefined;
    feedback.hidden = true;
    updateLabels();
  }
  ed.addEventListener('input', resetDestinations);
  ed.addEventListener('select', updateLabels);
  ed.addEventListener('keyup', updateLabels);
  ed.addEventListener('click', updateLabels);

  refreshActions = () => {
    tasks = opts.pendingTaskActivity();
    updateLabels();
    const credits = [...missedCredits, ...tasks.map((task) => ({ ...task, kind: 'task' as const }))];
    retryHost.hidden = credits.length === 0;
    setHtml(retryHost, html`${credits.map((credit) => {
      const note = credit.kind === 'note';
      const completion = !note && credit.action === 'completed';
      return html`<div class="ff-scratch-row">
        <span>${note ? 'Saved note' : completion ? 'Completed task' : 'Saved task'} · ${credit.day} · ${credit.text.slice(0, 40)}</span>
        <button class="aug-small-btn" data-retry-credit="${credit.kind}">${note ? 'Retry activity only'
          : completion ? 'Retry completion activity only' : 'Retry task activity only'}</button>
      </div>`;
    })}`);
    retryHost.querySelectorAll<HTMLButtonElement>('button').forEach((button, index) => {
      button.disabled = sending;
      const credit = credits[index];
      button.addEventListener('click', () => {
        if (credit.kind === 'note' && !missedCredits.has(credit)) return;
        void deliver(async () => {
          const note = credit.kind === 'note';
          if (note) {
            if (!await opts.onRecordActivity(2, credit.day)) return report(noteCreditFailed);
            missedCredits.delete(credit);
          } else if (!await opts.retryTaskActivity(credit.id)) {
            return report(credit.action === 'capture' ? taskCreditFailed : 'Task saved. Check storage and retry its activity update.');
          }
          report(note ? 'Activity recorded for the saved note.' : 'Activity recorded for the saved task.');
          if (note && wrap.isConnected && ed.value.trim() === credit.text && !pendingDraft && !missedCredits.size && !tasks.length) close();
        });
      });
    });
  };
  refreshActions();
  window.addEventListener('storage', taskUpdate);

  keep.addEventListener('click', () => {
    const current = retryTask ?? pendingChoice;
    if (!current) return;
    void deliver(async () => {
      const result = await opts.onKeepHomeOnly(current.id, current.line);
      refreshBoards();
      if (result === 'failed') return report('Could not update Home. Check storage and retry.');
      if (retryTask === current) retryTask = undefined;
      if (result === 'changed') return report('This task changed elsewhere. Check Home before retrying.');
      report('Kept on Home only. Use Resume sync on Home to include this task in Research To-Dos.');
    });
  });

  toTask.addEventListener('click', () => {
    const line = taskLine();
    if (!line) return report('Enter a task or select some text first.');
    if (toTask.disabled) return;
    const draft = ed.value;
    const boardId = boardPicker.value;
    const originalId = retryTask?.id ?? pendingChoice?.id;
    const boardName = boards.find((board) => board.id === boardId)?.name ?? 'original board';
    void deliver(async () => {
      const result = await opts.onAddTodo(line, originalId, retryTask?.confirmationOnly, boardId || undefined);
      refreshBoards();
      if (result.status === 'board-missing') return report('The selected board was removed. Choose another board and retry.');
      if (result.status === 'activity-failed') {
        retryTask = undefined;
        return report(`${taskCreditFailed} Board · ${boardName}`);
      }
      if (result.status === 'board-failed' || result.status === 'confirmation-failed' || result.status === 'board-changed') {
        if (ed.value === draft) {
          retryTask = { line, id: result.taskId, confirmationOnly: result.status !== 'board-failed' };
        }
        if (result.status === 'board-changed') return report('The original board row changed or was removed. No new row was added.');
        if (result.reason) return report(`Task saved on Home. ${result.reason} Retry the board copy when ready.`);
        return report(result.status === 'board-failed'
          ? `Task saved on Home. The board copy failed. Retry to copy only the missing row to ${boardName}.`
          : `Task saved on Home and on the board. Retry to confirm the same task on ${boardName}.`);
      }
      if (result.status === 'home-failed') return report('Task not saved on Home. Check storage and retry.');
      retryTask = undefined;
      if (result.status === 'home-changed') return report('The Home task changed. Check Home and the board before adding it again.');
      if (result.status === 'home-only') return report('This task is Home only. Use Resume sync on Home to include it in Research To-Dos.');
      report(`Added to Home and the board “${boardName}”. “${line.slice(0, 48)}”`);
    });
  });

  toNote.addEventListener('click', () => {
    const draft = ed.value;
    const text = draft.trim();
    if (!text) return report('Enter note text first.');
    if (toNote.disabled) return;
    void deliver(async () => {
      if (!await opts.onSendToObsidian(text)) return report('Note not saved. Your draft is still here. Retry when storage is available.');
      const day = localYmd();
      if (!await opts.onRecordActivity(2, day)) {
        missedCredits.add({ kind: 'note', text, day });
        return report(noteCreditFailed);
      }
      report('Saved to the Obsidian vault in 00 Inbox / Fleeting.');
      if (wrap.isConnected && ed.value === draft && !pendingDraft && !missedCredits.size && !tasks.length) close();
    });
  });

  wrap.querySelector('#qcm-copy')?.addEventListener('click', () => {
    void copyTextReporting(ed.value, 'Copied scratchpad Markdown to clipboard', opts.onToast);
  });
  wrap.querySelector('#qcm-done')?.addEventListener('click', close);
  ed.focus();
}
