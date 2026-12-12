// Global quick-capture scratchpad modal (Alt+N).

import type { DocRecord } from './bridge';
import { copyTextReporting } from './copy_text';
import { loadFocusText, saveFocusText } from './focus_productivity';
import { escapeHtml, html, setHtml } from './html_util';

// The editor may close via the backdrop, Done, its close button or the shortcut itself.
// Keep a failed write, including an intentional empty note, until it can be saved.
let pendingDraft: string | undefined;

// ============================================================================
// 3. Global Quick-Capture Scratchpad Modal (`Alt+N` from anywhere!)
// ============================================================================

export function openGlobalQuickCaptureModal(opts: {
  docs: DocRecord[];
  onSendToObsidian?: (markdown: string) => void;
  onAddTodo?: (taskText: string) => void;
  onToast: (msg: string) => void;
}) {
  const existing = document.getElementById('folio-quick-capture-modal');
  if (existing) {
    existing.remove();
    return;
  }
  const wrap = document.createElement('div');
  wrap.id = 'folio-quick-capture-modal';
  wrap.className = 'qiqqa-modal-backdrop';

  const close = () => wrap.remove();
  wrap.innerHTML = `
    <div class="qiqqa-modal-window qiqqa-modal-card" style="width:min(620px,94vw);">
      <div class="qiqqa-modal-titlebar">
        <span>⚡ Global Quick-Capture Research Scratchpad (Alt+N)</span>
        <button class="aug-small-btn" id="qcm-close" aria-label="Close quick capture" title="Close quick capture">✕</button>
      </div>
      <div style="padding:12px 14px;background:var(--q-surface);color:var(--q-text);display:flex;flex-direction:column;gap:9px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">
          <span>Jot fleeting hypotheses, equations, or <code>@citekey</code> notes without leaving your current view.</span>
          <select id="qcm-insert-cite" style="padding:3px 6px;font-size:max(11px, calc(11px * var(--q-fs, 1)));max-width:210px;">
            <option value="">+ Insert @citekey…</option>
            ${opts.docs
              .map(
                (d) =>
                  `<option value="@${escapeHtml(d.citekey)}">@${escapeHtml(d.citekey)} — ${escapeHtml(d.title.slice(0, 32))}</option>`
              )
              .join('')}
          </select>
        </div>
        <textarea id="qcm-editor" aria-label="Quick research scratchpad" placeholder="Jot a fleeting thought, a question or a @citekey to follow up…" style="width:100%;min-height:210px;padding:10px;font-family:inherit;font-size:12.5px;line-height:1.5;"></textarea>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
          <span id="qcm-wc" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);"></span>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="aug-small-btn" id="qcm-to-todo">+ Convert Selection/Line to Home To-Do</button>
            <button class="aug-small-btn primary" id="qcm-to-obsidian">💎 Send to Obsidian Vault Daily Note</button>
            <button class="aug-small-btn" id="qcm-copy">📋 Copy</button>
            <button class="aug-small-btn" id="qcm-done">Done</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const ed = wrap.querySelector<HTMLTextAreaElement>('#qcm-editor')!;
  ed.value = pendingDraft ?? loadFocusText('quickScratchpad');
  const recovery = document.createElement('div');
  recovery.setAttribute('role', 'status');
  setHtml(recovery, html`<span>Not saved. Retry or copy this draft before closing this window.</span>
    <button type="button" class="aug-small-btn" id="qcm-retry">Retry save</button>`);
  recovery.hidden = pendingDraft === undefined;
  ed.after(recovery);
  const wc = wrap.querySelector<HTMLElement>('#qcm-wc')!;
  const updateWc = (edited: boolean) => {
    const words = ed.value.trim() ? ed.value.trim().split(/\s+/).length : 0;
    wc.textContent = `${words} word${words === 1 ? '' : 's'}`;
    if (!edited) return;
    const saved = saveFocusText('quickScratchpad', ed.value);
    pendingDraft = saved ? undefined : ed.value;
    recovery.hidden = saved;
    if (saved) wc.textContent += ' · Saved locally';
  };
  recovery.querySelector('button')!.addEventListener('click', () => {
    updateWc(true);
    if (recovery.hidden) ed.focus();
  });
  updateWc(false);
  ed.addEventListener('input', () => updateWc(true));

  wrap.querySelector<HTMLSelectElement>('#qcm-insert-cite')?.addEventListener('change', (e) => {
    const sel = e.target as HTMLSelectElement;
    if (!sel.value) return;
    const pos = ed.selectionStart ?? ed.value.length;
    ed.value = `${ed.value.slice(0, pos)} ${sel.value} ${ed.value.slice(pos)}`;
    sel.value = '';
    updateWc(true);
    ed.focus();
  });

  wrap.querySelector('#qcm-to-todo')?.addEventListener('click', () => {
    const selText = ed.value.slice(ed.selectionStart, ed.selectionEnd).trim();
    const line =
      selText ||
      ed.value
        .split('\n')
        .map((l) => l.replace(/^[-*#\s]+/, '').trim())
        .find(Boolean) ||
      '';
    if (!line) return;
    opts.onAddTodo?.(line);
    opts.onToast(`Added task to Home Research To-Do List: "${line.slice(0, 48)}"`);
  });

  wrap.querySelector('#qcm-to-obsidian')?.addEventListener('click', () => {
    if (!ed.value.trim()) return;
    opts.onSendToObsidian?.(ed.value.trim());
    opts.onToast('Appended scratchpad note to Obsidian Knowledge Vault.');
    close();
  });

  wrap.querySelector('#qcm-copy')?.addEventListener('click', () => {
    void copyTextReporting(ed.value, 'Copied scratchpad Markdown to clipboard', opts.onToast);
  });
  wrap.querySelector('#qcm-close')?.addEventListener('click', close);
  wrap.querySelector('#qcm-done')?.addEventListener('click', close);
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) close();
  });
  document.body.appendChild(wrap);
  ed.focus();
}
