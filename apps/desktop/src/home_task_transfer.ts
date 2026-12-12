// Recovery for a Quick Capture whose board or Home acknowledgement did not save.
import { captureHomeTask, keepTaskOnHome } from './focus_tasks';
import { reviewTaskSync, type TaskSyncReview } from './home_todo_sync_wiring';
import { html, setHtml } from './html_util';
import type { ResearchTodoItem } from './qiqqa_start_hub_state';
import { loadSuite } from './suite_loader';
import { openStudioModal } from './ui_modal';

interface Actions {
  onRerender: () => void;
  onToast: (message: string) => void;
}

const outcomes = {
  disabled: 'Turn on Research To-Dos sync above the list, then resume this task.',
  unavailable: 'Check the Research To-Dos board and row title before resuming sync.',
  stale: 'Home or the board changed. Review the latest values before resuming.',
  failed: 'Could not resume sync. Check storage and retry.',
  limited: 'Task stays on Home. Make room in the full board column before resuming sync.',
  diverged: 'Home could not save the change. Check the new Research To-Dos row before retrying.',
  ok: 'This task now syncs with Research To-Dos.',
};

function showDecision(shown: TaskSyncReview, ctx: Actions): void {
  let busy = false;
  openStudioModal({
    id: 'home-resume-task', title: 'Resume sync with Research To-Dos', width: '520px',
    canClose: () => !busy,
    render: (body, dialog) => {
      const summary = (fields: TaskSyncReview['home']) => html`<div class="ff-task-summary">
        <strong>${fields.title}</strong>
        <span>${fields.status} · ${fields.priority} priority · ${fields.milestone || 'No milestone'} · ${fields.due || 'No due date'}</span>
      </div>`;
      setHtml(body, html`<div class="ff-task-review">
        <strong>Home</strong>${summary(shown.home)}
        ${shown.board ? html`<strong>Research To-Dos</strong>${summary(shown.board)}
          <p>Use the board values above for the task on Home. The existing board row and its memo will stay unchanged.</p>`
          : html`<p>This task has no row in Research To-Dos. Resuming will create one there. Other databases will stay unchanged.</p>`}
        <div class="ff-scratch-row">
          <button class="aug-small-btn" data-stay-local>Keep Home only</button>
          <button class="aug-small-btn primary" data-accept-sync>${shown.board
            ? 'Use board values and resume' : 'Create board row and resume'}</button>
        </div>
      </div>`);
      body.querySelector('[data-stay-local]')?.addEventListener('click', dialog.close);
      const accept = body.querySelector<HTMLButtonElement>('[data-accept-sync]')!;
      accept.addEventListener('click', async () => {
        if (busy) return;
        busy = accept.disabled = true;
        const answer = await reviewTaskSync(shown.id, shown);
        busy = false;
        dialog.close();
        ctx.onRerender();
        ctx.onToast(typeof answer === 'string' ? outcomes[answer] : outcomes.stale);
      });
    },
  });
}

async function retry(task: ResearchTodoItem): Promise<string> {
  let reason = '';
  const result = await captureHomeTask(task.text, async (current) =>
    (await loadSuite('knowledge')).appendQuickCaptureToVault(current.text, 'kanban_task', current, undefined,
      (message) => { reason = message; }), task.id);
  switch (result.status) {
    case 'saved': return 'Task confirmed on Home and the board.';
    case 'board-missing': return 'The selected board is unavailable. Keep this task on Home or review the board.';
    case 'board-failed': return reason || 'Board copy failed. Check storage and retry or keep the task on Home only.';
    case 'confirmation-failed': return 'The board saved. Retry to confirm the same task on Home.';
    case 'board-changed': return 'The original row changed or was removed. Keep Home only to leave the board as it is.';
    case 'activity-failed':
      return 'Task saved. Retry the missing activity point in Quick Capture (Alt+N).';
    case 'home-only': return 'This task is already Home only.';
    case 'home-changed': return 'This task changed. Review it before retrying.';
    case 'home-failed': return 'Could not check the Home task. Check storage and retry.';
  }
}

export function bindTaskTransfers(host: HTMLElement, tasks: ResearchTodoItem[], ctx: Actions): void {
  host.querySelectorAll<HTMLButtonElement>('[data-transfer-task]').forEach((button) => {
    button.addEventListener('click', async () => {
      const task = tasks.find((t) => t.id === button.dataset.transferTask);
      if (!task || button.disabled) return;
      button.disabled = true;
      try {
        if (button.dataset.transferAction === 'resume') {
          const result = await reviewTaskSync(task.id);
          if (typeof result === 'string') ctx.onToast(outcomes[result]);
          else showDecision(result, ctx);
          return;
        }
        if (button.dataset.transferAction === 'retry') ctx.onToast(await retry(task));
        else {
          const result = await keepTaskOnHome(task.id, task.text);
          ctx.onToast(result === 'saved' ? 'Kept on Home only. The board was left unchanged.'
            : result === 'changed' ? 'This task changed. Check the latest version.' : 'Could not save Home. Check storage and retry.');
        }
        ctx.onRerender();
      } finally {
        button.disabled = false;
      }
    });
  });
}
