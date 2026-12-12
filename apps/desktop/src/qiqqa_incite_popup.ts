// InCite popup modal (PopupInCiteControl) for citing from anywhere. On desktop the style list
// also offers the installed CSL styles (rendered like Create Bibliography); the built-in style
// is used in the browser build and whenever CSL rendering fails.

import { type DocRecord } from './bridge';
import { icon } from './icons';
import { html, setHtml } from './html_util';
import { formatClusterPreview } from './qiqqa_incite_state';
import { clampSelection, inciteHits, moveSelection, tabTarget } from './qiqqa_incite_popup_core';
import { cslStyleChoices, renderKeyClustersWithCsl, type CslStyleChoice } from './cite_csl_bridge';
import { citeIdOf } from './csl_items_core';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';

/** The popup's style for this app session: '' = the built-in style, else an installed CSL style key. */
let sessionStyle: string | null = null;

export function openPopupInCiteModal(
  docs: DocRecord[],
  cslStyle: 'apa' | 'ieee' | 'chicago' | 'nature',
  onCite: (formatted: string, citekeys: string[], keepLabel?: boolean) => void,
  getExtra: (d: DocRecord) => DocExtraUserMeta | null = () => null,
  /** The shortcut that opens the popup in the current keymap ('' when none), for the title. */
  shortcut = '',
  preceding: readonly string[] = [],
) {
  document.getElementById('qiqqa-popup-incite')?.remove();
  const backdrop = document.createElement('div');
  backdrop.id = 'qiqqa-popup-incite';
  backdrop.className = 'qiqqa-modal-backdrop';

  let query = '';
  let selIdx = 0;
  let separateAuthor = false;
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

  let hits: DocRecord[] = [];

  const commit = async (d: DocRecord | undefined, builtin = false) => {
    if (!d) return;
    if (styleKey && !builtin) {
      // On failure the popup stays open and says why, with a button to use the built-in style,
      // so nothing is inserted in a style the user did not choose without them seeing it.
      let problem = '';
      try {
        const key = citeIdOf(d);
        const r = await renderKeyClustersWithCsl([[key]], [d], getExtra, styleKey, false);
        const text = r.citations[0]?.text.trim();
        if (text) {
          onCite(text, [key], true);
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
      separateAuthor, preceding
    );
    // onCite inserts and copies the citation, and reports whether the copy worked.
    onCite(formatted, [d.citekey], separateAuthor);
    closePopup();
  };

  /** Updates the result list, the combobox state and the Insert button in place, so the search
   * field keeps focus, caret and any IME composition while the user types or moves. */
  const renderList = () => {
    hits = inciteHits(docs, query);
    selIdx = clampSelection(selIdx, hits.length);
    const list = backdrop.querySelector<HTMLElement>('#pop-inc-results');
    if (list) {
      setHtml(
        list,
        html`${hits.map(
          (d, idx) => html`<li id="pop-inc-r${idx}" role="option" aria-selected="${String(idx === selIdx)}" data-pop-idx="${idx}">
            <div class="is-e3ec02a">${d.title} (${d.year ?? 'n.d.'})</div>
            <div class="is-775ec20">${d.authors_display} · <strong>@${d.citekey}</strong></div>
          </li>`
        )}
        ${hits.length === 0 ? html`<li role="presentation">No paper matches.</li>` : ''}`
      );
      list.querySelector(`#pop-inc-r${selIdx}`)?.scrollIntoView?.({ block: 'nearest' });
    }
    const inp = backdrop.querySelector<HTMLInputElement>('#pop-inc-input');
    inp?.setAttribute('aria-expanded', String(hits.length > 0));
    if (hits.length) inp?.setAttribute('aria-activedescendant', `pop-inc-r${selIdx}`);
    else inp?.removeAttribute('aria-activedescendant');
    const go = backdrop.querySelector<HTMLButtonElement>('#pop-inc-go');
    if (go) go.disabled = hits.length === 0;
  };

  /** Draws the whole dialog; only needed when the style list, the style or the note change. */
  const renderModal = () => {
    const builtinLabel = cslStyle.toUpperCase();
    // A dialog with a combobox and listbox, like the cite-as-you-write picker: the search field
    // owns focus and points at the highlighted paper with aria-activedescendant.
    setHtml(
      backdrop,
      html`
        <div class="is-90e6742 qiqqa-modal-window" role="dialog" aria-modal="true" aria-labelledby="pop-inc-title">
          <div class="qiqqa-modal-titlebar">
            <span id="pop-inc-title">${icon('quote', 14)} Insert a citation${shortcut ? ` (${shortcut})` : ''}</span>
            <button class="dtl-tab-close" id="pop-inc-close" aria-label="Close" title="Close">✕</button>
          </div>
          <div class="is-0e7a007">
            <div class="is-25b5288">
              <input id="pop-inc-input" type="search" value="${query}" placeholder="Author, title, year or citekey" class="is-79b228f"
                role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="pop-inc-results"
                aria-activedescendant="" aria-label="Search the library" />
              <label class="is-3707422">
                <input type="checkbox" id="pop-inc-narr" ${separateAuthor ? 'checked' : ''} ${styleKey ? 'disabled' : ''} /> Author (Year)
              </label>
              ${styleKey ? html`<span class="is-775ec20">Only the built-in style writes Author (Year).</span>` : ''}
              ${cslChoices.length
                ? html`<label class="is-3707422">Style <select id="pop-inc-style">
                    <option value="" ${styleKey === '' ? 'selected' : ''}>Built-in ${builtinLabel}</option>
                    ${cslChoices.map((c) => html`<option value="${c.key}" ${c.key === styleKey ? 'selected' : ''}>${c.title}</option>`)}
                  </select></label>`
                : ''}
            </div>
            ${note
              ? html`<div class="is-775ec20" role="alert">${note}${fallbackDoc ? html` <button class="aug-small-btn" id="pop-inc-fallback">Insert with built-in ${builtinLabel}</button>` : ''}</div>`
              : ''}
            <ul id="pop-inc-results" class="cite-picker-list" role="listbox" aria-label="Matching papers"></ul>
            <div class="is-e60c021">
              <span>Up and down arrows choose a paper, Enter inserts the citation, Esc closes.</span>
              <button class="aug-small-btn primary" id="pop-inc-go">Insert selected citation</button>
            </div>
          </div>
        </div>
      `
    );
    renderList();

    const dialog = backdrop.querySelector<HTMLElement>('[role="dialog"]');
    // Focus trap: Tab and Shift+Tab cycle through the dialog's controls and never leave it.
    dialog?.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const controls = Array.from(
        dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')
      );
      const next = tabTarget(controls.length, controls.indexOf(document.activeElement as HTMLElement), e.shiftKey);
      if (next < 0) return;
      e.preventDefault();
      controls[next].focus();
    });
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
      renderModal();
    });
    backdrop.querySelector<HTMLInputElement>('#pop-inc-narr')?.addEventListener('change', (e) => {
      separateAuthor = (e.target as HTMLInputElement).checked;
    });
    const inp = backdrop.querySelector<HTMLInputElement>('#pop-inc-input');
    inp?.focus();
    inp?.setSelectionRange(inp.value.length, inp.value.length);
    inp?.addEventListener('input', (ev) => {
      if ((ev as InputEvent).isComposing) return;
      query = inp.value;
      selIdx = 0;
      renderList();
    });
    inp?.addEventListener('keydown', (e) => {
      const moved = moveSelection(selIdx, e.key, hits.length);
      if (moved !== null && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        selIdx = moved;
        renderList();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        void commit(hits[selIdx]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closePopup();
      }
    });
    backdrop.querySelector('#pop-inc-go')?.addEventListener('click', () => void commit(hits[selIdx]));
    // One listener for the list, which is redrawn in place.
    backdrop.querySelector('#pop-inc-results')?.addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-pop-idx]');
      if (row) void commit(hits[Number(row.dataset.popIdx)]);
    });
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closePopup();
  });
  document.body.appendChild(backdrop);
  renderModal();
}
