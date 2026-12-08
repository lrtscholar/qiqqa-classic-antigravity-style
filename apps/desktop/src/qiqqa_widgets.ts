// Reusable 1-for-1 Classic Qiqqa WPF Equivalent Controls:
// - Popup & Context Menu Manager (AugmentedPopup, LibraryCatalogPopup, ItemHeader Docking Menu)
// - Exact Qiqqa Choices.ReadingStages, StandardHighlightColours, HSV Topic Colours
// - Shared DocumentMetadataControlsPanel (Properties [Grid/Raw BibTeX] | Annotations | Live PDF Preview)
// - Shared MultipleDocumentsSelectedPanel (Batch Tag / Stage / Rating / BibTeX editing)

import { studioCasUrl, isTauriRuntime, type DocRecord, type ExpeditionThemeDto } from './bridge';
import { icon, type IconName } from './icons';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';
import type { PersistedDeepOcrPage } from './deep_ocr_core';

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

import { getOrBuildSyntheticPdfBytes } from './synthetic_pdf';
import { copyTextReporting } from './copy_text';

// 12 Curated Semantic Highlight & Box Annotation Colours (2.4x Classic Qiqqa's 5 colours!)
// Indices 0..4 preserve exact Classic Qiqqa compatibility; 5..11 add rich academic semantics.
export interface QiqqaHighlightColourDef {
  idx: number;
  name: string;
  semanticLabel: string;
  hex: string;
  css: string;
  borderHex: string;
}

export const QIQQA_HIGHLIGHT_COLOURS: QiqqaHighlightColourDef[] = [
  { idx: 0, name: 'Classic Yellow', semanticLabel: 'Key Claim', hex: '#fde047', css: 'rgba(250, 204, 21, 0.44)', borderHex: '#ca8a04' },
  { idx: 1, name: 'Classic Pink', semanticLabel: 'Important', hex: '#f9a8d4', css: 'rgba(244, 114, 182, 0.40)', borderHex: '#db2777' },
  { idx: 2, name: 'Classic Salmon', semanticLabel: 'Context', hex: '#fdba74', css: 'rgba(251, 146, 60, 0.42)', borderHex: '#ea580c' },
  { idx: 3, name: 'Classic Green', semanticLabel: 'Methodology', hex: '#86efac', css: 'rgba(74, 222, 128, 0.40)', borderHex: '#16a34a' },
  { idx: 4, name: 'Classic Sky Blue', semanticLabel: 'Definition', hex: '#7dd3fc', css: 'rgba(56, 189, 248, 0.42)', borderHex: '#0284c7' },
  { idx: 5, name: 'Warm Amber', semanticLabel: 'Result / Data', hex: '#fcd34d', css: 'rgba(245, 158, 11, 0.42)', borderHex: '#d97706' },
  { idx: 6, name: 'Soft Lavender', semanticLabel: 'Equation / Theory', hex: '#c4b5fd', css: 'rgba(167, 139, 250, 0.40)', borderHex: '#7c3aed' },
  { idx: 7, name: 'Crisp Cyan', semanticLabel: 'Dataset / Code', hex: '#67e8f9', css: 'rgba(6, 182, 212, 0.38)', borderHex: '#0891b2' },
  { idx: 8, name: 'Academic Lime', semanticLabel: 'Evidence', hex: '#bef264', css: 'rgba(132, 204, 22, 0.40)', borderHex: '#65a30d' },
  { idx: 9, name: 'Coral Rose', semanticLabel: 'Critique / Caveat', hex: '#fda4af', css: 'rgba(244, 63, 94, 0.36)', borderHex: '#e11d48' },
  { idx: 10, name: 'Orchid Violet', semanticLabel: 'Future Work', hex: '#e879f9', css: 'rgba(217, 70, 239, 0.34)', borderHex: '#a21caf' },
  { idx: 11, name: 'Emerald Mint', semanticLabel: 'To Cite', hex: '#6ee7b7', css: 'rgba(16, 185, 129, 0.38)', borderHex: '#059669' },
];

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16) || 56;
  const g = parseInt(clean.slice(2, 4), 16) || 189;
  const b = parseInt(clean.slice(4, 6), 16) || 248;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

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
  // No themes computed yet, or the paper belongs to none: no bar (never imply a membership).
  if (!themes || themes.length === 0) return '';
  const matching: string[] = [];
  themes.forEach((t, idx) => {
    if (t.doc_indices.includes(docIndex)) {
      matching.push(getQiqqaTopicColour(idx, themes.length));
    }
  });
  if (matching.length === 0) return '';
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
      swatchHex?: string;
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
      const lead = entry.swatchHex
        ? `<span style="width:13px;height:13px;border-radius:3px;background:${escapeHtml(entry.swatchHex)};border:1px solid rgba(0,0,0,0.3);display:inline-block;"></span>`
        : `<span style="width:16px;display:inline-flex;justify-content:center;">${
            entry.checked ? '✓' : entry.iconName ? icon(entry.iconName, 14) : ''
          }</span>`;
      return `
        <button class="aug-menu-item ${entry.checked ? 'checked' : ''}" data-pm-idx="${idx}">
          ${lead}
          <span style="flex:1;">${escapeHtml(entry.label)}</span>
          ${
            entry.shortcut
              ? `<span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);margin-left:10px;">${escapeHtml(entry.shortcut)}</span>`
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
    <div class="qiqqa-modal-window" style="width:660px;">
      <div class="qiqqa-modal-titlebar">
        <span>Qiqqa Search Query Parser &amp; Hybrid Retrieval Help (Manual Ch. 5)</span>
        <button class="aug-small-btn" id="qsh-close">✕</button>
      </div>
      <div style="padding:14px;overflow-y:auto;background:var(--q-surface);line-height:1.5;">
        <p style="margin-top:0;"><strong>Full Qiqqa Query Syntax (Terms, Fields, Wildcards, Fuzzies, Proximity, Ranges &amp; Boosts):</strong></p>
        <table style="width:100%;border-collapse:collapse;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-bottom:12px;">
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px 6px;"><code>"active learning"</code></td><td style="padding:4px 6px;">Exact phrase match across PDF/EPUB text, BibTeX &amp; annotations.</td></tr>
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px 6px;"><code>author:ye year:[2020 TO 2025]</code></td><td style="padding:4px 6px;">Fielded search (<code>title:</code>, <code>author:</code>, <code>year:</code>, <code>tag:</code>, <code>annotation:</code>, <code>bibtex:</code>, <code>comment:</code>) + inclusive <code>[A TO B]</code> / exclusive <code>{A TO B}</code> range.</td></tr>
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px 6px;"><code>+jurisdiction:MA</code></td><td style="padding:4px 6px;"><strong>Custom BibTeX Field</strong> search — query any custom field you added in Properties!</td></tr>
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px 6px;"><code>te?t</code> · <code>optim*</code> · <code>roam~0.8</code></td><td style="padding:4px 6px;">Wildcards (<code>?</code>, <code>*</code>) and Levenshtein fuzzy similarity (<code>~</code>).</td></tr>
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px 6px;"><code>"memory model"~5</code> · <code>fsrs^4 sm2</code></td><td style="padding:4px 6px;">Word proximity window (<code>~N</code>) and term relevance boost (<code>^N</code>).</td></tr>
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px 6px;"><code>(fsrs OR leitner) AND NOT anki</code></td><td style="padding:4px 6px;">Boolean operators (<code>AND</code>, <code>OR</code>, <code>NOT</code>, <code>+required</code>, <code>-excluded</code>).</td></tr>
        </table>
        ${
          onRunGroundedQa
            ? `<div style="padding:10px;background:var(--q-light);border:1px solid var(--q-veryverydark);border-radius:4px;">
                <div style="font-weight:700;margin-bottom:4px;">CPU Grounded Extractive Q&amp;A (Tantivy BM25F + Static Vector RRF)</div>
                <div style="display:flex;gap:6px;">
                  <input id="qsh-qa-input" style="flex:1;padding:5px 8px;border:1px solid var(--q-veryverydark);border-radius:3px;" placeholder="Ask a research question across your library..." />
                  <button class="aug-small-btn primary" id="qsh-qa-run">Ask Library</button>
                </div>
              </div>`
            : ''
        }
      </div>
    </div>
  `;
  document.body.appendChild(wrap);
  const closeHelp = () => {
    window.removeEventListener('keydown', onEscHelp, true);
    wrap.remove();
  };
  const onEscHelp = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeHelp();
    }
  };
  window.addEventListener('keydown', onEscHelp, true);
  wrap.querySelector('#qsh-close')?.addEventListener('click', closeHelp);
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) closeHelp();
  });
  const runQa = () => {
    const q = (wrap.querySelector('#qsh-qa-input') as HTMLInputElement | null)?.value.trim() || '';
    closeHelp();
    if (q && onRunGroundedQa) onRunGroundedQa(q);
  };
  wrap.querySelector('#qsh-qa-run')?.addEventListener('click', runQa);
  wrap.querySelector<HTMLInputElement>('#qsh-qa-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runQa();
    }
  });
}

// ============================================================================
// Rich Qiqqa Highlight, Box Annotation, Ink & Local OCR Metadata Models
// ============================================================================

export interface NormalizedPageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PdfHighlightItem {
  id: string;
  page: number;
  cfi?: string;
  rects: NormalizedPageRect[];
  color: string;
  semanticLabel: string;
  text: string;
  comment: string;
  tags: string[];
  createdAt: string;
}

export interface PdfBoxAnnotationItem {
  id: string;
  page: number;
  left: number;
  top: number;
  width: number;
  height: number;
  color: string;
  text: string;
  tags: string[];
  commentAlwaysVisible?: boolean;
  suppressImage?: boolean;
  suppressText?: boolean;
  rating?: number;
  followUpDate?: string;
  creator?: string;
  extractedText?: string;
  imageDataUrl?: string;
  createdAt?: string;
}

export interface PdfInkStrokeItem {
  color: string;
  width?: number;
  points: { x: number; y: number }[];
}

export interface PersistedOcrPage {
  text: string;
  words: { text: string; left: number; top: number; width: number; height: number }[];
}

export interface DocExtraUserMeta {
  bibType: string;
  volume: string;
  number: string;
  pages: string;
  publisher: string;
  comments: string;
  colour: string;
  rawBibtexOverride?: string;
  pdfPassword?: string;
  dateAdded: string;
  dateLastRead: string;
  dateLastCited: string;
  boxAnnotations: PdfBoxAnnotationItem[];
  highlights?: PdfHighlightItem[];
  inkStrokes?: Record<number, PdfInkStrokeItem[]>;
  ocrPages?: Record<number, PersistedOcrPage>;
  /** Optional Deep OCR (local PaddleOCR-VL) Markdown per page; separate from the Tesseract text layer. */
  deepOcrPages?: Record<number, PersistedDeepOcrPage>;
  customBibFields?: { key: string; value: string }[];
}

export function ensureDocExtraNormalized(ex: DocExtraUserMeta): DocExtraUserMeta {
  if (!Array.isArray(ex.boxAnnotations)) ex.boxAnnotations = [];
  if (!Array.isArray(ex.highlights)) ex.highlights = [];
  if (!Array.isArray(ex.customBibFields)) ex.customBibFields = [];
  if (!ex.inkStrokes || typeof ex.inkStrokes !== 'object') ex.inkStrokes = {};
  if (!ex.ocrPages || typeof ex.ocrPages !== 'object') ex.ocrPages = {};
  return ex;
}

// ============================================================================
// Qiqqa Exhibit `image014` PDFAnnotationEditorControl Dialog ("Edit Annotation")
// ============================================================================

export function openQiqqaAnnotationEditorDialog(opts: {
  doc: DocRecord;
  box: PdfBoxAnnotationItem;
  onSave: () => void;
  onDelete: () => void;
  onCreateFlashcard?: (front: string, back: string) => void;
}) {
  document.getElementById('qiqqa-box-annot-editor')?.remove();
  const { doc, box } = opts;
  const wrap = document.createElement('div');
  wrap.id = 'qiqqa-box-annot-editor';
  wrap.className = 'qiqqa-modal-backdrop';

  const syncFieldsFromDom = () => {
    box.text = (wrap.querySelector('#qae-comment') as HTMLTextAreaElement | null)?.value ?? box.text;
    box.commentAlwaysVisible = Boolean(
      (wrap.querySelector('#qae-always-vis') as HTMLInputElement | null)?.checked
    );
    box.suppressImage = Boolean((wrap.querySelector('#qae-sup-img') as HTMLInputElement | null)?.checked);
    box.suppressText = Boolean((wrap.querySelector('#qae-sup-txt') as HTMLInputElement | null)?.checked);
    box.rating = Number((wrap.querySelector('#qae-rating') as HTMLSelectElement | null)?.value || 0);
    box.followUpDate = (wrap.querySelector('#qae-date') as HTMLInputElement | null)?.value || '';
  };

  const cleanupAndRemove = () => {
    window.removeEventListener('keydown', onEscEditor, true);
    wrap.remove();
  };

  const finishAndClose = () => {
    syncFieldsFromDom();
    opts.onSave();
    cleanupAndRemove();
  };

  const onEscEditor = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      finishAndClose();
    }
  };
  window.addEventListener('keydown', onEscEditor, true);

  const renderModalContent = (focusTagInput = false) => {
    wrap.innerHTML = `
      <div class="qiqqa-annot-editor-win">
        <div class="qiqqa-annot-editor-titlebar">
          <span>Edit Annotation (Page ${box.page} · @${escapeHtml(doc.citekey || 'paper')})</span>
          <button class="qiqqa-annot-close-btn" id="qae-close" title="Close &amp; Save (Esc)">✕</button>
        </div>
        <div class="qiqqa-annot-editor-body">
          <div class="qae-section">
            <div class="qae-label">Comment</div>
            <textarea id="qae-comment" rows="3" placeholder="Type notes, equations, or synthesis about this boxed region...">${escapeHtml(box.text)}</textarea>
            <label class="qae-check-row" style="margin-top:5px;">
              <input type="checkbox" id="qae-always-vis" ${box.commentAlwaysVisible ? 'checked' : ''} />
              <span>Comment always visible? (Keep visible even when reading in Hand/Select mode)</span>
            </label>
          </div>

          <div class="qae-section">
            <div class="qae-label">Annotation Tags <span style="font-weight:400;color:var(--q-muted);">(filters Annotation Reports independently of Document Tags)</span></div>
            <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:5px;">
              ${box.tags
                .map(
                  (t) =>
                    `<span class="qae-tag-pill">${escapeHtml(t)} <button data-qae-rmtag="${escapeHtml(t)}">×</button></span>`
                )
                .join('')}
              ${box.tags.length === 0 ? `<span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">No annotation tags yet</span>` : ''}
            </div>
            <div style="display:flex;gap:4px;">
              <input id="qae-tag-in" placeholder="Add annotation tag (e.g. cite this!; key-figure; method) + Enter" style="flex:1;padding:4px 7px;border:1px solid var(--q-veryverydark);border-radius:3px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));" />
              <button class="aug-small-btn" id="qae-tag-add">+ Add</button>
            </div>
          </div>

          <div class="qae-section">
            <div class="qae-label">Color (12 Semantic Swatches + Custom)</div>
            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:5px;">
              ${QIQQA_HIGHLIGHT_COLOURS.map(
                (c) =>
                  `<button
                    class="q-hl-swatch ${box.color.toLowerCase() === c.hex.toLowerCase() || box.color.toLowerCase() === c.borderHex.toLowerCase() ? 'active' : ''}"
                    data-qae-col="${c.borderHex}"
                    style="background:${c.hex};border-color:${c.borderHex};"
                    title="${escapeHtml(c.name)} — ${escapeHtml(c.semanticLabel)}"
                  ></button>`
              ).join('')}
              <input type="color" id="qae-custom-col" value="${box.color.startsWith('#') ? box.color : '#0284c7'}" title="Custom Box Color" style="width:28px;height:24px;padding:0;border:1px solid var(--q-veryverydark);cursor:pointer;" />
            </div>
          </div>

          <div class="qae-section">
            <div class="qae-label">Annotation Report Options &amp; Captured Region</div>
            <div style="display:flex;gap:18px;margin-bottom:6px;">
              <label class="qae-check-row"><input type="checkbox" id="qae-sup-img" ${box.suppressImage ? 'checked' : ''} /> <span>Suppress image</span></label>
              <label class="qae-check-row"><input type="checkbox" id="qae-sup-txt" ${box.suppressText ? 'checked' : ''} /> <span>Suppress text</span></label>
            </div>
            ${
              box.imageDataUrl || box.extractedText
                ? `<div style="display:grid;grid-template-columns:${box.imageDataUrl ? '120px 1fr' : '1fr'};gap:8px;padding:6px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:3px;max-height:96px;overflow:auto;">
                    ${box.imageDataUrl ? `<img src="${box.imageDataUrl}" alt="Box crop" style="max-width:116px;max-height:80px;border:1px solid #94a3b8;object-fit:contain;background:#fff;" />` : ''}
                    <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);line-height:1.4;">${escapeHtml((box.extractedText || '(No underlying text detected in box)').slice(0, 260))}</div>
                  </div>`
                : ''
            }
          </div>

          <div class="qae-section" style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <div>
              <div class="qae-label">Rating</div>
              <select id="qae-rating" style="width:100%;padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;">
                <option value="0" ${!box.rating ? 'selected' : ''}>(Unrated)</option>
                ${[1, 2, 3, 4, 5].map((r) => `<option value="${r}" ${box.rating === r ? 'selected' : ''}>${r} ${'★'.repeat(r)}</option>`).join('')}
              </select>
            </div>
            <div>
              <div class="qae-label">Follow-up date</div>
              <input type="date" id="qae-date" value="${escapeHtml(box.followUpDate || '')}" style="width:100%;padding:3px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;" />
            </div>
          </div>

          <div class="qae-section" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);line-height:1.45;">
            <div><strong>Creator:</strong> ${escapeHtml(box.creator || 'Local Researcher')} · <strong>Created:</strong> ${escapeHtml(box.createdAt || 'Today')}</div>
            <div style="margin-top:3px;">To move an annotation, drag its header/body. To resize it, drag any of its 8 corner/edge handles (or hold <code>SHIFT</code> while dragging).</div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding-top:4px;">
            <button class="aug-small-btn" id="qae-del" style="color:var(--accent-danger, #b91c1c);">✖ Delete annotation</button>
            <div style="display:flex;gap:6px;">
              ${opts.onCreateFlashcard ? `<button class="aug-small-btn" id="qae-fsrs">+ FSRS Card</button>` : ''}
              <button class="aug-small-btn primary" id="qae-done" style="padding:4px 14px;">Save &amp; Close</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const addTag = () => {
      syncFieldsFromDom();
      const inp = wrap.querySelector<HTMLInputElement>('#qae-tag-in');
      const raw = inp?.value.trim() || '';
      if (!raw) return;
      for (const part of raw.split(';').map((s) => s.trim()).filter(Boolean)) {
        if (!box.tags.includes(part)) box.tags.push(part);
      }
      opts.onSave();
      renderModalContent(true);
    };

    wrap.querySelector('#qae-tag-add')?.addEventListener('click', addTag);
    wrap.querySelector<HTMLInputElement>('#qae-tag-in')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addTag();
      }
    });
    wrap.querySelectorAll<HTMLButtonElement>('[data-qae-rmtag]').forEach((b) =>
      b.addEventListener('click', () => {
        syncFieldsFromDom();
        box.tags = box.tags.filter((t) => t !== b.dataset.qaeRmtag);
        opts.onSave();
        renderModalContent(false);
      })
    );
    wrap.querySelectorAll<HTMLButtonElement>('[data-qae-col]').forEach((b) =>
      b.addEventListener('click', () => {
        syncFieldsFromDom();
        box.color = b.dataset.qaeCol!;
        opts.onSave();
        renderModalContent(false);
      })
    );
    wrap.querySelector<HTMLInputElement>('#qae-custom-col')?.addEventListener('change', (e) => {
      syncFieldsFromDom();
      box.color = (e.target as HTMLInputElement).value;
      opts.onSave();
      renderModalContent(false);
    });
    wrap.querySelector('#qae-fsrs')?.addEventListener('click', () => {
      syncFieldsFromDom();
      opts.onSave();
      opts.onCreateFlashcard?.(
        box.text || `Explain boxed region on p.${box.page} of @${doc.citekey}:`,
        box.extractedText || doc.title
      );
      cleanupAndRemove();
    });
    wrap.querySelector('#qae-del')?.addEventListener('click', () => {
      opts.onDelete();
      cleanupAndRemove();
    });
    wrap.querySelector('#qae-close')?.addEventListener('click', finishAndClose);
    wrap.querySelector('#qae-done')?.addEventListener('click', finishAndClose);

    if (focusTagInput) {
      wrap.querySelector<HTMLInputElement>('#qae-tag-in')?.focus();
    }
  };

  renderModalContent();
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) finishAndClose();
  });
  document.body.appendChild(wrap);
}

export interface DocumentMetadataPanelState {
  activeTab: 'properties' | 'annotations' | 'preview';
  bibtexRawMode: boolean;
  collapsedPassword: boolean;
  previewPage: number;
  previewCols?: 1 | 2 | 4;
  previewFilterAnnotated?: boolean;
  abstractExpanded?: boolean;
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
  onSelectPreviewPage?: (page: number) => void;
  onToast: (msg: string) => void;
  visibleTabs?: ('properties' | 'annotations' | 'preview')[];
}

const PREVIEW_COLS_STORAGE_KEY = 'folio_dm_preview_cols_v1';

function loadSavedPreviewCols(): 1 | 2 | 4 {
  try {
    const v = Number(localStorage.getItem(PREVIEW_COLS_STORAGE_KEY));
    if (v === 1 || v === 2 || v === 4) return v;
  } catch {
    // ignore storage errors
  }
  return 1;
}

function savePreviewCols(cols: 1 | 2 | 4) {
  try {
    localStorage.setItem(PREVIEW_COLS_STORAGE_KEY, String(cols));
  } catch {
    // ignore storage errors
  }
}

export function formatDocBibtex(doc: DocRecord, extra: DocExtraUserMeta): string {
  ensureDocExtraNormalized(extra);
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
  for (const cf of extra.customBibFields ?? []) {
    if (cf.key.trim() && cf.value.trim()) {
      lines.push(`  ${cf.key.trim().replace(/\s+/g, '_')} = {${cf.value.trim()}},`);
    }
  }
  lines.push('}');
  return lines.join('\n');
}

export function renderDocumentMetadataControlsPanel(
  host: HTMLElement,
  doc: DocRecord | null,
  pState: DocumentMetadataPanelState,
  cb: DocumentMetadataPanelCallbacks
) {
  const hostWithCleanup = host as HTMLElement & {
    __dmPrevCleanup?: () => void;
    __dmPrevToken?: number;
  };
  hostWithCleanup.__dmPrevCleanup?.();
  hostWithCleanup.__dmPrevCleanup = undefined;
  const renderToken = (hostWithCleanup.__dmPrevToken ?? 0) + 1;
  hostWithCleanup.__dmPrevToken = renderToken;

  if (!doc) {
    host.innerHTML = `
      <div class="doc-meta-panel" style="align-items:center;justify-content:center;padding:24px;text-align:center;color:var(--q-muted);">
        No document(s) selected. Click any row in the Library to inspect its Properties, Annotations, and Live Multi-Page Preview.
      </div>
    `;
    return;
  }

  if (!pState.previewCols) {
    pState.previewCols = loadSavedPreviewCols();
  }
  const previewCols: 1 | 2 | 4 = pState.previewCols;

  const extra = ensureDocExtraNormalized(cb.getExtra(doc));
  const rawBib = formatDocBibtex(doc, extra);
  const hasBib = Boolean(doc.citekey && doc.authors_display && doc.year);
  const parseErr =
    rawBib.trim().length > 0 && (!rawBib.includes('@') || !rawBib.includes('{') || !rawBib.includes('}'));
  const rawDocNotes = cb.marginNotes[doc.id] ?? [];
  const docHighlights = extra.highlights ?? [];
  const docNotes = rawDocNotes.filter(
    (n) => !docHighlights.some((hl) => hl.text && n.includes(hl.text.slice(0, 28)))
  );
  const totalAnnCount = docHighlights.length + extra.boxAnnotations.length + docNotes.length;

  const annotatedPageSet = new Set<number>();
  for (const h of docHighlights) if (h.page >= 1) annotatedPageSet.add(h.page);
  for (const b of extra.boxAnnotations) if (b.page >= 1) annotatedPageSet.add(b.page);
  for (const [pk, strokes] of Object.entries(extra.inkStrokes ?? {})) {
    if (strokes && strokes.length > 0 && Number(pk) >= 1) annotatedPageSet.add(Number(pk));
  }
  const estTotalPages = Math.max(1, doc.page_or_spine_cnt || 1);

  const allowedTabs: ('properties' | 'annotations' | 'preview')[] =
    cb.visibleTabs && cb.visibleTabs.length > 0
      ? cb.visibleTabs
      : ['properties', 'annotations', 'preview'];
  if (!allowedTabs.includes(pState.activeTab)) {
    pState.activeTab = allowedTabs[0];
  }
  const tabLabels: Record<'properties' | 'annotations' | 'preview', string> = {
    properties: 'Properties',
    annotations: 'Annotations',
    preview: 'Preview',
  };

  const rerender = () => renderDocumentMetadataControlsPanel(host, doc, pState, cb);

  host.innerHTML = `
    <div class="doc-meta-panel">
      <div class="q-sub-tabs">
        ${allowedTabs
          .map(
            (tid) =>
              `<button class="q-sub-tab ${pState.activeTab === tid ? 'active' : ''}" data-dm-tab="${tid}">${tabLabels[tid]}</button>`
          )
          .join('')}
      </div>

      <div class="infobar-scroll ${pState.activeTab === 'preview' ? 'preview-tab-active' : ''}">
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
                    ? `<textarea id="dm-bib-raw" style="width:100%;min-height:175px;border:none;background:transparent;color:var(--q-text);font-family:Consolas,monospace;font-size:max(11px, calc(11px * var(--q-fs, 1)));resize:vertical;outline:none;">${escapeHtml(rawBib)}</textarea>`
                    : `
                  <div class="bibtex-grid-row">
                    <label><strong>Type</strong></label>
                    <select id="dm-bib-type">
                      ${QIQQA_BIBTEX_TYPES.map((t) => `<option value="${t}" ${extra.bibType === t ? 'selected' : ''}>${t}</option>`).join('')}
                    </select>
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-key"><strong>Key</strong></label>
                    <input id="dm-bib-key" value="${escapeHtml(doc.citekey)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-title"><strong>title</strong></label>
                    <input id="dm-bib-f-title" value="${escapeHtml(doc.title)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-author"><strong>author</strong></label>
                    <input id="dm-bib-f-author" value="${escapeHtml(doc.authors_display)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-year"><strong>year</strong></label>
                    <input id="dm-bib-f-year" value="${doc.year ?? ''}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-venue">${extra.bibType === 'article' || extra.bibType === 'inproceedings' ? `<strong>${extra.bibType === 'inproceedings' ? 'booktitle' : 'journal'}</strong>` : extra.bibType === 'inproceedings' ? 'booktitle' : 'journal'}</label>
                    <input id="dm-bib-f-venue" value="${escapeHtml(doc.venue)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-vol">volume</label>
                    <input id="dm-bib-f-vol" value="${escapeHtml(extra.volume)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-num">number</label>
                    <input id="dm-bib-f-num" value="${escapeHtml(extra.number)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-pages">pages</label>
                    <input id="dm-bib-f-pages" value="${escapeHtml(extra.pages)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-pub">${extra.bibType === 'book' || extra.bibType === 'incollection' ? '<strong>publisher</strong>' : 'publisher'}</label>
                    <input id="dm-bib-f-pub" value="${escapeHtml(extra.publisher)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-doi">doi</label>
                    <input id="dm-bib-f-doi" value="${escapeHtml(doc.doi ?? '')}" />
                  </div>
                  ${(extra.customBibFields ?? [])
                    .map(
                      (cf, cIdx) => `
                  <div class="bibtex-grid-row" style="grid-template-columns:74px minmax(0,1fr) 18px;">
                    <input data-dm-cf-key="${cIdx}" value="${escapeHtml(cf.key)}" placeholder="field" title="Custom BibTeX field name (searchable via field:value)" style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));padding:1px 3px;" />
                    <input data-dm-cf-val="${cIdx}" value="${escapeHtml(cf.value)}" placeholder="value" aria-label="Value for ${escapeHtml(cf.key || 'custom field')}" />
                    <button data-dm-cf-del="${cIdx}" title="Remove custom field" style="border:none;background:none;cursor:pointer;color:var(--q-muted);padding:0;">×</button>
                  </div>`
                    )
                    .join('')}
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">
                    <button class="aug-small-btn" id="dm-bib-add-custom" style="font-size:max(11px, calc(10px * var(--q-fs, 1)));padding:1px 6px;" title="Add custom BibTeX field (e.g. jurisdiction, url, archivePrefix)">+ Custom Field</button>
                    <button class="q-hyperlink" id="dm-bib-inline-swap" title="Switch between Structured Grid and Raw BibTeX" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;color:inherit;text-decoration:underline;">⇄ Raw BibTeX</button>
                  </div>`
                }
                ${
                  !hasBib
                    ? `<div style="margin-top:6px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">Qiqqa has not yet associated full BibTeX with this document. Use <strong>Sniffer</strong> or <strong>Find</strong> above.</div>`
                    : ''
                }
              </div>

              <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:2px;">
                <button class="aug-small-btn" id="dm-bib-popup" style="padding:2px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));" title="Open the BibTeX editor in a larger window">Open</button>
                <button class="aug-small-btn" id="dm-bib-toggle" style="padding:2px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));" title="Toggle Grid / Raw BibTeX">${pState.bibtexRawMode ? 'Grid' : 'Toggle'}</button>
                <button class="aug-small-btn" id="dm-bib-err" style="padding:2px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));" title="Check this BibTeX entry for missing or malformed fields">Check</button>
                <button class="aug-small-btn" id="dm-bib-copy" style="padding:2px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">Copy</button>
                <button class="aug-small-btn" id="dm-bib-clear" style="padding:2px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">Clear</button>
              </div>
            </div>
          </div>

          <div class="infobar-item">
            <button class="infobar-header" id="dm-pwd-hdr">
              <span>Unlock encrypted PDF</span>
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
                  <input type="color" id="dm-rev-col" aria-label="Document colour" title="Document colour" value="${extra.colour || '#ffffff'}" style="width:28px;height:20px;padding:0;border:1px solid var(--q-veryverydark);" />
                  <button class="aug-small-btn" id="dm-rev-col-clr" aria-label="Clear document colour" style="font-size:max(11px, calc(10px * var(--q-fs, 1)));">Clear</button>
                </div>
              </div>
              <div style="margin-top:6px;padding-top:5px;border-top:1px solid var(--q-verydark);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">
                <div>Last Read: <strong style="color:var(--q-text);">${escapeHtml(extra.dateLastRead || 'Today')}</strong></div>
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
                      `<span style="display:inline-flex;align-items:center;gap:3px;padding:1px 5px;background:var(--q-light);border:1px solid var(--q-veryverydark);border-radius:3px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">${escapeHtml(t)} <button data-rm-tag="${escapeHtml(t)}" style="border:none;background:none;cursor:pointer;padding:0;font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">×</button></span>`
                  )
                  .join('')}
                ${doc.tags.length === 0 ? `<span style="color:var(--q-muted);font-size:max(11px, calc(11px * var(--q-fs, 1)));">No manual tags</span>` : ''}
              </div>
              <div style="display:flex;gap:3px;">
                <input id="dm-tag-input" aria-label="Add a tag" placeholder="Add tag (Enter)..." style="flex:1;padding:2px 5px;border:1px solid var(--q-veryverydark);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));" />
                <button class="aug-small-btn" id="dm-tag-add">+</button>
              </div>
              ${
                doc.auto_tags.length > 0
                  ? `<div style="margin-top:6px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">AutoTags: ${doc.auto_tags.map((a) => escapeHtml(a)).join('; ')}</div>`
                  : ''
              }
            </div>
          </div>

          <div class="infobar-item">
            <div class="infobar-header"><span>Comments</span></div>
            <div class="infobar-body">
              <textarea id="dm-comments" aria-label="Personal review comments" style="width:100%;min-height:72px;border:1px solid var(--q-veryverydark);padding:4px;font-family:inherit;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));" placeholder="Personal review comments &amp; reading notes...">${escapeHtml(extra.comments)}</textarea>
            </div>
          </div>

          <div class="infobar-item">
            <div class="infobar-header"><span>Annotation Report (${totalAnnCount})</span></div>
            <div class="infobar-body">
              <div style="display:flex;gap:4px;margin-bottom:6px;">
                <button class="aug-small-btn" id="dm-ann-refresh" style="flex:1;">Refresh</button>
                <button class="aug-small-btn primary" id="dm-ann-popup" style="flex:1;">Full Report</button>
              </div>
              ${
                totalAnnCount === 0
                  ? `<div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">No highlights or box annotations yet. Open paper and use <strong>Highlighter (Ctrl+H)</strong> or <strong>Box Annotation (Ctrl+A)</strong>!</div>`
                  : [
                      ...extra.boxAnnotations.map(
                        (ba) => `
                        <div class="q-ann-mini" data-jump-p="${ba.page}" style="padding:5px 7px;margin-bottom:5px;border:1px solid var(--q-verydark);border-left:4px solid ${escapeHtml(ba.color)};background:var(--q-verylight);cursor:pointer;font-size:max(11px, calc(11px * var(--q-fs, 1)));border-radius:2px;">
                          <div style="display:flex;justify-content:space-between;font-weight:700;">
                            <span>■ Page ${ba.page} ■</span>
                            ${ba.rating ? `<span style="color:var(--q-star);">${'★'.repeat(ba.rating)}</span>` : ''}
                          </div>
                          ${ba.text ? `<div style="margin-top:2px;">${escapeHtml(ba.text)}</div>` : ''}
                          ${ba.tags.length > 0 ? `<div style="font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--q-link);margin-top:2px;">#${ba.tags.map(escapeHtml).join(' #')}</div>` : ''}
                          ${ba.imageDataUrl && !ba.suppressImage ? `<img src="${ba.imageDataUrl}" alt="Box snapshot" style="max-width:100%;max-height:56px;margin-top:4px;border:1px solid #cbd5e1;" />` : ''}
                        </div>`
                      ),
                      ...docHighlights.map(
                        (hl) => `
                        <div class="q-ann-mini" data-jump-p="${hl.page}" style="padding:4px 7px;margin-bottom:4px;border-left:4px solid ${escapeHtml(hl.color)};background:${hexToRgba(hl.color, 0.16)};cursor:pointer;font-size:max(11px, calc(11px * var(--q-fs, 1)));border-radius:2px;">
                          <div style="font-weight:700;font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--q-muted);">Page ${hl.page} · ${escapeHtml(hl.semanticLabel || 'Highlight')}</div>
                          <div>"${escapeHtml(hl.text.slice(0, 125))}${hl.text.length > 125 ? '…' : ''}"</div>
                          ${hl.comment ? `<div style="font-style:italic;margin-top:2px;">Note: ${escapeHtml(hl.comment)}</div>` : ''}
                        </div>`
                      ),
                      ...docNotes.map(
                        (n) =>
                          `<div style="padding:4px 6px;margin-bottom:4px;border-left:3px solid #eab308;background:var(--q-verylight);font-size:max(11px, calc(11px * var(--q-fs, 1)));">${escapeHtml(n)}</div>`
                      ),
                    ].join('')
              }
            </div>
          </div>
        `
              : `
          <div class="dm-preview-panel-fill">
            <details class="dm-abstract-details" id="dm-abstract-details" ${pState.abstractExpanded ? 'open' : ''}>
              <summary>
                <span>Abstract &amp; Summary</span>
                <span style="font-size:max(11px, calc(10px * var(--q-fs, 1)));font-weight:400;color:var(--q-muted);">${doc.abstract_text ? `${Math.min(999, doc.abstract_text.trim().split(/\s+/).length)} words` : 'Empty'}</span>
              </summary>
              <div style="padding:5px;">
                <textarea id="dm-abstract" style="width:100%;min-height:76px;border:1px solid var(--q-veryverydark);padding:4px;font-family:inherit;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));line-height:1.42;">${escapeHtml(doc.abstract_text)}</textarea>
              </div>
            </details>

            <div class="dm-preview-shell">
              <div class="dm-preview-toolbar" id="dm-preview-toolbar">
                <div class="dm-preview-col-seg" role="group" aria-label="Preview pages per row">
                  <button
                    class="aug-small-btn ${previewCols === 1 ? 'primary' : ''}"
                    id="dm-prev-cols-1"
                    data-dm-prev-cols="1"
                    title="1-Up: Scroll continuously down through full-width pages"
                  >1-Up</button>
                  <button
                    class="aug-small-btn ${previewCols === 2 ? 'primary' : ''}"
                    id="dm-prev-cols-2"
                    data-dm-prev-cols="2"
                    title="2-Up: Show 2 pages side-by-side per row"
                  >2-Up</button>
                  <button
                    class="aug-small-btn ${previewCols === 4 ? 'primary' : ''}"
                    id="dm-prev-cols-4"
                    data-dm-prev-cols="4"
                    title="4-Up: Show 4 pages side-by-side contact sheet"
                  >4-Up</button>
                  ${
                    annotatedPageSet.size > 0
                      ? `<button
                          class="aug-small-btn ${pState.previewFilterAnnotated ? 'primary' : ''}"
                          id="dm-prev-filter-ann"
                          title="Filter preview to pages with highlights, box notes, or ink (${annotatedPageSet.size} annotated)"
                        >★ ${annotatedPageSet.size}</button>`
                      : ''
                  }
                </div>
                <div style="display:inline-flex;align-items:center;gap:4px;">
                  <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">p.</span>
                  <input
                    id="dm-prev-jump"
                    value="${Math.max(1, Math.min(estTotalPages, pState.previewPage || 1))}"
                    title="Type page number and press Enter to scroll preview"
                    style="width:32px;text-align:center;padding:1px 3px;font-size:max(11px, calc(11px * var(--q-fs, 1)));font-variant-numeric:tabular-nums;"
                  />
                  <span id="dm-prev-total-lbl" style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);font-variant-numeric:tabular-nums;">/ ${estTotalPages}</span>
                  <button class="aug-small-btn primary" id="dm-open-full" title="Open document in full Reader at selected page">Open Tab</button>
                </div>
              </div>
              <div
                class="dm-preview-scroll-grid cols-${previewCols}"
                id="dm-preview-scroll-grid"
                data-preview-cols="${previewCols}"
              ></div>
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

  // Properties bindings (preserve Tab/focus target if cb.onMutateDoc triggers a workspace rerender!)
  const bindChange = (sel: string, fn: (val: string) => void) => {
    const el = host.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(sel);
    el?.addEventListener('change', () => {
      const nextFocusedId = document.activeElement?.id || '';
      fn(el.value);
      if (nextFocusedId) {
        window.requestAnimationFrame(() => {
          document.getElementById(nextFocusedId)?.focus();
        });
      }
    });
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

  const applyRawBibtexToDoc = (v: string) => {
    extra.rawBibtexOverride = v;
    const hdrMatch = v.match(/@(\w+)\s*\{\s*([^,\s]+)/);
    if (hdrMatch) {
      extra.bibType = hdrMatch[1].toLowerCase();
      doc.citekey = hdrMatch[2];
    }
    const readField = (field: string): string | null => {
      const rx = new RegExp(`\\b${field}\\s*=\\s*(?:\\{([^}]*)\\}|"([^"]*)")`, 'i');
      const m = v.match(rx);
      return m ? (m[1] ?? m[2] ?? '').trim() : null;
    };
    const t = readField('title');
    if (t) doc.title = t.replace(/[{}]/g, '');
    const a = readField('author');
    if (a) doc.authors_display = a;
    const y = readField('year');
    if (y && /^\d{4}$/.test(y)) doc.year = Number(y);
    const ven = readField('journal') ?? readField('booktitle');
    if (ven !== null) doc.venue = ven;
    const vol = readField('volume');
    if (vol !== null) extra.volume = vol;
    const num = readField('number');
    if (num !== null) extra.number = num;
    const pgs = readField('pages');
    if (pgs !== null) extra.pages = pgs;
    const pub = readField('publisher');
    if (pub !== null) extra.publisher = pub;
    const d = readField('doi');
    if (d !== null) doc.doi = d || null;
  };

  bindChange('#dm-bib-raw', (v) => {
    applyRawBibtexToDoc(v);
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
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-num', (v) => {
    extra.number = v.trim();
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-pages', (v) => {
    extra.pages = v.trim();
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-pub', (v) => {
    extra.publisher = v.trim();
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-doi', (v) => {
    doc.doi = v.trim() || null;
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });

  // Custom BibTeX field bindings
  host.querySelector('#dm-bib-add-custom')?.addEventListener('click', () => {
    extra.customBibFields = extra.customBibFields ?? [];
    extra.customBibFields.push({ key: 'notes', value: '' });
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
    rerender();
  });
  host.querySelectorAll<HTMLInputElement>('[data-dm-cf-key]').forEach((inp) =>
    inp.addEventListener('change', () => {
      const idx = Number(inp.dataset.dmCfKey);
      if (extra.customBibFields?.[idx]) {
        extra.customBibFields[idx].key = inp.value.trim();
        extra.rawBibtexOverride = undefined;
        cb.onMutateDoc(doc);
      }
    })
  );
  host.querySelectorAll<HTMLInputElement>('[data-dm-cf-val]').forEach((inp) =>
    inp.addEventListener('change', () => {
      const idx = Number(inp.dataset.dmCfVal);
      if (extra.customBibFields?.[idx]) {
        extra.customBibFields[idx].value = inp.value.trim();
        extra.rawBibtexOverride = undefined;
        cb.onMutateDoc(doc);
      }
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-dm-cf-del]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.dmCfDel);
      extra.customBibFields = (extra.customBibFields ?? []).filter((_, i) => i !== idx);
      extra.rawBibtexOverride = undefined;
      cb.onMutateDoc(doc);
      rerender();
    })
  );

  const swapBibMode = () => {
    pState.bibtexRawMode = !pState.bibtexRawMode;
    rerender();
  };
  host.querySelector('#dm-bib-toggle')?.addEventListener('click', swapBibMode);
  host.querySelector('#dm-bib-inline-swap')?.addEventListener('click', swapBibMode);
  host.querySelector('#dm-bib-copy')?.addEventListener('click', () => {
    void copyTextReporting(formatDocBibtex(doc, extra), `Copied BibTeX for @${doc.citekey}`, cb.onToast);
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
    document.getElementById('qiqqa-bib-popup-modal')?.remove();
    const m = document.createElement('div');
    m.id = 'qiqqa-bib-popup-modal';
    m.className = 'qiqqa-modal-backdrop';
    m.innerHTML = `
      <div class="qiqqa-modal-window" style="width:640px;">
        <div class="qiqqa-modal-titlebar">
          <span>BibTeX Source Editor — @${escapeHtml(doc.citekey || 'paper')}</span>
          <button class="dtl-tab-close" id="qbpm-close">✕</button>
        </div>
        <div style="padding:12px;background:var(--q-surface);display:flex;flex-direction:column;gap:8px;">
          <textarea id="qbpm-ta" style="width:100%;min-height:280px;font-family:Consolas,monospace;font-size:12px;padding:8px;border:1px solid var(--q-veryverydark);border-radius:4px;">${escapeHtml(formatDocBibtex(doc, extra))}</textarea>
          <div style="display:flex;justify-content:flex-end;gap:6px;">
            <button class="aug-small-btn" id="qbpm-cancel">Cancel</button>
            <button class="aug-small-btn primary" id="qbpm-save">Apply BibTeX</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(m);
    const closeM = () => {
      window.removeEventListener('keydown', onEscM, true);
      m.remove();
    };
    const onEscM = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        closeM();
      }
    };
    window.addEventListener('keydown', onEscM, true);
    m.querySelector('#qbpm-close')?.addEventListener('click', closeM);
    m.querySelector('#qbpm-cancel')?.addEventListener('click', closeM);
    m.addEventListener('click', (ev) => {
      if (ev.target === m) closeM();
    });
    m.querySelector('#qbpm-save')?.addEventListener('click', () => {
      const nextBib = (m.querySelector('#qbpm-ta') as HTMLTextAreaElement).value;
      applyRawBibtexToDoc(nextBib);
      cb.onMutateDoc(doc);
      closeM();
      rerender();
    });
    (m.querySelector('#qbpm-ta') as HTMLTextAreaElement | null)?.focus();
  });
  host.querySelector('#dm-pwd-hdr')?.addEventListener('click', () => {
    pState.collapsedPassword = !pState.collapsedPassword;
    rerender();
  });
  host.querySelector('#dm-pwd-set')?.addEventListener('click', () => {
    const pw = (host.querySelector('#dm-pwd-in') as HTMLInputElement | null)?.value || '';
    extra.pdfPassword = pw;
    cb.onMutateDoc(doc);
    cb.onToast('Saved encrypted PDF password to local vault keyring');
  });
  host.querySelector('#dm-pwd-clr')?.addEventListener('click', () => {
    extra.pdfPassword = undefined;
    cb.onMutateDoc(doc);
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
    window.requestAnimationFrame(() => {
      document.getElementById('dm-tag-input')?.focus();
    });
  };
  host.querySelector('#dm-tag-add')?.addEventListener('click', addTagNow);
  host.querySelector<HTMLInputElement>('#dm-tag-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTagNow();
    }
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
    cb.onMutateDoc(doc);
  });
  host.querySelector('#dm-ann-refresh')?.addEventListener('click', () => rerender());
  host.querySelector('#dm-ann-popup')?.addEventListener('click', () => cb.onOpenAnnotationReport(doc));
  host.querySelectorAll<HTMLElement>('[data-jump-p]').forEach((el) =>
    el.addEventListener('click', () => {
      cb.onOpenDocAtPage?.(doc.id, Number(el.dataset.jumpP) || 1);
    })
  );

  // Multi-Page Continuous-Scrolling Document Preview bindings (1-Up, 2-Up, 4-Up + Lazy PDF.js Grid)
  const absDetails = host.querySelector<HTMLDetailsElement>('#dm-abstract-details');
  absDetails?.addEventListener('toggle', () => {
    pState.abstractExpanded = absDetails.open;
  });
  bindChange('#dm-abstract', (v) => {
    doc.abstract_text = v;
    cb.onMutateDoc(doc);
  });

  host.querySelectorAll<HTMLButtonElement>('[data-dm-prev-cols]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const nextCols = Number(btn.dataset.dmPrevCols) as 1 | 2 | 4;
      if (nextCols === 1 || nextCols === 2 || nextCols === 4) {
        pState.previewCols = nextCols;
        savePreviewCols(nextCols);
        rerender();
      }
    })
  );

  host.querySelector('#dm-prev-filter-ann')?.addEventListener('click', () => {
    pState.previewFilterAnnotated = !pState.previewFilterAnnotated;
    rerender();
  });

  host.querySelector('#dm-open-full')?.addEventListener('click', () => {
    cb.onOpenDocAtPage?.(doc.id, Math.max(1, pState.previewPage || 1));
  });

  if (pState.activeTab === 'preview') {
    const scrollGrid = host.querySelector<HTMLElement>('#dm-preview-scroll-grid');
    const jumpIn = host.querySelector<HTMLInputElement>('#dm-prev-jump');
    const totalLbl = host.querySelector<HTMLElement>('#dm-prev-total-lbl');

    if (scrollGrid) {
      let currentTotalPages = estTotalPages;

      const setActiveCardInPlace = (p: number, notifySelect = false) => {
        const clamped = Math.max(1, Math.min(currentTotalPages, p));
        pState.previewPage = clamped;
        if (jumpIn && document.activeElement !== jumpIn) {
          jumpIn.value = String(clamped);
        }
        scrollGrid.querySelectorAll<HTMLElement>('[data-dm-page-card]').forEach((c) => {
          c.classList.toggle('active', Number(c.dataset.dmPageCard) === clamped);
        });
        if (notifySelect) {
          cb.onSelectPreviewPage?.(clamped);
        }
      };

      const scrollToPreviewCard = (p: number, smooth = true) => {
        const clamped = Math.max(1, Math.min(currentTotalPages, p));
        setActiveCardInPlace(clamped, true);
        const card = scrollGrid.querySelector<HTMLElement>(`[data-dm-page-card="${clamped}"]`);
        if (card) {
          card.scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' });
        }
      };

      const commitJumpInput = () => {
        if (!jumpIn) return;
        const n = Number(jumpIn.value);
        if (Number.isFinite(n) && n >= 1) {
          scrollToPreviewCard(Math.round(n), true);
        } else {
          jumpIn.value = String(pState.previewPage || 1);
        }
      };
      jumpIn?.addEventListener('change', commitJumpInput);
      jumpIn?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitJumpInput();
        }
      });

      const buildPageList = (totalP: number): number[] => {
        if (pState.previewFilterAnnotated && annotatedPageSet.size > 0) {
          return Array.from(annotatedPageSet)
            .filter((p) => p >= 1 && p <= totalP)
            .sort((a, b) => a - b);
        }
        const arr: number[] = [];
        for (let p = 1; p <= totalP; p++) arr.push(p);
        return arr;
      };

      const renderCardsIntoGrid = (totalP: number, kind: 'pdf' | 'epub') => {
        currentTotalPages = Math.max(1, totalP);
        if (totalLbl) totalLbl.textContent = `/ ${currentTotalPages}`;
        const pages = buildPageList(currentTotalPages);

        scrollGrid.innerHTML = pages
          .map((p) => {
            const pHls = docHighlights.filter((h) => h.page === p);
            const pBoxes = extra.boxAnnotations.filter((b) => b.page === p);
            const pInks = extra.inkStrokes?.[p]?.length ?? 0;
            const annCnt = pHls.length + pBoxes.length + (pInks > 0 ? 1 : 0);
            const hlOverlays = pHls
              .flatMap((h) =>
                h.rects.map(
                  (r) =>
                    `<div class="dm-preview-mini-hl" style="left:${(r.left * 100).toFixed(1)}%;top:${(r.top * 100).toFixed(1)}%;width:${(r.width * 100).toFixed(1)}%;height:${(r.height * 100).toFixed(1)}%;background:${escapeHtml(h.color)};"></div>`
                )
              )
              .join('');
            const boxOverlays = pBoxes
              .map(
                (b) =>
                  `<div class="dm-preview-mini-box" style="left:${(b.left * 100).toFixed(1)}%;top:${(b.top * 100).toFixed(1)}%;width:${(b.width * 100).toFixed(1)}%;height:${(b.height * 100).toFixed(1)}%;border-color:${escapeHtml(b.color)};"></div>`
              )
              .join('');

            return `
              <div
                class="dm-preview-page-card ${p === (pState.previewPage || 1) ? 'active' : ''}"
                data-dm-page-card="${p}"
                title="${kind === 'epub' ? 'Chapter' : 'Page'} ${p} of ${currentTotalPages} — Click to select/jump, Double-click (or click Open ↗) to open in Reader"
              >
                <div class="dm-preview-canvas-stage">
                  ${
                    kind === 'pdf'
                      ? `<canvas data-dm-page-canvas="${p}"></canvas>${hlOverlays}${boxOverlays}`
                      : `<div style="padding:10px 8px;text-align:left;font-size:${previewCols === 4 ? '8.5px' : '10.5px'};line-height:1.35;color:#1e293b;width:100%;height:100%;overflow:hidden;background:#fffdf8;">
                          <div style="font-weight:700;color:#0f172a;margin-bottom:4px;border-bottom:1px solid #e2e8f0;padding-bottom:3px;">Ch. ${p}</div>
                          <div style="font-weight:600;margin-bottom:4px;">${escapeHtml(doc.title.slice(0, 48))}</div>
                          <div style="color:#475569;">${escapeHtml((doc.abstract_text || 'Reflowable EPUB 3 chapter section.').slice(0, previewCols === 4 ? 55 : 140))}</div>
                        </div>`
                  }
                </div>
                <div class="dm-preview-card-footer">
                  <span>${kind === 'epub' ? `ch.${p}` : `p.${p}`}${annCnt > 0 ? ` · ★${annCnt}` : ''}</span>
                  <button class="dm-preview-open-pill" data-dm-open-p="${p}" title="Open Reader at ${kind === 'epub' ? 'chapter' : 'page'} ${p}">Open ↗</button>
                </div>
              </div>`;
          })
          .join('');

        scrollGrid.querySelectorAll<HTMLElement>('[data-dm-page-card]').forEach((card) => {
          const p = Number(card.dataset.dmPageCard) || 1;
          card.addEventListener('click', (ev) => {
            if ((ev.target as HTMLElement).closest('[data-dm-open-p]')) return;
            setActiveCardInPlace(p, true);
          });
          card.addEventListener('dblclick', () => {
            setActiveCardInPlace(p, false);
            cb.onOpenDocAtPage?.(doc.id, p);
          });
        });

        scrollGrid.querySelectorAll<HTMLButtonElement>('[data-dm-open-p]').forEach((btn) => {
          btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const p = Number(btn.dataset.dmOpenP) || 1;
            setActiveCardInPlace(p, false);
            cb.onOpenDocAtPage?.(doc.id, p);
          });
        });

        if ((pState.previewPage || 1) > 1) {
          const initCard = scrollGrid.querySelector<HTMLElement>(
            `[data-dm-page-card="${pState.previewPage}"]`
          );
          if (initCard) {
            scrollGrid.scrollTop = Math.max(0, initCard.offsetTop - 8);
          }
        }
      };

      // Scroll-spy so scrolling down through pages automatically tracks the current visible page
      let rafScroll = false;
      scrollGrid.addEventListener(
        'scroll',
        () => {
          if (rafScroll) return;
          rafScroll = true;
          window.requestAnimationFrame(() => {
            rafScroll = false;
            if (!scrollGrid.isConnected) return;
            const gRect = scrollGrid.getBoundingClientRect();
            const probeY = gRect.top + Math.min(90, gRect.height * 0.25);
            let bestP = pState.previewPage || 1;
            let bestDist = Infinity;
            scrollGrid.querySelectorAll<HTMLElement>('[data-dm-page-card]').forEach((c) => {
              const r = c.getBoundingClientRect();
              const d =
                probeY >= r.top && probeY <= r.bottom
                  ? 0
                  : Math.min(Math.abs(r.top - probeY), Math.abs(r.bottom - probeY));
              if (d < bestDist) {
                bestDist = d;
                bestP = Number(c.dataset.dmPageCard) || 1;
              }
            });
            if (bestP !== pState.previewPage) {
              setActiveCardInPlace(bestP, false);
            }
          });
        },
        { passive: true }
      );

      const isSeedDemo = doc.id.startsWith('doc-');
      const hasPdfBytes =
        doc.doc_kind === 'pdf' &&
        Boolean(doc.localPdfBytes || (isTauriRuntime() && doc.content_blake3) || isSeedDemo);

      if (hasPdfBytes) {
        renderCardsIntoGrid(estTotalPages, 'pdf');
        const src = doc.localPdfBytes
          ? { data: doc.localPdfBytes, password: extra.pdfPassword }
          : isTauriRuntime() && doc.content_blake3
            ? {
                url: studioCasUrl(doc.content_blake3, 'pdf'),
                blake3: doc.content_blake3,
                ext: 'pdf',
                password: extra.pdfPassword,
              }
            : { data: getOrBuildSyntheticPdfBytes(doc), password: extra.pdfPassword };

        let disposed = false;
        let io: IntersectionObserver | null = null;
        hostWithCleanup.__dmPrevCleanup = () => {
          disposed = true;
          io?.disconnect();
          io = null;
        };

        void loadPdfDocument(`mini-${doc.id}`, src)
          .then((h) => {
            if (disposed || hostWithCleanup.__dmPrevToken !== renderToken || !scrollGrid.isConnected) {
              return;
            }
            if (h.numPages !== currentTotalPages) {
              renderCardsIntoGrid(h.numPages, 'pdf');
            }
            const targetScale = previewCols === 1 ? 0.62 : previewCols === 2 ? 0.38 : 0.25;
            const renderedSet = new Set<number>();
            const renderingSet = new Set<number>();

            const hydrateThumb = async (pNum: number) => {
              if (disposed || renderedSet.has(pNum) || renderingSet.has(pNum)) return;
              const cv = scrollGrid.querySelector<HTMLCanvasElement>(`[data-dm-page-canvas="${pNum}"]`);
              if (!cv) return;
              renderingSet.add(pNum);
              try {
                await renderPdfPageToCanvas(h.doc, pNum, cv, { scale: targetScale });
                renderedSet.add(pNum);
              } catch {
                // ignore cancelled canvas render
              } finally {
                renderingSet.delete(pNum);
              }
            };

            // Immediately render initial visible batch for instant perceived speed
            const eagerCount = previewCols === 4 ? 12 : previewCols === 2 ? 6 : 3;
            const startPage = Math.max(1, pState.previewPage || 1);
            const allCards = Array.from(scrollGrid.querySelectorAll<HTMLElement>('[data-dm-page-card]'));
            const startIdx = Math.max(
              0,
              allCards.findIndex((c) => Number(c.dataset.dmPageCard) >= startPage)
            );
            for (const c of allCards.slice(startIdx, startIdx + eagerCount)) {
              void hydrateThumb(Number(c.dataset.dmPageCard) || 1);
            }

            if (typeof IntersectionObserver !== 'undefined') {
              io = new IntersectionObserver(
                (entries) => {
                  for (const ent of entries) {
                    if (ent.isIntersecting) {
                      const pNum = Number((ent.target as HTMLElement).dataset.dmPageCard) || 1;
                      void hydrateThumb(pNum);
                    }
                  }
                },
                { root: scrollGrid, rootMargin: '420px 0px' }
              );
              allCards.forEach((c) => io?.observe(c));
            }
          })
          .catch(() => {});
      } else if (doc.doc_kind.startsWith('epub')) {
        renderCardsIntoGrid(estTotalPages, 'epub');
      } else {
        scrollGrid.className = 'dm-preview-scroll-grid cols-1';
        scrollGrid.innerHTML = `
          <div style="padding:14px;background:var(--q-surface);border:1px solid var(--q-veryverydark);border-radius:4px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));line-height:1.5;">
            <div style="font-weight:700;margin-bottom:4px;">${escapeHtml(doc.title)}</div>
            <div style="color:var(--q-muted);margin-bottom:8px;">${escapeHtml(doc.authors_display)} (${doc.year ?? 'n.d.'})</div>
            <div style="margin-bottom:10px;">${escapeHtml(doc.abstract_text || 'Bibliographic reference record without an attached local PDF yet.')}</div>
            ${
              cb.onAttachFileToVanilla
                ? `<button class="aug-small-btn primary" id="dm-prev-attach-vanilla" style="width:100%;">Attach Local PDF / EPUB…</button>`
                : ''
            }
          </div>`;
        scrollGrid.querySelector('#dm-prev-attach-vanilla')?.addEventListener('click', () => {
          cb.onAttachFileToVanilla?.(doc);
        });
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
        <div style="padding:8px;background:var(--q-light);border:1px solid var(--q-veryverydark);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));line-height:1.45;">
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
