// A conflicting draft or quota failure is never allowed to become a successful save.
// Keep the user's original base with the text, including across project and tab switches.
import { isTauriRuntime } from './bridge';
import { downloadBlobFile } from './home_pro_util';
import { html, setHtml } from './html_util';
import { reportLocalStoreProblem } from './local_store';
import type { ResearchProject } from './research_project';
import { openStudioModal } from './ui_modal';

type Draft = Pick<ResearchProject, 'draft' | 'draftCaptured' | 'wordTarget'>;
interface Pending { base: ResearchProject; patch: Draft }
const entries = new Map<string, Pending>();
let unlisten: (() => void) | undefined;
let registering = false;
let protectTimer: ReturnType<typeof setTimeout> | undefined;

export function pendingDraft(key: string): Pending | undefined {
  return entries.get(key);
}

export function pendingCount(): number {
  return entries.size;
}

function guardClose(event: BeforeUnloadEvent) {
  if (!entries.size) return;
  event.preventDefault();
  event.returnValue = true;
}

function warnClose() {
  reportLocalStoreProblem('Automatic close protection is unavailable. Download your unsaved draft before closing Folio.');
}

// Only listen while work is at risk. Always intercept a native close delivered to
// this listener. Once resolved, a new close goes through the usual desktop path.
async function protectDesktop() {
  if (!isTauriRuntime() || registering || unlisten) return;
  registering = true;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    if (!entries.size) return;
    const off = await getCurrentWindow().onCloseRequested((event) => {
      event.preventDefault();
      if (entries.size) openDraftRecovery();
    });
    if (entries.size) unlisten = off;
    else off();
  } catch {
    if (entries.size) warnClose();
  } finally {
    registering = false;
  }
}

export function keepDraft(key: string, base: ResearchProject, patch: Draft): void {
  entries.set(key, { base: entries.get(key)?.base ?? base, patch });
  window.addEventListener('beforeunload', guardClose);
  // Fast saves should not create a native listener for every keystroke.
  if (isTauriRuntime() && !protectTimer && !unlisten) {
    protectTimer = setTimeout(() => {
      protectTimer = undefined;
      if (entries.size) void protectDesktop();
    }, 120);
  }
}

export function clearDraft(key: string): void {
  entries.delete(key);
  if (entries.size) return;
  window.removeEventListener('beforeunload', guardClose);
  clearTimeout(protectTimer);
  protectTimer = undefined;
  unlisten?.();
  unlisten = undefined;
}

export function openDraftRecovery(): void {
  if (!entries.size || document.getElementById('rs-draft-recovery')) return;
  let confirmKey: string | undefined;
  openStudioModal({
    id: 'rs-draft-recovery', title: 'Unsaved research drafts', width: '540px',
    render: (body, modal) => {
      body.classList.add('rs-scope', 'rs-dialog');
      const items = [...entries];
      setHtml(body, html`<div class="rs-form">
        <p>These changes are only in this window. Open the project in Writing to retry or save a separate copy.</p>
        ${items.map(([key, entry], i) => html`<div>
          <strong>${entry.base.title}</strong>
          <p class="rs-passage">${entry.patch.draft.slice(0, 180) || 'Empty draft'}${entry.patch.draft.length > 180 ? '…' : ''}</p>
          <div class="rs-actions">
            <button class="rs-button" data-download="${i}">Download .md</button>
            ${confirmKey === key ? html`<button class="rs-button" data-keep>Keep changes</button>
              <button class="rs-button" data-confirm="${i}">Discard unsaved changes</button>`
              : html`<button class="rs-button" data-discard="${i}">Discard…</button>`}
          </div>
        </div>`)}
        <button class="rs-button is-primary" data-return>Return to Folio</button>
      </div>`);
      body.querySelector('[data-return]')!.addEventListener('click', modal.close);
      body.querySelector('[data-keep]')?.addEventListener('click', () => {
        confirmKey = undefined;
        modal.rerender();
      });
      for (const [i, [key, entry]] of items.entries()) {
        body.querySelector(`[data-download="${i}"]`)!.addEventListener('click', () => {
          const name = entry.base.title.replace(/[\\/:*?"<>|]/g, '-').slice(0, 90);
          downloadBlobFile(`Folio - ${name} (unsaved).md`, entry.patch.draft, 'text/markdown;charset=utf-8');
        });
        body.querySelector(`[data-discard="${i}"]`)?.addEventListener('click', () => {
          confirmKey = key;
          modal.rerender();
          body.querySelector<HTMLButtonElement>('[data-keep]')?.focus();
        });
        body.querySelector(`[data-confirm="${i}"]`)?.addEventListener('click', () => {
          // A newer edit, even in the same project, needs its own confirmation.
          if (entries.get(key) === entry) {
            clearDraft(key);
            window.dispatchEvent(new Event('folio:draft-discarded'));
          }
          confirmKey = undefined;
          if (entries.size) modal.rerender();
          else modal.close();
        });
      }
    },
  });
}
