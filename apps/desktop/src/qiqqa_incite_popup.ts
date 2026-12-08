// InCite popup modal (PopupInCiteControl) for citing from anywhere.

import { type DocRecord } from './bridge';
import { icon } from './icons';
import { escapeHtml } from './qiqqa_widgets';
import { formatClusterPreview } from './qiqqa_incite_state';

export function openPopupInCiteModal(
  docs: DocRecord[],
  cslStyle: 'apa' | 'ieee' | 'chicago' | 'nature',
  onCite: (formatted: string, citekeys: string[]) => void
) {
  document.getElementById('qiqqa-popup-incite')?.remove();
  const backdrop = document.createElement('div');
  backdrop.id = 'qiqqa-popup-incite';
  backdrop.className = 'qiqqa-modal-backdrop';

  let query = '';
  let selIdx = 0;
  let separateAuthor = false;
  let savedCaret: [number, number] | null = null;

  const closePopup = () => {
    window.removeEventListener('keydown', onEscGlobal, true);
    backdrop.remove();
  };
  const onEscGlobal = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePopup();
    }
  };
  window.addEventListener('keydown', onEscGlobal, true);

  const renderModal = () => {
    const q = query.trim().toLowerCase();
    const hits = docs
      .filter((d) =>
        !q
          ? true
          : `${d.title} ${d.authors_display} ${d.year ?? ''} ${d.citekey}`.toLowerCase().includes(q)
      )
      .slice(0, 12);
    selIdx = Math.min(Math.max(0, selIdx), Math.max(0, hits.length - 1));

    backdrop.innerHTML = `
      <div class="qiqqa-modal-window" style="width:660px;">
        <div class="qiqqa-modal-titlebar">
          <span>${icon('quote', 14)} Qiqqa Popup InCite (Ctrl+Shift+Z) — Quick Citation Insertion</span>
          <button class="dtl-tab-close" id="pop-inc-close" aria-label="Close InCite popup" title="Close InCite popup">✕</button>
        </div>
        <div style="padding:10px;display:flex;flex-direction:column;gap:8px;background:var(--q-light);">
          <div style="display:flex;gap:6px;align-items:center;">
            <input id="pop-inc-input" type="text" value="${escapeHtml(query)}" placeholder="Type author, title, year, or @citekey and press Enter..." style="flex:1;padding:6px 8px;border:1px solid var(--q-veryverydark);font-size:13px;" />
            <label style="display:inline-flex;align-items:center;gap:4px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
              <input type="checkbox" id="pop-inc-narr" ${separateAuthor ? 'checked' : ''} /> Author (Year)
            </label>
          </div>
          <div style="max-height:280px;overflow-y:auto;border:1px solid var(--q-veryverydark);background:var(--q-surface);">
            ${hits
              .map(
                (d, idx) => `
              <div data-pop-idx="${idx}" style="padding:6px 10px;border-bottom:1px solid var(--q-verydark);cursor:pointer;background:${idx === selIdx ? 'var(--q-verydark)' : 'transparent'};">
                <div style="font-weight:700;">${escapeHtml(d.title)} (${d.year ?? 'n.d.'})</div>
                <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">${escapeHtml(d.authors_display)} · <strong>@${escapeHtml(d.citekey)}</strong></div>
              </div>`
              )
              .join('')}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">
            <span>↑/↓ select · Enter insert citation · Esc close</span>
            <button class="aug-small-btn primary" id="pop-inc-go">Insert Selected Citation</button>
          </div>
        </div>
      </div>
    `;

    const commit = (d: DocRecord | undefined) => {
      if (!d) return;
      const formatted = formatClusterPreview(
        [
          {
            docId: d.id,
            citekey: d.citekey,
            locatorType: 'page',
            locatorValue: '',
            prefix: '',
            suffix: '',
            suppressAuthor: false,
          },
        ],
        docs,
        cslStyle,
        separateAuthor
      );
      // onCite inserts and copies the citation, and reports whether the copy worked.
      onCite(formatted, [d.citekey]);
      closePopup();
    };

    backdrop.querySelector('#pop-inc-close')?.addEventListener('click', closePopup);
    backdrop.querySelector<HTMLInputElement>('#pop-inc-narr')?.addEventListener('change', (e) => {
      separateAuthor = (e.target as HTMLInputElement).checked;
    });
    const inp = backdrop.querySelector<HTMLInputElement>('#pop-inc-input');
    inp?.focus();
    const [cs, ce] = savedCaret ?? [inp?.value.length ?? 0, inp?.value.length ?? 0];
    inp?.setSelectionRange(cs, ce);
    inp?.addEventListener('input', (ev) => {
      if ((ev as InputEvent).isComposing) return;
      savedCaret = [inp.selectionStart ?? inp.value.length, inp.selectionEnd ?? inp.value.length];
      query = inp.value;
      selIdx = 0;
      renderModal();
    });
    inp?.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        savedCaret = [inp.selectionStart ?? inp.value.length, inp.selectionEnd ?? inp.value.length];
        selIdx = Math.min(hits.length - 1, selIdx + 1);
        renderModal();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        savedCaret = [inp.selectionStart ?? inp.value.length, inp.selectionEnd ?? inp.value.length];
        selIdx = Math.max(0, selIdx - 1);
        renderModal();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        commit(hits[selIdx]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closePopup();
      }
    });
    backdrop.querySelector('#pop-inc-go')?.addEventListener('click', () => commit(hits[selIdx]));
    backdrop.querySelectorAll<HTMLElement>('[data-pop-idx]').forEach((row) => {
      row.addEventListener('click', () => commit(hits[Number(row.dataset.popIdx)]));
    });
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closePopup();
  });
  document.body.appendChild(backdrop);
  renderModal();
}
