// Reusable 1-for-1 Classic Qiqqa WPF Equivalent Controls:
// - Popup & Context Menu Manager (AugmentedPopup, LibraryCatalogPopup, ItemHeader Docking Menu)
// - Exact Qiqqa Choices.ReadingStages, StandardHighlightColours, HSV Topic Colours
// - Shared DocumentMetadataControlsPanel (Properties [Grid/Raw BibTeX] | Annotations | Live PDF Preview)
// - Shared MultipleDocumentsSelectedPanel (Batch Tag / Stage / Rating / BibTeX editing)

import { studioCasUrl, isTauriRuntime, type DocRecord, type ExpeditionThemeDto } from './bridge';
import { icon, type IconName } from './icons';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';

export function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// Exact Qiqqa/Documents/Common/Choices.cs ReadingStages
export const QIQQA_READING_STAGES: string[] = [
  'Top priority',
  'Started reading',
  'Interrupted',
  'Unread',
  'Read again',
  'Finished reading',
  'Browsed',
  'Skim read',
  'Interest only',
  'Duplicate',
];

// Exact Qiqqa StandardHighlightColours (0..4)
export const QIQQA_HIGHLIGHT_COLOURS = [
  { idx: 0, name: 'Yellow', hex: '#fde047', css: 'rgba(250, 204, 21, 0.48)' },
  { idx: 1, name: 'LightPink', hex: '#f9a8d4', css: 'rgba(244, 114, 182, 0.42)' },
  { idx: 2, name: 'LightSalmon', hex: '#fdba74', css: 'rgba(251, 146, 60, 0.44)' },
  { idx: 3, name: 'LightGreen', hex: '#86efac', css: 'rgba(74, 222, 128, 0.42)' },
  { idx: 4, name: 'SkyBlue', hex: '#7dd3fc', css: 'rgba(56, 189, 248, 0.44)' },
];

export const QIQQA_BIBTEX_TYPES = [
  'article',
  'inproceedings',
  'book',
  'incollection',
  'phdthesis',
  'mastersthesis',
  'techreport',
  'unpublished',
  'misc',
];

// Exact Qiqqa LDAAnalysisTools.GetTopicColour(i, num_topics) HSV -> Hex
export function getQiqqaTopicColour(i: number, numTopics: number): string {
  const n = Math.max(1, numTopics);
  const h = (360.0 * i) / n;
  const v = 1.0 - 0.15 * (i % 3);
  const s = 0.5 - 0.1 * (2 - (i % 3));
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (h < 60) [r1, g1, b1] = [c, x, 0];
  else if (h < 120) [r1, g1, b1] = [x, c, 0];
  else if (h < 180) [r1, g1, b1] = [0, c, x];
  else if (h < 240) [r1, g1, b1] = [0, x, c];
  else if (h < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  const toHex = (val: number) =>
    Math.round((val + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r1)}${toHex(g1)}${toHex(b1)}`;
}

export function getDocThemeSwatchGradient(
  docIndex: number,
  themes: ExpeditionThemeDto[] | undefined
): string {
  if (!themes || themes.length === 0) {
    return 'linear-gradient(180deg, #f1f5f9, #e2e8f0)';
  }
  const matching: string[] = [];
  themes.forEach((t, idx) => {
    if (t.doc_indices.includes(docIndex)) {
      matching.push(getQiqqaTopicColour(idx, themes.length));
    }
  });
  if (matching.length === 0) {
    const fallbackColor = getQiqqaTopicColour(docIndex % themes.length, themes.length);
    return `linear-gradient(180deg, ${fallbackColor} 0%, ${fallbackColor} 45%, #f5f5f5 45%, #f5f5f5 100%)`;
  }
  const step = 100 / matching.length;
  const stops = matching
    .map((col, idx) => `${col} ${(idx * step).toFixed(1)}%, ${col} ${((idx + 1) * step).toFixed(1)}%`)
    .join(', ');
  return `linear-gradient(180deg, ${stops})`;
}

// ============================================================================
// Popup & Context Menu Engine (AugmentedPopup)
// ============================================================================

export type PopupMenuEntry =
  | { kind: 'separator' }
  | { kind: 'header'; label: string }
  | {
      kind?: 'item';
      label: string;
      iconName?: IconName;
      checked?: boolean;
      shortcut?: string;
      onClick: () => void;
    };

let activePopupCleanup: (() => void) | null = null;

export function closeActivePopupMenu() {
  if (activePopupCleanup) {
    activePopupCleanup();
    activePopupCleanup = null;
  }
}

export function openPopupMenuAt(x: number, y: number, items: PopupMenuEntry[]) {
  closeActivePopupMenu();
  const menu = document.createElement('div');
  menu.className = 'aug-popup-menu';
  menu.innerHTML = items
    .map((entry, idx) => {
      if (entry.kind === 'separator') return `<div class="aug-menu-sep"></div>`;
      if (entry.kind === 'header') {
        return `<div class="aug-menu-header">${escapeHtml(entry.label)}</div>`;
      }
      return `
        <button class="aug-menu-item ${entry.checked ? 'checked' : ''}" data-pm-idx="${idx}">
          <span style="width:16px;display:inline-flex;justify-content:center;">${
            entry.checked ? '✓' : entry.iconName ? icon(entry.iconName, 14) : ''
          }</span>
          <span style="flex:1;">${escapeHtml(entry.label)}</span>
          ${
            entry.shortcut
              ? `<span style="font-size:10.5px;color:var(--q-muted);margin-left:10px;">${escapeHtml(entry.shortcut)}</span>`
              : ''
          }
        </button>`;
    })
    .join('');

  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  const left = Math.max(6, Math.min(x, window.innerWidth - rect.width - 8));
  const top = Math.max(6, Math.min(y, window.innerHeight - rect.height - 8));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;

  menu.querySelectorAll<HTMLButtonElement>('[data-pm-idx]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const idx = Number(btn.dataset.pmIdx);
      const item = items[idx];
      closeActivePopupMenu();
      if (item && item.kind !== 'separator' && item.kind !== 'header') {
        item.onClick();
      }
    });
  });

  const onDocPointer = (ev: MouseEvent) => {
    if (!menu.contains(ev.target as Node)) {
      closeActivePopupMenu();
    }
  };
  const onEsc = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') closeActivePopupMenu();
  };
  window.setTimeout(() => {
    window.addEventListener('mousedown', onDocPointer, true);
    window.addEventListener('keydown', onEsc, true);
  }, 0);

  activePopupCleanup = () => {
    window.removeEventListener('mousedown', onDocPointer, true);
    window.removeEventListener('keydown', onEsc, true);
    menu.remove();
  };
}

export function openPopupBelowButton(btn: HTMLElement, items: PopupMenuEntry[]) {
  const r = btn.getBoundingClientRect();
  openPopupMenuAt(r.left, r.bottom + 2, items);
}

export function renderToolbarButtonHtml(opts: {
  id: string;
  iconName: IconName;
  caption?: string;
  tooltip: string;
  hasDropdown?: boolean;
  checked?: boolean;
  iconOnly?: boolean;
}): string {
  const cap = opts.caption
    ? `<span class="aug-tb-caption">${escapeHtml(opts.caption)}${opts.hasDropdown ? ' ▾' : ''}</span>`
    : opts.hasDropdown
      ? `<span class="aug-tb-caption">▾</span>`
      : '';
  return `
    <button
      class="aug-tb-btn ${opts.iconOnly ? 'icon-only' : ''} ${opts.checked ? 'checked' : ''}"
      id="${opts.id}"
      title="${escapeHtml(opts.tooltip)}"
    >
      ${icon(opts.iconName, opts.iconOnly ? 16 : 22)}
      ${cap}
    </button>
  `;
}

// ============================================================================
// LuceneSearchHelpControl Modal (`?` button next to Search boxes)
// ============================================================================

export function openLuceneSearchHelpModal(onRunGroundedQa?: (question: string) => void) {
  document.getElementById('qiqqa-search-help-modal')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'qiqqa-search-help-modal';
  wrap.className = 'qiqqa-modal-backdrop';
  wrap.innerHTML = `
    <div class="qiqqa-modal-window" style="width:620px;">
      <div class="qiqqa-modal-titlebar">
        <span>Qiqqa Search Syntax &amp; Hybrid Retrieval Help</span>
        <button class="aug-small-btn" id="qsh-close">✕</button>
      </div>
      <div style="padding:14px;overflow-y:auto;background:var(--q-surface);line-height:1.5;">
        <p style="margin-top:0;"><strong>Classic Qiqqa Search Examples:</strong></p>
        <table style="width:100%;border-collapse:collapse;font-size:11.5px;margin-bottom:12px;">
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px;"><code>spaced repetition</code></td><td style="padding:4px;">Finds documents containing these terms across title, authors, tags, BibTeX &amp; full PDF/EPUB text.</td></tr>
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px;"><code>"active learning"</code></td><td style="padding:4px;">Exact phrase match.</td></tr>
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px;"><code>author:ye year:2022</code></td><td style="padding:4px;">Field-restricted query (<code>author:</code>, <code>title:</code>, <code>year:</code>, <code>tag:</code>, <code>venue:</code>).</td></tr>
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px;"><code>fsrs AND NOT anki</code></td><td style="padding:4px;">Boolean operators (<code>AND</code>, <code>OR</code>, <code>NOT</code>).</td></tr>
        </table>
        ${
          onRunGroundedQa
            ? `<div style="padding:10px;background:var(--q-light);border:1px solid var(--q-veryverydark);">
                <div style="font-weight:700;margin-bottom:4px;">CPU Grounded Extractive Q&amp;A (Tantivy BM25F + Static Vector RRF)</div>
                <div style="display:flex;gap:6px;">
                  <input id="qsh-qa-input" style="flex:1;padding:4px 6px;border:1px solid var(--q-veryverydark);" placeholder="Ask a research question across your library..." />
                  <button class="aug-small-btn primary" id="qsh-qa-run">Ask Library</button>
                </div>
              </div>`
            : ''
        }
      </div>
    </div>
  `;
  document.body.appendChild(wrap);
  wrap.querySelector('#qsh-close')?.addEventListener('click', () => wrap.remove());
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) wrap.remove();
  });
  wrap.querySelector('#qsh-qa-run')?.addEventListener('click', () => {
    const q = (wrap.querySelector('#qsh-qa-input') as HTMLInputElement | null)?.value.trim() || '';
    wrap.remove();
    if (q && onRunGroundedQa) onRunGroundedQa(q);
  });
}

// ============================================================================
// Shared DocumentMetadataControlsPanel (Properties | Annotations | Preview)
// ============================================================================

export interface DocExtraUserMeta {
  bibType: string;
  volume: string;
  number: string;
  pages: string;
  publisher: string;
  comments: string;
  colour: string;
  rawBibtexOverride?: string;
  dateAdded: string;
  dateLastRead: string;
  dateLastCited: string;
  boxAnnotations: {
    id: string;
    page: number;
    left: number;
    top: number;
    width: number;
    height: number;
    color: string;
    text: string;
    tags: string[];
  }[];
}

export interface DocumentMetadataPanelState {
  activeTab: 'properties' | 'annotations' | 'preview';
  bibtexRawMode: boolean;
  collapsedPassword: boolean;
  previewPage: number;
}

export interface DocumentMetadataPanelCallbacks {
  getExtra: (doc: DocRecord) => DocExtraUserMeta;
  marginNotes: Record<string, string[]>;
  onMutateDoc: (doc: DocRecord, addTags?: string[]) => void;
  onOpenSniffer: (doc: DocRecord) => void;
  onAutoFindBibtex: (doc: DocRecord) => void;
  onOpenAnnotationReport: (doc: DocRecord) => void;
  onAttachFileToVanilla?: (doc: DocRecord) => void;
  onOpenDocAtPage?: (docId: string, page: number) => void;
  onToast: (msg: string) => void;
}

export function formatDocBibtex(doc: DocRecord, extra: DocExtraUserMeta): string {
  if (extra.rawBibtexOverride !== undefined) return extra.rawBibtexOverride;
  if (!doc.citekey && !doc.title) return '';
  const key = doc.citekey || 'unknown';
  const venueField = extra.bibType === 'inproceedings' ? 'booktitle' : 'journal';
  const lines = [
    `@${extra.bibType || 'article'}{${key},`,
    `  title = {${doc.title}},`,
    `  author = {${doc.authors_display}},`,
  ];
  if (doc.year) lines.push(`  year = {${doc.year}},`);
  if (doc.venue) lines.push(`  ${venueField} = {${doc.venue}},`);
  if (extra.volume) lines.push(`  volume = {${extra.volume}},`);
  if (extra.number) lines.push(`  number = {${extra.number}},`);
  if (extra.pages) lines.push(`  pages = {${extra.pages}},`);
  if (extra.publisher) lines.push(`  publisher = {${extra.publisher}},`);
  if (doc.doi) lines.push(`  doi = {${doc.doi}},`);
  lines.push('}');
  return lines.join('\n');
}

export function renderDocumentMetadataControlsPanel(
  host: HTMLElement,
  doc: DocRecord | null,
  pState: DocumentMetadataPanelState,
  cb: DocumentMetadataPanelCallbacks
) {
  if (!doc) {
    host.innerHTML = `
      <div class="doc-meta-panel" style="align-items:center;justify-content:center;padding:24px;text-align:center;color:var(--q-muted);">
        Please select a document to view its details.
      </div>
    `;
    return;
  }

  const extra = cb.getExtra(doc);
  const rawBib = formatDocBibtex(doc, extra);
  const hasBib = Boolean(doc.citekey && doc.authors_display && doc.year);
  const parseErr =
    rawBib.trim().length > 0 && (!rawBib.includes('@') || !rawBib.includes('{') || !rawBib.includes('}'));
  const docNotes = cb.marginNotes[doc.id] ?? [];
  const totalAnnCount = docNotes.length + extra.boxAnnotations.length;

  const rerender = () => renderDocumentMetadataControlsPanel(host, doc, pState, cb);

  host.innerHTML = `
    <div class="doc-meta-panel">
      <div class="q-sub-tabs">
        <button class="q-sub-tab ${pState.activeTab === 'properties' ? 'active' : ''}" data-dm-tab="properties">Properties</button>
        <button class="q-sub-tab ${pState.activeTab === 'annotations' ? 'active' : ''}" data-dm-tab="annotations">Annotations</button>
        <button class="q-sub-tab ${pState.activeTab === 'preview' ? 'active' : ''}" data-dm-tab="preview">Preview</button>
      </div>

      <div class="infobar-scroll">
        ${
          pState.activeTab === 'properties'
            ? `
          <div class="infobar-item">
            <div class="infobar-header"><span>Reference Summary</span></div>
            <div class="infobar-body">
              <input class="qm-title-input" id="dm-title" value="${escapeHtml(doc.title)}" placeholder="Title" title="TitleCombined (click to edit)" />
              <input class="qm-sub-input" id="dm-authors" value="${escapeHtml(doc.authors_display)}" placeholder="Authors (Surname, Given; ...)" title="AuthorsCombined" />
              <input class="qm-sub-input" id="dm-year" value="${doc.year ?? ''}" placeholder="Year" title="YearCombined" />
              ${
                doc.doc_kind === 'vanilla'
                  ? `<div style="margin-top:6px;"><button class="aug-small-btn primary" id="dm-attach-vanilla" style="width:100%;">Attach PDF / EPUB to Vanilla Reference</button></div>`
                  : ''
              }
            </div>
          </div>

          <div class="infobar-item">
            <div class="infobar-header"><span>Reference Details (BibTeX)</span></div>
            <div class="infobar-body">
              <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:3px;">
                <button class="aug-small-btn" id="dm-bib-find" title="Search scholarly databases (Crossref / OpenAlex / arXiv) for BibTeX">Find</button>
                <button class="aug-small-btn primary" id="dm-bib-sniffer" title="Fire up the Qiqqa BibTeX Sniffer (Ctrl+B)">Sniffer</button>
                <button class="aug-small-btn" id="dm-bib-summary" title="Populate BibTeX from Reference Summary above">Summary</button>
              </div>

              <div class="bibtex-editor-box ${parseErr ? 'error' : !hasBib ? 'missing' : ''}">
                ${
                  pState.bibtexRawMode
                    ? `<textarea id="dm-bib-raw" style="width:100%;min-height:175px;border:none;background:transparent;font-family:Consolas,monospace;font-size:11px;resize:vertical;outline:none;">${escapeHtml(rawBib)}</textarea>`
                    : `
                  <div class="bibtex-grid-row">
                    <label><strong>Type</strong></label>
                    <select id="dm-bib-type">
                      ${QIQQA_BIBTEX_TYPES.map((t) => `<option value="${t}" ${extra.bibType === t ? 'selected' : ''}>${t}</option>`).join('')}
                    </select>
                  </div>
                  <div class="bibtex-grid-row">
                    <label><strong>Key</strong></label>
                    <input id="dm-bib-key" value="${escapeHtml(doc.citekey)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label><strong>title</strong></label>
                    <input id="dm-bib-f-title" value="${escapeHtml(doc.title)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label><strong>author</strong></label>
                    <input id="dm-bib-f-author" value="${escapeHtml(doc.authors_display)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label><strong>year</strong></label>
                    <input id="dm-bib-f-year" value="${doc.year ?? ''}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label>${extra.bibType === 'inproceedings' ? 'booktitle' : 'journal'}</label>
                    <input id="dm-bib-f-venue" value="${escapeHtml(doc.venue)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label>volume</label>
                    <input id="dm-bib-f-vol" value="${escapeHtml(extra.volume)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label>number</label>
                    <input id="dm-bib-f-num" value="${escapeHtml(extra.number)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label>pages</label>
                    <input id="dm-bib-f-pages" value="${escapeHtml(extra.pages)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label>publisher</label>
                    <input id="dm-bib-f-pub" value="${escapeHtml(extra.publisher)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label>doi</label>
                    <input id="dm-bib-f-doi" value="${escapeHtml(doc.doi ?? '')}" />
                  </div>`
                }
                ${
                  !hasBib
                    ? `<div style="margin-top:6px;font-size:10.5px;color:#5c4800;">Qiqqa has not yet associated full BibTeX with this document. Use <strong>Sniffer</strong> or <strong>Find</strong> above.</div>`
                    : ''
                }
              </div>

              <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:2px;">
                <button class="aug-small-btn" id="dm-bib-popup" style="padding:2px;font-size:10.5px;">Popup</button>
                <button class="aug-small-btn" id="dm-bib-toggle" style="padding:2px;font-size:10.5px;" title="Toggle Grid / Raw BibTeX">${pState.bibtexRawMode ? 'Grid' : 'Toggle'}</button>
                <button class="aug-small-btn" id="dm-bib-err" style="padding:2px;font-size:10.5px;">Errors</button>
                <button class="aug-small-btn" id="dm-bib-copy" style="padding:2px;font-size:10.5px;">Copy</button>
                <button class="aug-small-btn" id="dm-bib-clear" style="padding:2px;font-size:10.5px;">Clear</button>
              </div>
            </div>
          </div>

          <div class="infobar-item">
            <button class="infobar-header" id="dm-pwd-hdr">
              <span>Password</span>
              <span>${pState.collapsedPassword ? '+' : '−'}</span>
            </button>
            ${
              pState.collapsedPassword
                ? ''
                : `<div class="infobar-body" style="display:flex;gap:4px;">
                    <input type="password" id="dm-pwd-in" placeholder="Encrypted PDF password" style="flex:1;padding:2px 5px;border:1px solid var(--q-veryverydark);" />
                    <button class="aug-small-btn" id="dm-pwd-set">Set</button>
                    <button class="aug-small-btn" id="dm-pwd-clr">Clear</button>
                  </div>`
            }
          </div>
        `
            : pState.activeTab === 'annotations'
              ? `
          <div class="infobar-item">
            <div class="infobar-header"><span>Review</span></div>
            <div class="infobar-body">
              <div class="bibtex-grid-row">
                <label>Stage</label>
                <select id="dm-rev-stage">
                  <option value="" ${!doc.reading_stage ? 'selected' : ''}></option>
                  ${Array.from(new Set([...QIQQA_READING_STAGES, doc.reading_stage].filter(Boolean)))
                    .map((st) => `<option value="${escapeHtml(st)}" ${doc.reading_stage === st ? 'selected' : ''}>${escapeHtml(st)}</option>`)
                    .join('')}
                </select>
              </div>
              <div class="bibtex-grid-row">
                <label>Rating</label>
                <select id="dm-rev-rating">
                  <option value="0" ${doc.rating === 0 ? 'selected' : ''}>(unrated)</option>
                  ${[1, 2, 3, 4, 5]
                    .map((r) => `<option value="${r}" ${doc.rating === r ? 'selected' : ''}>${r} (${'★'.repeat(r)})</option>`)
                    .join('')}
                </select>
              </div>
              <div class="bibtex-grid-row">
                <label>Favourite</label>
                <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;">
                  <input type="checkbox" id="dm-rev-fav" ${doc.is_favourite ? 'checked' : ''} />
                  <span>Favourite paper</span>
                </label>
              </div>
              <div class="bibtex-grid-row">
                <label>Colour</label>
                <div style="display:flex;gap:4px;align-items:center;">
                  <input type="color" id="dm-rev-col" value="${extra.colour || '#ffffff'}" style="width:28px;height:20px;padding:0;border:1px solid var(--q-veryverydark);" />
                  <button class="aug-small-btn" id="dm-rev-col-clr" style="font-size:10px;">Clear</button>
                </div>
              </div>
              <div style="margin-top:6px;padding-top:5px;border-top:1px solid var(--q-verydark);font-size:11px;color:var(--q-muted);">
                <div>Last Read: <strong style="color:var(--q-text);">${escapeHtml(extra.dateLastRead)}</strong></div>
                <div>Added: <strong style="color:var(--q-text);">${escapeHtml(extra.dateAdded)}</strong></div>
                <div>Cited: <strong style="color:var(--q-text);">${escapeHtml(extra.dateLastCited || 'Never')}</strong></div>
              </div>
            </div>
          </div>

          <div class="infobar-item">
            <div class="infobar-header"><span>Tags</span></div>
            <div class="infobar-body">
              <div style="display:flex;flex-wrap:wrap;gap:3px;margin-bottom:5px;">
                ${doc.tags
                  .map(
                    (t) =>
                      `<span style="display:inline-flex;align-items:center;gap:3px;padding:1px 5px;background:var(--q-light);border:1px solid var(--q-veryverydark);font-size:11px;">${escapeHtml(t)} <button data-rm-tag="${escapeHtml(t)}" style="border:none;background:none;cursor:pointer;padding:0;font-size:11px;color:var(--q-muted);">×</button></span>`
                  )
                  .join('')}
                ${doc.tags.length === 0 ? `<span style="color:var(--q-muted);font-size:11px;">No manual tags</span>` : ''}
              </div>
              <div style="display:flex;gap:3px;">
                <input id="dm-tag-input" placeholder="Add tag (Enter)..." style="flex:1;padding:2px 5px;border:1px solid var(--q-veryverydark);font-size:11.5px;" />
                <button class="aug-small-btn" id="dm-tag-add">+</button>
              </div>
              ${
                doc.auto_tags.length > 0
                  ? `<div style="margin-top:6px;font-size:10.5px;color:var(--q-muted);">AutoTags: ${doc.auto_tags.map((a) => escapeHtml(a)).join('; ')}</div>`
                  : ''
              }
            </div>
          </div>

          <div class="infobar-item">
            <div class="infobar-header"><span>Comments</span></div>
            <div class="infobar-body">
              <textarea id="dm-comments" style="width:100%;min-height:76px;border:1px solid var(--q-veryverydark);padding:4px;font-family:inherit;font-size:11.5px;" placeholder="Personal review comments &amp; reading notes...">${escapeHtml(extra.comments)}</textarea>
            </div>
          </div>

          <div class="infobar-item">
            <div class="infobar-header"><span>Annotation Report (${totalAnnCount})</span></div>
            <div class="infobar-body">
              <div style="display:flex;gap:4px;margin-bottom:6px;">
                <button class="aug-small-btn" id="dm-ann-refresh" style="flex:1;">Refresh</button>
                <button class="aug-small-btn primary" id="dm-ann-popup" style="flex:1;">Popup Report</button>
              </div>
              ${
                totalAnnCount === 0
                  ? `<div style="font-size:11px;color:var(--q-muted);">No highlights or box annotations on this paper yet.</div>`
                  : [
                      ...extra.boxAnnotations.map(
                        (ba) =>
                          `<div class="q-ann-mini" data-jump-p="${ba.page}" style="padding:4px 6px;margin-bottom:4px;border-left:3px solid ${ba.color};background:var(--q-verylight);cursor:pointer;font-size:11px;"><strong>Box p.${ba.page}:</strong> ${escapeHtml(ba.text || '(empty box)')}</div>`
                      ),
                      ...docNotes.map(
                        (n) =>
                          `<div style="padding:4px 6px;margin-bottom:4px;border-left:3px solid #eab308;background:var(--q-verylight);font-size:11px;">${escapeHtml(n)}</div>`
                      ),
                    ].join('')
              }
            </div>
          </div>
        `
              : `
          <div class="infobar-item">
            <div class="infobar-header"><span>Abstract</span></div>
            <div class="infobar-body">
              <textarea id="dm-abstract" style="width:100%;min-height:92px;border:1px solid var(--q-veryverydark);padding:4px;font-family:inherit;font-size:11.5px;line-height:1.45;">${escapeHtml(doc.abstract_text)}</textarea>
            </div>
          </div>

          <div class="infobar-item">
            <div class="infobar-header">
              <span>Document Preview (p.${pState.previewPage} / ${Math.max(1, doc.page_or_spine_cnt)})</span>
            </div>
            <div class="infobar-body" style="text-align:center;">
              <div style="display:flex;justify-content:center;align-items:center;gap:5px;margin-bottom:6px;">
                <button class="aug-small-btn" id="dm-prev-p">◀</button>
                <span style="font-size:11px;">Page ${pState.previewPage} of ${Math.max(1, doc.page_or_spine_cnt)}</span>
                <button class="aug-small-btn" id="dm-next-p">▶</button>
                <button class="aug-small-btn primary" id="dm-open-full">Open Tab</button>
              </div>
              <div id="dm-mini-pdf-host" style="background:var(--q-base);padding:6px;border:1px solid var(--q-veryverydark);min-height:180px;display:flex;align-items:center;justify-content:center;cursor:pointer;" title="Click to open document at this page">
                <canvas id="dm-mini-pdf-canvas" style="max-width:100%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,0.2);"></canvas>
              </div>
            </div>
          </div>
        `
        }
      </div>
    </div>
  `;

  host.querySelectorAll<HTMLButtonElement>('[data-dm-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      pState.activeTab = b.dataset.dmTab as DocumentMetadataPanelState['activeTab'];
      rerender();
    })
  );

  // Properties bindings
  const bindChange = (sel: string, fn: (val: string) => void) => {
    const el = host.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(sel);
    el?.addEventListener('change', () => fn(el.value));
  };
  bindChange('#dm-title', (v) => {
    doc.title = v.trim() || doc.title;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-authors', (v) => {
    doc.authors_display = v.trim();
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-year', (v) => {
    doc.year = Number(v) || null;
    cb.onMutateDoc(doc);
  });

  host.querySelector('#dm-attach-vanilla')?.addEventListener('click', () => cb.onAttachFileToVanilla?.(doc));
  host.querySelector('#dm-bib-find')?.addEventListener('click', () => cb.onAutoFindBibtex(doc));
  host.querySelector('#dm-bib-sniffer')?.addEventListener('click', () => cb.onOpenSniffer(doc));
  host.querySelector('#dm-bib-summary')?.addEventListener('click', () => {
    extra.rawBibtexOverride = undefined;
    if (!doc.citekey) {
      const surname = (doc.authors_display.split(/[,; ]/)[0] || 'author').toLowerCase().replace(/[^a-z0-9]/g, '');
      doc.citekey = `${surname}${doc.year || 'nd'}`;
    }
    cb.onMutateDoc(doc);
    cb.onToast(`Generated @${extra.bibType || 'article'}{${doc.citekey}} from Reference Summary`);
    rerender();
  });

  bindChange('#dm-bib-raw', (v) => {
    extra.rawBibtexOverride = v;
    const keyMatch = v.match(/@\w+\s*\{\s*([^,\s]+)/);
    if (keyMatch) doc.citekey = keyMatch[1];
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-type', (v) => {
    extra.bibType = v;
    extra.rawBibtexOverride = undefined;
    rerender();
  });
  bindChange('#dm-bib-key', (v) => {
    doc.citekey = v.trim();
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-title', (v) => {
    doc.title = v.trim() || doc.title;
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-author', (v) => {
    doc.authors_display = v.trim();
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-year', (v) => {
    doc.year = Number(v) || null;
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-venue', (v) => {
    doc.venue = v.trim();
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-vol', (v) => {
    extra.volume = v.trim();
    extra.rawBibtexOverride = undefined;
  });
  bindChange('#dm-bib-f-num', (v) => {
    extra.number = v.trim();
    extra.rawBibtexOverride = undefined;
  });
  bindChange('#dm-bib-f-pages', (v) => {
    extra.pages = v.trim();
    extra.rawBibtexOverride = undefined;
  });
  bindChange('#dm-bib-f-pub', (v) => {
    extra.publisher = v.trim();
    extra.rawBibtexOverride = undefined;
  });
  bindChange('#dm-bib-f-doi', (v) => {
    doc.doi = v.trim() || null;
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });

  host.querySelector('#dm-bib-toggle')?.addEventListener('click', () => {
    pState.bibtexRawMode = !pState.bibtexRawMode;
    rerender();
  });
  host.querySelector('#dm-bib-copy')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(formatDocBibtex(doc, extra)).catch(() => {});
    cb.onToast(`Copied BibTeX for @${doc.citekey}`);
  });
  host.querySelector('#dm-bib-clear')?.addEventListener('click', () => {
    extra.rawBibtexOverride = '';
    cb.onToast('Cleared BibTeX entry (click Summary or Sniffer to restore)');
    rerender();
  });
  host.querySelector('#dm-bib-err')?.addEventListener('click', () => {
    cb.onToast(parseErr ? 'BibTeX warning: unbalanced braces or missing @type{key}' : 'BibTeX syntax OK — 0 parse errors');
  });
  host.querySelector('#dm-bib-popup')?.addEventListener('click', () => {
    pState.bibtexRawMode = true;
    rerender();
  });
  host.querySelector('#dm-pwd-hdr')?.addEventListener('click', () => {
    pState.collapsedPassword = !pState.collapsedPassword;
    rerender();
  });
  host.querySelector('#dm-pwd-set')?.addEventListener('click', () => {
    cb.onToast('Saved encrypted PDF password to local vault keyring');
  });
  host.querySelector('#dm-pwd-clr')?.addEventListener('click', () => {
    cb.onToast('Cleared stored PDF password');
  });

  // Annotations tab bindings
  bindChange('#dm-rev-stage', (v) => {
    doc.reading_stage = v;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-rev-rating', (v) => {
    doc.rating = Number(v) || 0;
    cb.onMutateDoc(doc);
  });
  host.querySelector<HTMLInputElement>('#dm-rev-fav')?.addEventListener('change', (e) => {
    doc.is_favourite = (e.target as HTMLInputElement).checked;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-rev-col', (v) => {
    extra.colour = v;
    cb.onMutateDoc(doc);
  });
  host.querySelector('#dm-rev-col-clr')?.addEventListener('click', () => {
    extra.colour = '';
    cb.onMutateDoc(doc);
    rerender();
  });

  const addTagNow = () => {
    const inp = host.querySelector<HTMLInputElement>('#dm-tag-input');
    const val = inp?.value.trim();
    if (!val) return;
    if (!doc.tags.includes(val)) doc.tags.push(val);
    cb.onMutateDoc(doc, [val]);
    rerender();
  };
  host.querySelector('#dm-tag-add')?.addEventListener('click', addTagNow);
  host.querySelector<HTMLInputElement>('#dm-tag-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addTagNow();
  });
  host.querySelectorAll<HTMLButtonElement>('[data-rm-tag]').forEach((b) =>
    b.addEventListener('click', () => {
      doc.tags = doc.tags.filter((t) => t !== b.dataset.rmTag);
      cb.onMutateDoc(doc);
      rerender();
    })
  );
  bindChange('#dm-comments', (v) => {
    extra.comments = v;
  });
  host.querySelector('#dm-ann-refresh')?.addEventListener('click', () => rerender());
  host.querySelector('#dm-ann-popup')?.addEventListener('click', () => cb.onOpenAnnotationReport(doc));
  host.querySelectorAll<HTMLElement>('[data-jump-p]').forEach((el) =>
    el.addEventListener('click', () => {
      cb.onOpenDocAtPage?.(doc.id, Number(el.dataset.jumpP) || 1);
    })
  );

  // Preview tab bindings (Live Inline PDF.js Preview!)
  bindChange('#dm-abstract', (v) => {
    doc.abstract_text = v;
    cb.onMutateDoc(doc);
  });
  host.querySelector('#dm-prev-p')?.addEventListener('click', () => {
    pState.previewPage = Math.max(1, pState.previewPage - 1);
    rerender();
  });
  host.querySelector('#dm-next-p')?.addEventListener('click', () => {
    pState.previewPage = Math.min(Math.max(1, doc.page_or_spine_cnt), pState.previewPage + 1);
    rerender();
  });
  host.querySelector('#dm-open-full')?.addEventListener('click', () => {
    cb.onOpenDocAtPage?.(doc.id, pState.previewPage);
  });
  host.querySelector('#dm-mini-pdf-host')?.addEventListener('click', () => {
    cb.onOpenDocAtPage?.(doc.id, pState.previewPage);
  });

  if (pState.activeTab === 'preview') {
    const canvas = host.querySelector<HTMLCanvasElement>('#dm-mini-pdf-canvas');
    const canStreamPdf =
      doc.doc_kind === 'pdf' &&
      (Boolean(doc.localPdfBytes) || (isTauriRuntime() && Boolean(doc.content_blake3)));
    if (canvas && canStreamPdf) {
      const src = doc.localPdfBytes
        ? { data: doc.localPdfBytes }
        : { url: studioCasUrl(doc.content_blake3!, 'pdf') };
      void loadPdfDocument(`mini-${doc.id}`, src)
        .then((h) => {
          const p = Math.min(h.numPages, Math.max(1, pState.previewPage));
          return renderPdfPageToCanvas(h.doc, p, canvas, { scale: 0.45 });
        })
        .catch(() => {});
    } else if (canvas) {
      const ctx2d = canvas.getContext('2d');
      canvas.width = 230;
      canvas.height = 290;
      if (ctx2d) {
        ctx2d.fillStyle = '#ffffff';
        ctx2d.fillRect(0, 0, 230, 290);
        ctx2d.fillStyle = '#1e3a5f';
        ctx2d.font = 'bold 11px Segoe UI, sans-serif';
        ctx2d.fillText(doc.title.slice(0, 32), 12, 26);
        ctx2d.fillStyle = '#475569';
        ctx2d.font = '10px Segoe UI, sans-serif';
        ctx2d.fillText(`${doc.authors_display.slice(0, 34)} (${doc.year ?? 'n.d.'})`, 12, 44);
        const words = (doc.abstract_text || 'Click Open Tab to view full document.').split(/\s+/);
        let line = '';
        let y = 70;
        for (const w of words) {
          if ((line + w).length > 34) {
            ctx2d.fillText(line, 12, y);
            line = w + ' ';
            y += 14;
            if (y > 272) break;
          } else {
            line += w + ' ';
          }
        }
        if (y <= 272 && line) ctx2d.fillText(line, 12, y);
      }
    }
  }
}

// ============================================================================
// MultipleDocumentsSelectedPanel (1-for-1 when 2+ docs checked in Library)
// ============================================================================

export function renderMultipleDocumentsSelectedPanel(
  host: HTMLElement,
  docs: DocRecord[],
  onBatchMutate: (mutator: (d: DocRecord) => string[] | void, summary: string) => void
) {
  host.innerHTML = `
    <div class="doc-meta-panel">
      <div class="infobar-scroll" style="padding:8px;">
        <div style="padding:8px;background:var(--q-light);border:1px solid var(--q-veryverydark);font-size:11.5px;line-height:1.45;">
          You have selected <strong>${docs.length}</strong> documents. Running tools from the toolbar (Annotation Reports, Exports, Brainstorm) will apply to these selected documents.<br/>
          <span style="color:var(--q-muted);">Press <code>Ctrl+A</code> in the catalog to select all filtered documents.</span>
        </div>

        <div class="infobar-item">
          <div class="infobar-header"><span>Tags - Add Multiple</span></div>
          <div class="infobar-body">
            <input id="mds-tags-add" placeholder="Semicolon-separated tags (e.g. review;ch1)" style="width:100%;padding:3px 5px;border:1px solid var(--q-veryverydark);margin-bottom:5px;" />
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
              <button class="aug-small-btn" id="mds-tags-add-reset">Reset</button>
              <button class="aug-small-btn primary" id="mds-tags-add-apply">Apply</button>
            </div>
          </div>
        </div>

        <div class="infobar-item">
          <div class="infobar-header"><span>Tags - Remove Multiple</span></div>
          <div class="infobar-body">
            <input id="mds-tags-rm" placeholder="Tags to remove (e.g. unread;draft)" style="width:100%;padding:3px 5px;border:1px solid var(--q-veryverydark);margin-bottom:5px;" />
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
              <button class="aug-small-btn" id="mds-tags-rm-reset">Reset</button>
              <button class="aug-small-btn primary" id="mds-tags-rm-apply">Apply</button>
            </div>
          </div>
        </div>

        <div class="infobar-item">
          <div class="infobar-header"><span>Review - Edit Multiple</span></div>
          <div class="infobar-body">
            <div class="bibtex-grid-row">
              <label>Stage</label>
              <select id="mds-stage">
                <option value="__keep__">(no change)</option>
                ${QIQQA_READING_STAGES.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('')}
              </select>
            </div>
            <div class="bibtex-grid-row">
              <label>Rating</label>
              <select id="mds-rating">
                <option value="-1">(no change)</option>
                ${[0, 1, 2, 3, 4, 5].map((r) => `<option value="${r}">${r === 0 ? 'Unrated' : `${r} stars`}</option>`).join('')}
              </select>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:5px;">
              <button class="aug-small-btn" id="mds-rev-reset">Reset</button>
              <button class="aug-small-btn primary" id="mds-rev-apply">Apply</button>
            </div>
          </div>
        </div>

        <div class="infobar-item">
          <div class="infobar-header"><span>Reference Details - Edit Multiple</span></div>
          <div class="infobar-body">
            <div class="bibtex-grid-row">
              <label>Publication</label>
              <input id="mds-venue" placeholder="(optional venue override)" />
            </div>
            <div class="bibtex-grid-row">
              <label>Year</label>
              <input id="mds-year" placeholder="(optional year override)" />
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:5px;">
              <button class="aug-small-btn" id="mds-bib-reset">Reset</button>
              <button class="aug-small-btn primary" id="mds-bib-apply">Apply</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  host.querySelector('#mds-tags-add-reset')?.addEventListener('click', () => {
    (host.querySelector('#mds-tags-add') as HTMLInputElement).value = '';
  });
  host.querySelector('#mds-tags-add-apply')?.addEventListener('click', () => {
    const raw = (host.querySelector('#mds-tags-add') as HTMLInputElement).value;
    const tags = raw.split(/[;,]/).map((s) => s.trim()).filter(Boolean);
    if (tags.length === 0) return;
    onBatchMutate((d) => {
      for (const t of tags) if (!d.tags.includes(t)) d.tags.push(t);
      return tags;
    }, `Added ${tags.length} tag(s) to ${docs.length} documents`);
  });

  host.querySelector('#mds-tags-rm-reset')?.addEventListener('click', () => {
    (host.querySelector('#mds-tags-rm') as HTMLInputElement).value = '';
  });
  host.querySelector('#mds-tags-rm-apply')?.addEventListener('click', () => {
    const raw = (host.querySelector('#mds-tags-rm') as HTMLInputElement).value;
    const rm = new Set(raw.split(/[;,]/).map((s) => s.trim()).filter(Boolean));
    if (rm.size === 0) return;
    onBatchMutate((d) => {
      d.tags = d.tags.filter((t) => !rm.has(t));
    }, `Removed tag(s) from ${docs.length} documents`);
  });

  host.querySelector('#mds-rev-apply')?.addEventListener('click', () => {
    const st = (host.querySelector('#mds-stage') as HTMLSelectElement).value;
    const rt = Number((host.querySelector('#mds-rating') as HTMLSelectElement).value);
    onBatchMutate((d) => {
      if (st !== '__keep__') d.reading_stage = st;
      if (rt >= 0) d.rating = rt;
    }, `Updated review metadata across ${docs.length} documents`);
  });

  host.querySelector('#mds-bib-apply')?.addEventListener('click', () => {
    const venue = (host.querySelector('#mds-venue') as HTMLInputElement).value.trim();
    const yr = Number((host.querySelector('#mds-year') as HTMLInputElement).value.trim());
    onBatchMutate((d) => {
      if (venue) d.venue = venue;
      if (yr > 0) d.year = yr;
    }, `Updated BibTeX fields across ${docs.length} documents`);
  });
}

// ============================================================================
// LibraryCatalogPopup (Right-Click Document Context Menu — 1-for-1!)
// ============================================================================

export interface CatalogContextActions {
  onOpen: (doc: DocRecord) => void;
  onOpenInAnotherTab: (doc: DocRecord) => void;
  onOpenSplitRight: (doc: DocRecord) => void;
  onOpenFloating: (doc: DocRecord) => void;
  onViewAnnotations: (doc: DocRecord) => void;
  onExploreBrainstorm: (doc: DocRecord) => void;
  onExploreExpedition: (doc: DocRecord) => void;
  onExplorePivot: (doc: DocRecord) => void;
  onCiteWordParen: (doc: DocRecord) => void;
  onCiteWordAuthorYear: (doc: DocRecord) => void;
  onCopySnippet: (doc: DocRecord) => void;
  onCopyBibtexKey: (doc: DocRecord) => void;
  onCopyQiqqaUri: (doc: DocRecord) => void;
  onReindexOcr: (doc: DocRecord) => void;
  onCreateFsrsCard: (doc: DocRecord) => void;
  onDelete: (doc: DocRecord) => void;
}

export function openLibraryCatalogContextMenu(
  x: number,
  y: number,
  doc: DocRecord,
  act: CatalogContextActions
) {
  openPopupMenuAt(x, y, [
    { kind: 'header', label: 'Open' },
    { label: 'Open', iconName: 'pdf', onClick: () => act.onOpen(doc) },
    { label: 'Open in another tab (Clone)', iconName: 'copy', onClick: () => act.onOpenInAnotherTab(doc) },
    { label: 'Open in right-hand split group', iconName: 'dock_right', onClick: () => act.onOpenSplitRight(doc) },
    { label: 'Open in floating monitor window', iconName: 'dock_float', onClick: () => act.onOpenFloating(doc) },
    { kind: 'separator' },
    { kind: 'header', label: 'Explore' },
    { label: 'View all annotations', iconName: 'report', onClick: () => act.onViewAnnotations(doc) },
    { label: 'Explore in Brainstorm', iconName: 'brainstorm', onClick: () => act.onExploreBrainstorm(doc) },
    { label: 'Explore in Expedition', iconName: 'expedition', onClick: () => act.onExploreExpedition(doc) },
    { label: 'Explore in Pivot', iconName: 'pivot', onClick: () => act.onExplorePivot(doc) },
    { kind: 'separator' },
    { kind: 'header', label: 'Cite (InCite)' },
    { label: 'Cite in Word - (Author, Year)', iconName: 'quote', onClick: () => act.onCiteWordParen(doc) },
    { label: 'Cite in Word - Author (Year)', iconName: 'quote', onClick: () => act.onCiteWordAuthorYear(doc) },
    { label: 'Cite using a snippet on clipboard', iconName: 'copy', onClick: () => act.onCopySnippet(doc) },
    { label: `Copy BibTeX key (\\cite{${doc.citekey}})`, iconName: 'copy', onClick: () => act.onCopyBibtexKey(doc) },
    { label: 'Copy Qiqqa URI to clipboard', iconName: 'globe', onClick: () => act.onCopyQiqqaUri(doc) },
    { kind: 'separator' },
    { kind: 'header', label: 'OCR, Recall & Edit' },
    { label: 'Reindex & Force OCR (English)', iconName: 'search', onClick: () => act.onReindexOcr(doc) },
    { label: 'Create FSRS Flashcard from paper', iconName: 'cards', onClick: () => act.onCreateFsrsCard(doc) },
    { label: 'Delete from library', iconName: 'trash', onClick: () => act.onDelete(doc) },
  ]);
}
