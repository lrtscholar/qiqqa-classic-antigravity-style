// Core Classic Qiqqa widgets: reading stages, highlight colours, topic colours, popup menus and toolbar buttons.

import type { ExpeditionThemeDto } from './bridge';
import { icon, type IconName } from './icons';
import { escapeHtml } from './html_util';

export { escapeHtml };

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

// Lives in html_util.ts (no DOM or pdf.js imports) so it can be unit-tested; re-exported here.
export { hexToRgba } from './html_util';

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
  'online',
  'dataset',
  'software',
  'patent',
  'jurisdiction',
  'legislation',
  'movie',
  'inreference',
  'letter',
  'standard',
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
        : `<span class="is-3d719ac">${
            entry.checked ? '✓' : entry.iconName ? icon(entry.iconName, 14) : ''
          }</span>`;
      return `
        <button class="aug-menu-item ${entry.checked ? 'checked' : ''}" data-pm-idx="${idx}">
          ${lead}
          <span class="is-97445a8">${escapeHtml(entry.label)}</span>
          ${
            entry.shortcut
              ? `<span class="is-9838df6">${escapeHtml(entry.shortcut)}</span>`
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

/** "Previous page (PageUp)." → "Previous page"; "Hand Pan Tool — Drag…" → "Hand Pan Tool". */
export function toolbarLabelFromTooltip(tooltip: string): string {
  const first = tooltip.split(/\s+—\s+|\.\s+/)[0] ?? '';
  return first
    .trim()
    .replace(/[.!]+$/, '')
    .replace(/\s*\([^()]*\)\s*$/, '')
    .trim();
}

export function renderToolbarButtonHtml(opts: {
  id: string;
  iconName: IconName;
  caption?: string;
  tooltip: string;
  hasDropdown?: boolean;
  checked?: boolean;
  iconOnly?: boolean;
  /** Toolbar overflow priority: higher stays on the bar longer (default 1). */
  priority?: number;
}): string {
  const cap = opts.caption
    ? `<span class="aug-tb-caption">${escapeHtml(opts.caption)}${opts.hasDropdown ? ' ▾' : ''}</span>`
    : opts.hasDropdown
      ? `<span class="aug-tb-caption" aria-hidden="true">▾</span>`
      : '';
  // Without a caption the button's only visible text is "▾" (or nothing), so name it from the tooltip's first clause.
  const label = opts.caption ? '' : toolbarLabelFromTooltip(opts.tooltip);
  return `
    <button
      class="aug-tb-btn ${opts.iconOnly ? 'icon-only' : ''} ${opts.checked ? 'checked' : ''}"
      id="${opts.id}"
      ${label ? `aria-label="${escapeHtml(label)}"` : ''}
      ${opts.hasDropdown ? 'aria-haspopup="menu"' : ''}
      ${opts.priority ? `data-tb-priority="${opts.priority}"` : ''}
      title="${escapeHtml(opts.tooltip)}"
    >
      ${icon(opts.iconName, opts.iconOnly ? 16 : 22)}
      ${cap}
    </button>
  `;
}
