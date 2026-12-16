// A conflicting draft or quota failure is never allowed to become a successful save.
// Keep the user's original base with the text, including across project and tab switches.
import { guardNativeClose } from './native_close';
import { downloadBlobFile } from './home_pro_util';
import { html, setHtml } from './html_util';
import { loadResearchLayout, type ResearchProject } from './research_project';
import { themeStudioModal } from './research_shared';
import { openStudioModal } from './ui_modal';
import { portableMarkdown } from './writing_ranges';

type Draft = Pick<ResearchProject, 'draft' | 'draftCaptured' | 'draftBindings' | 'wordTarget'>;
interface Pending { base: ResearchProject; patch: Draft }
const entries = new Map<string, Pending>();
let unlisten: (() => void) | undefined;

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

export function keepDraft(key: string, base: ResearchProject, patch: Draft): void {
  entries.set(key, { base: entries.get(key)?.base ?? base, patch });
  window.addEventListener('beforeunload', guardClose);
  unlisten ??= guardNativeClose(() => entries.size > 0, openDraftRecovery);
}

export function clearDraft(key: string): void {
  entries.delete(key);
  if (entries.size) return;
  window.removeEventListener('beforeunload', guardClose);
  unlisten?.();
  unlisten = undefined;
}

export function openDraftRecovery(): void {
  if (!entries.size || document.getElementById('rs-draft-recovery')) return;
  let confirmKey: string | undefined;
  openStudioModal({
    id: 'rs-draft-recovery', title: 'Unsaved research drafts', width: '540px',
    render: (body, modal) => {
      body.classList.add('rs-dialog');
      themeStudioModal(body, loadResearchLayout());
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
          downloadBlobFile(`Folio - ${name} (unsaved).md`, portableMarkdown(entry.patch.draft, entry.patch.draftCaptured), 'text/markdown;charset=utf-8');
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
