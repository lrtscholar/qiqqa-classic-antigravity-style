// A rejected save is still the author's work. Keep a per-tab copy alongside
// the original version so a retry can never adopt a newer file as its base.
import { isTauriRuntime } from './bridge';
import { html, setHtml } from './html_util';
import { asRecord, loadLocalJson, readLocal, removeLocal, reportLocalStoreProblem, saveLocalJson } from './local_store';
import { downloadBlobFile } from './home_pro_util';
import { openStudioModal } from './ui_modal';
import { newId } from './new_id';
import { writingWrite } from './writing_store_lock';
import { writingProposal, type UnsavedWriting as Pending, type WritingKind as Kind } from './writing_versions';

const recoveryKey = 'folio.writing-recovery';
const id = (kind: Kind, libraryId: string) => JSON.stringify([kind, libraryId]);
const entries = new Map<string, Pending>();
const panels = new Map<HTMLElement, () => void>();
let unlisten: (() => void) | undefined;
let starting = false;
let durable = true;

function session() {
  try { return typeof window === 'undefined' ? null : window.sessionStorage; } catch { return null; }
}

function guardUnload(event: BeforeUnloadEvent) {
  if (!entries.size) return;
  event.preventDefault();
  event.returnValue = true;
}

function manuscript(item: Pending): { title: string; body: string } {
  const parsed = JSON.parse(item.snapshot);
  if (item.kind === 'office') return { title: parsed.writer.title, body: parsed.writer.bodyMarkdown };
  return {
    title: parsed.title,
    body: parsed.blocks.map((block: { text?: string; rows?: string[][] }) =>
      block.text ?? block.rows?.map((row) => row.join('\t')).join('\n') ?? '').join('\n\n'),
  };
}

function download(item: Pending, complete = false) {
  const { title, body } = manuscript(item);
  const filename = String(title || 'Untitled').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim().slice(0, 90);
  if (complete) downloadBlobFile(filename + ' (unsaved).json', item.snapshot, 'application/json');
  else downloadBlobFile(filename + (item.kind === 'office' ? ' (unsaved).md' : ' (unsaved).txt'), body);
}

function closeWarning() {
  if (!entries.size || document.getElementById('office-recovery')) return;
  const drafts = [...entries.values()];
  openStudioModal({
    id: 'office-recovery', title: 'Unsaved Office changes', width: '540px',
    render: (body, modal) => {
      setHtml(body, html`<p>Open each document to retry or discard your changes before closing Folio.</p>
        ${drafts.map((item, index) => html`<p><strong>${item.kind === 'office' ? 'Office' : 'Quick Word'}
          · ${manuscript(item).title}</strong></p>
          <button type="button" class="btn" data-copy-file="${index}">Download full copy</button>`)}
        <p><button type="button" class="btn" data-back>Return to Folio</button></p>`);
      body.querySelectorAll<HTMLElement>('[data-copy-file]').forEach((button) =>
        button.addEventListener('click', () => download(drafts[Number(button.dataset.copyFile)], true)));
      body.querySelector('[data-back]')!.addEventListener('click', modal.close);
    },
  });
}

async function protectNative() {
  if (!isTauriRuntime() || starting || unlisten) return;
  starting = true;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    if (!entries.size) return;
    const off = await getCurrentWindow().onCloseRequested((event) => {
      if (!entries.size) return;
      event.preventDefault();
      closeWarning();
    });
    if (entries.size) unlisten = off;
    else off();
  } catch {
    reportLocalStoreProblem('Automatic close protection is unavailable. Download your unsaved Office edits before closing.');
  } finally {
    starting = false;
  }
}

function update(save = true) {
  if (typeof window === 'undefined') return;
  const storage = session();
  if (save) {
    durable = !!storage && (entries.size
      ? saveLocalJson(recoveryKey, [...entries.values()], 'the unsaved Office recovery copy', storage)
      : removeLocal(recoveryKey, 'the previous Office recovery copy', storage));
  }
  if (entries.size) {
    window.addEventListener('beforeunload', guardUnload);
    void protectNative();
  } else {
    window.removeEventListener('beforeunload', guardUnload);
    unlisten?.();
    unlisten = undefined;
  }
  for (const [panel, render] of panels) {
    if (panel.isConnected) render();
    else panels.delete(panel);
  }
}

function restore() {
  const storage = session();
  if (!storage) return;
  const saved = loadLocalJson<Pending[]>(recoveryKey, 'unsaved Office copies', (data) => {
    if (!Array.isArray(data)) return null;
    for (const item of data as Pending[]) {
      if (!(item.kind === 'office' || item.kind === 'word') || typeof item.libraryId !== 'string' ||
          (item.base !== null && typeof item.base !== 'string') || typeof item.snapshot !== 'string' ||
          !Array.isArray(item.changed) || !item.changed.every((name) => typeof name === 'string')) return null;
      const raw = asRecord(JSON.parse(item.snapshot));
      if (raw?.libraryId !== item.libraryId || typeof manuscript(item).body !== 'string') return null;
    }
    return data;
  }, () => [], storage);
  for (const item of saved) entries.set(id(item.kind, item.libraryId), item);
  if (entries.size) update(false);
}

restore();

export function writingDraft(kind: Kind, libraryId: string): Readonly<Pending> | undefined {
  return entries.get(id(kind, libraryId));
}

export function retainWritingDraft(kind: Kind, libraryId: string, base: string | null, snapshot: string, changed: string[]) {
  if (typeof window === 'undefined') return;
  entries.set(id(kind, libraryId), { kind, libraryId, base, snapshot, changed });
  update();
}

export function releaseWritingDraft(kind: Kind, libraryId: string) {
  if (entries.delete(id(kind, libraryId))) update();
}

export interface RecoveryActions {
  key: string;
  retry: () => Promise<boolean>;
  discard: () => void;
  busy: () => boolean;
}

function review(item: Pending, actions: RecoveryActions, current: () => boolean, message: Element) {
  const { key } = actions;
  const raw = readLocal(key);
  let proposal: ReturnType<typeof writingProposal>;
  try {
    if (raw) proposal = writingProposal(item, raw);
  } catch {
    // Neither file may be overwritten if the latest file cannot be decoded.
  }
  if (!raw || !proposal) {
    message.textContent = 'No comparable saved file is available. Download a copy or retry saving.';
    return;
  }
  const { file, changes } = proposal;
  let busy = false;
  openStudioModal({
    id: 'office-compare', title: 'Review unsaved changes', width: '860px', canClose: () => !busy,
    render: (body, modal) => {
      setHtml(body, html`<p>${changes.length
        ? 'Saving replaces only the fields shown here. Download the saved file first if you want to keep both versions.'
        : 'Your edits are already in the saved file. Reopen it to see the latest version.'}</p>
        ${changes.map((entry) => html`<div class="office-comparison">
          <label>Saved · ${entry.name}<textarea rows="5" readonly>${entry.saved}</textarea></label>
          <label>After saving · ${entry.name}<textarea rows="5" readonly>${entry.proposed}</textarea></label>
        </div>`)}
        <div class="office-toolbar">
          <button type="button" class="btn" data-cancel>Keep editing</button>
          <button type="button" class="btn" data-backup>Download saved file</button>
          <button type="button" class="btn" data-apply>${changes.length ? 'Save reviewed changes' : 'Reopen saved file'}</button>
        </div>
        <p role="status"></p>`);
      body.querySelector('[data-cancel]')!.addEventListener('click', modal.close);
      body.querySelector('[data-backup]')!.addEventListener('click', () =>
        downloadBlobFile('Saved ' + (item.kind === 'office' ? 'Office' : 'Quick Word') + '.json', raw, 'application/json'));
      body.querySelector('[data-apply]')!.addEventListener('click', async () => {
        if (busy) return;
        busy = true;
        const done = await writingWrite(key, 'your reviewed changes', () => {
          if (!current() || !body.isConnected || readLocal(key) !== raw) return false;
          if (changes.length && !saveLocalJson(key, { ...file, revision: newId(item.kind) }, 'your reviewed changes')) return false;
          actions.discard();
          return true;
        }, false);
        busy = false;
        if (done) modal.close();
        else body.querySelector('[role=status]')!.textContent =
          'The file changed again or storage is unavailable. Keep editing and review both versions again.';
      });
    },
  });
}

export function mountWritingRecovery(host: HTMLElement, kind: Kind, libraryId: string, actions: RecoveryActions) {
  const panel = document.createElement('div');
  host.prepend(panel);
  const render = () => {
    const item = writingDraft(kind, libraryId);
    panel.hidden = !item;
    if (!item) return panel.replaceChildren();
    panel.dataset.unsavedFile = kind;
    setHtml(panel, html`<div class="office-toolbar">
      <span role="alert">Unsaved changes. ${durable ? 'A recovery copy is available in this tab.' : 'Download a copy before leaving this window.'}</span>
      <button class="btn" type="button" data-retry>Retry save</button>
      <button class="btn" type="button" data-review>Review versions</button>
      <button class="btn" type="button" data-download>${kind === 'office' ? 'Download manuscript' : 'Download text'}</button>
      <button class="btn" type="button" data-file>Download full copy</button>
      <button class="btn" type="button" data-discard>Discard…</button>
      <span role="status" data-message></span></div>`);
    const current = () => panel.isConnected && writingDraft(kind, libraryId) === item;
    const message = panel.querySelector('[data-message]')!;
    panel.querySelector('[data-review]')!.addEventListener('click', () => {
      if (current() && !actions.busy()) review(item, actions, current, message);
    });
    panel.querySelector('[data-retry]')!.addEventListener('click', async () => {
      if (!current() || actions.busy()) return;
      const saved = await actions.retry();
      const status = panel.querySelector('[data-message]');
      if (!saved && status) status.textContent = 'The file changed or storage is unavailable. Download this version before reopening the saved file.';
    });
    panel.querySelector('[data-download]')!.addEventListener('click', () => download(item));
    panel.querySelector('[data-file]')!.addEventListener('click', () => download(item, true));
    panel.querySelector('[data-discard]')!.addEventListener('click', () => {
      if (actions.busy()) { message.textContent = 'Wait for the current save to finish.'; return; }
      setHtml(message, html`<button class="btn" type="button" data-cancel>Keep editing</button>
        <button class="btn" type="button" data-confirm>Discard unsaved changes and reopen saved file</button>`);
      message.querySelector<HTMLButtonElement>('[data-cancel]')!.focus();
      message.querySelector('[data-cancel]')!.addEventListener('click', () => message.replaceChildren());
      message.querySelector('[data-confirm]')!.addEventListener('click', () => {
        if (!current() || actions.busy()) return;
        actions.discard();
      });
    });
  };
  for (const existing of panels.keys()) if (!existing.isConnected) panels.delete(existing);
  panels.set(panel, render);
  render();
}
