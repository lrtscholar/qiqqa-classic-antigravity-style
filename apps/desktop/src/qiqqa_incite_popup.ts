// InCite popup modal (PopupInCiteControl) for citing from anywhere. On desktop the style list
// also offers the installed CSL styles (rendered like Create Bibliography); the built-in style
// is used in the browser build and whenever CSL rendering fails.

import { type DocRecord } from './bridge';
import { icon } from './icons';
import { escapeHtml } from './qiqqa_widgets';
import { formatClusterPreview } from './qiqqa_incite_state';
import { cslStyleChoices, renderKeyClustersWithCsl, type CslStyleChoice } from './cite_csl_bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';

/** The popup's style for this app session: '' = the built-in style, else an installed CSL style key. */
let sessionStyle: string | null = null;

export function openPopupInCiteModal(
  docs: DocRecord[],
  cslStyle: 'apa' | 'ieee' | 'chicago' | 'nature',
  onCite: (formatted: string, citekeys: string[]) => void,
  getExtra: (d: DocRecord) => DocExtraUserMeta | null = () => null
) {
  document.getElementById('qiqqa-popup-incite')?.remove();
  const backdrop = document.createElement('div');
  backdrop.id = 'qiqqa-popup-incite';
  backdrop.className = 'qiqqa-modal-backdrop';

  let query = '';
  let selIdx = 0;
  let separateAuthor = false;
  let savedCaret: [number, number] | null = null;
  let cslChoices: CslStyleChoice[] = [];
  let styleKey = '';
  let note = '';
  /** The paper the CSL style failed on: the note offers to insert it with the built-in style. */
  let fallbackDoc: DocRecord | null = null;
  void cslStyleChoices()
    .then((r) => {
      if (!r || !r.choices.length) return;
      cslChoices = r.choices;
      styleKey = sessionStyle ?? r.defaultKey;
      if (backdrop.isConnected) renderModal();
    })
    .catch((e) => {
      note = `Installed CSL styles could not be read (${e instanceof Error ? e.message : String(e)}); using ${cslStyle.toUpperCase()}.`;
      if (backdrop.isConnected) renderModal();
    });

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
      <div class="is-90e6742 qiqqa-modal-window">
        <div class="qiqqa-modal-titlebar">
          <span>${icon('quote', 14)} Qiqqa Popup InCite (Ctrl+Shift+Z) — Quick Citation Insertion</span>
          <button class="dtl-tab-close" id="pop-inc-close" aria-label="Close InCite popup" title="Close InCite popup">✕</button>
        </div>
        <div class="is-0e7a007">
          <div class="is-25b5288">
            <input id="pop-inc-input" type="text" value="${escapeHtml(query)}" placeholder="Type author, title, year, or @citekey and press Enter..." class="is-79b228f" />
            <label class="is-3707422">
              <input type="checkbox" id="pop-inc-narr" ${separateAuthor ? 'checked' : ''} ${styleKey ? 'disabled title="Only the built-in style writes Author (Year)"' : ''} /> Author (Year)
            </label>
            ${cslChoices.length
              ? `<label class="is-3707422">Style <select id="pop-inc-style" aria-label="Citation style">
                  <option value="" ${styleKey === '' ? 'selected' : ''}>Built-in ${escapeHtml(cslStyle.toUpperCase())}</option>
                  ${cslChoices.map((c) => `<option value="${escapeHtml(c.key)}" ${c.key === styleKey ? 'selected' : ''}>${escapeHtml(c.title)}</option>`).join('')}
                </select></label>`
              : ''}
          </div>
          ${note ? `<div class="is-775ec20" role="alert">${escapeHtml(note)}${fallbackDoc ? ` <button class="aug-small-btn" id="pop-inc-fallback">Insert with built-in ${escapeHtml(cslStyle.toUpperCase())}</button>` : ''}</div>` : ''}
          <div class="is-73427bc">
            ${hits
              .map(
                (d, idx) => `
              <div data-pop-idx="${idx}" style="padding:6px 10px;border-bottom:1px solid var(--q-verydark);cursor:pointer;background:${idx === selIdx ? 'var(--q-verydark)' : 'transparent'};">
                <div class="is-e3ec02a">${escapeHtml(d.title)} (${d.year ?? 'n.d.'})</div>
                <div class="is-775ec20">${escapeHtml(d.authors_display)} · <strong>@${escapeHtml(d.citekey)}</strong></div>
              </div>`
              )
              .join('')}
          </div>
          <div class="is-e60c021">
            <span>↑/↓ select · Enter insert citation · Esc close</span>
            <button class="aug-small-btn primary" id="pop-inc-go">Insert Selected Citation</button>
          </div>
        </div>
      </div>
    `;

    const commit = async (d: DocRecord | undefined, builtin = false) => {
      if (!d) return;
      if (styleKey && !builtin) {
        // On failure the popup stays open and says why, with a button to use the built-in style,
        // so nothing is inserted in a style the user did not choose without them seeing it.
        let problem = '';
        try {
          const r = await renderKeyClustersWithCsl([[d.citekey || d.id]], docs, getExtra, styleKey, false);
          const text = r.citations[0]?.text.trim();
          if (text) {
            onCite(text, [d.citekey]);
            closePopup();
            return;
          }
          problem = 'The CSL style gave no citation for this paper.';
        } catch (e) {
          problem = `The CSL style could not render this paper (${e instanceof Error ? e.message : String(e)}).`;
        }
        note = problem;
        fallbackDoc = d;
        if (backdrop.isConnected) renderModal();
        return;
      }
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
    backdrop.querySelector('#pop-inc-fallback')?.addEventListener('click', () => {
      const d = fallbackDoc;
      fallbackDoc = null;
      note = '';
      if (d) void commit(d, true);
    });
    backdrop.querySelector<HTMLSelectElement>('#pop-inc-style')?.addEventListener('change', (e) => {
      styleKey = (e.target as HTMLSelectElement).value;
      sessionStyle = styleKey;
      fallbackDoc = null;
      note = '';
      savedCaret = null;
      renderModal();
    });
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
        void commit(hits[selIdx]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closePopup();
      }
    });
    backdrop.querySelector('#pop-inc-go')?.addEventListener('click', () => void commit(hits[selIdx]));
    backdrop.querySelectorAll<HTMLElement>('[data-pop-idx]').forEach((row) => {
      row.addEventListener('click', () => void commit(hits[Number(row.dataset.popIdx)]));
    });
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closePopup();
  });
  document.body.appendChild(backdrop);
  renderModal();
}
