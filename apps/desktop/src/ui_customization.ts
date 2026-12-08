// v1.1.0 workspace customization (DOM layer): progressive-disclosure toolbars, pinned tools bar,
// hidden suites, keyboard shortcut customizer with presets + conflict detection, and saved named
// split layouts.

import type { PaletteActionItem } from './command_palette';
import { icon } from './icons';
import {
  eventToChord,
  findKeymapConflicts,
  formatChordsForDisplay,
  KEYMAP_PRESETS,
  normalizeChord,
  resolveKeymap,
  SHORTCUT_ACTIONS,
  type Keymap,
  type KeymapPresetId,
  type ShortcutActionId,
} from './keymap_core';
import { openPopupBelowButton } from './qiqqa_widgets';
import { escapeHtml, openStudioModal } from './ui_modal';
import { asRecord, loadLocalJson, saveLocalJson } from './local_store';
import {
  HIDEABLE_SUITES,
  hiddenElementSelector,
  hiddenPaletteIds,
  movePinned,
  normalizeUiCustomization,
  STREAMLINED_VISIBLE_BUTTONS,
  TOOLBAR_MODES,
  togglePinned,
  upsertNamedLayout,
  snapshotLayout,
  type LayoutStateLike,
  type NamedLayout,
  type ToolbarMode,
  type UiCustomization,
} from './ui_customization_core';
import { setStyleSheet } from './style_sheets';

const UI_KEY = 'folio_ui_customization_v1';
const LAYOUTS_KEY = 'folio_named_layouts_v1';

let cached: UiCustomization | null = null;
let cachedKeymap: Keymap | null = null;
const changeListeners = new Set<() => void>();

export function loadUiCustomization(): UiCustomization {
  if (cached) return cached;
  const raw = loadLocalJson<unknown>(UI_KEY, 'workspace customization', (v) => asRecord(v), () => null);
  cached = normalizeUiCustomization(raw, typeof window !== 'undefined' ? window.innerWidth : 1920);
  return cached;
}

export function saveUiCustomization(next: UiCustomization) {
  cached = next;
  cachedKeymap = null;
  saveLocalJson(UI_KEY, next, 'the workspace customization');
  applyUiCustomizationToDom();
  for (const l of changeListeners) l();
}

export function onUiCustomizationChange(cb: () => void): () => void {
  changeListeners.add(cb);
  return () => changeListeners.delete(cb);
}

export function getActiveKeymap(): Keymap {
  if (!cachedKeymap) {
    const c = loadUiCustomization();
    cachedKeymap = resolveKeymap(c.keymapPreset, c.keymapOverrides);
  }
  return cachedKeymap;
}

export function chordLabel(action: ShortcutActionId): string {
  return getActiveKeymap()[action]?.[0] ?? '';
}

export function filterHiddenSuiteActions(actions: PaletteActionItem[]): PaletteActionItem[] {
  const hidden = hiddenPaletteIds(loadUiCustomization());
  return hidden.size ? actions.filter((a) => !hidden.has(a.id)) : actions;
}

// ---------------------------------------------------------------------------
// DOM application: toolbar mode attribute, hidden-suite stylesheet, chord labels
// ---------------------------------------------------------------------------

export function applyUiCustomizationToDom() {
  const c = loadUiCustomization();
  document.documentElement.setAttribute('data-toolbar-mode', c.toolbarMode);
  const sel = hiddenElementSelector(c);
  setStyleSheet('ui-hidden-suites-style', sel ? `${sel} { display: none !important; }` : '');
  refreshChordLabels();
  scheduleToolbarPass();
}

/** Updates every `[data-chord-for]` hint (status bar, header pills) to the user's keymap. */
export function refreshChordLabels(root: ParentNode = document) {
  const km = getActiveKeymap();
  root.querySelectorAll<HTMLElement>('[data-chord-for]').forEach((el) => {
    const id = el.dataset.chordFor as ShortcutActionId;
    const label = km[id]?.[0];
    if (label && el.textContent !== label) el.textContent = label;
  });
}

// ---------------------------------------------------------------------------
// Progressive-disclosure toolbar engine ("priority+" overflow into a More ▾ menu)
// ---------------------------------------------------------------------------

let toolbarPassQueued = false;
let resizeObserver: ResizeObserver | null = null;
const observedToolbars = new WeakSet<Element>();

function scheduleToolbarPass() {
  if (toolbarPassQueued) return;
  toolbarPassQueued = true;
  requestAnimationFrame(() => {
    toolbarPassQueued = false;
    processAllToolbars();
  });
}

function captionOf(el: HTMLElement): string {
  const cap = el.querySelector('.aug-tb-caption')?.textContent?.trim();
  return (cap || el.getAttribute('aria-label') || el.title || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

/** Hide separators that no longer sit between two visible groups (leading, trailing or doubled after a group moved into "More"). */
function priorityOf(el: HTMLElement): number {
  const p = Number(el.dataset.tbPriority);
  return Number.isFinite(p) && p > 0 ? p : 1;
}

function tidySpacers(bar: HTMLElement) {
  let prevWasItem = false;
  let pending: HTMLElement | null = null;
  for (const c of Array.from(bar.children)) {
    if (!(c instanceof HTMLElement) || c.classList.contains('tb-more-wrap')) continue;
    if (c.classList.contains('aug-spacer')) {
      c.classList.add('tb-spacer-idle');
      if (prevWasItem && !pending) pending = c;
      continue;
    }
    if (c.dataset.tbOverflowOf || getComputedStyle(c).display === 'none') continue;
    if (pending) pending.classList.remove('tb-spacer-idle');
    pending = null;
    prevWasItem = true;
  }
}

function restoreOverflow(bar: HTMLElement) {
  bar.querySelectorAll(':scope > .tb-spacer-idle').forEach((el) => el.classList.remove('tb-spacer-idle'));
  const moved = Array.from(document.querySelectorAll<HTMLElement>(`[data-tb-overflow-of="${bar.dataset.tbBarId}"]`));
  moved.sort((a, b) => Number(a.dataset.tbOrder) - Number(b.dataset.tbOrder));
  for (const el of moved) {
    delete el.dataset.tbOverflowOf;
    const order = Number(el.dataset.tbOrder);
    const after = Array.from(bar.children).find(
      (c) => c instanceof HTMLElement && c.dataset.tbOrder !== undefined && Number(c.dataset.tbOrder) > order
    );
    bar.insertBefore(el, after ?? bar.querySelector('.tb-more-wrap'));
  }
  bar.querySelector('.tb-more-wrap')?.remove();
  bar.classList.remove('tb-icons-only');
}

let barSeq = 0;

function processToolbar(bar: HTMLElement, mode: ToolbarMode) {
  if (!bar.dataset.tbBarId) bar.dataset.tbBarId = `tb${++barSeq}`;
  restoreOverflow(bar);
  const items = Array.from(bar.children).filter(
    (c): c is HTMLElement => c instanceof HTMLElement && !c.classList.contains('tb-more-wrap')
  );
  items.forEach((el, i) => {
    if (el.dataset.tbOrder === undefined) el.dataset.tbOrder = String(i);
  });
  if (mode === 'expert' || bar.clientWidth === 0) return;

  const overflow: HTMLElement[] = [];
  const visibleItems = () =>
    items.filter((el) => !el.dataset.tbOverflowOf && getComputedStyle(el).display !== 'none' && !el.classList.contains('aug-spacer'));

  if (mode === 'streamlined') {
    let shown = 0;
    for (const el of items) {
      if (el.classList.contains('aug-spacer')) continue;
      if (getComputedStyle(el).display === 'none') continue;
      if (priorityOf(el) > 1) continue;
      shown++;
      if (shown > STREAMLINED_VISIBLE_BUTTONS && !el.classList.contains('checked')) overflow.push(el);
    }
  }
  const panel = document.createElement('div');
  panel.className = 'tb-more-panel';
  panel.setAttribute('role', 'menu');
  panel.hidden = true;
  const wrap = document.createElement('span');
  wrap.className = 'tb-more-wrap';
  wrap.innerHTML = `<button class="aug-tb-btn tb-more-btn" aria-haspopup="true" aria-expanded="false" title="More tools">${icon('sparkles', 18)}<span class="aug-tb-caption">More ▾</span></button>`;
  wrap.appendChild(panel);
  bar.appendChild(wrap);

  const moveToPanel = (el: HTMLElement) => {
    el.dataset.tbOverflowOf = bar.dataset.tbBarId;
    panel.appendChild(el);
  };
  overflow.forEach(moveToPanel);
  // Standard (and Streamlined) never wrap: shed trailing buttons until the row fits.
  let guard = 0;
  // Shed the trailing item of the lowest priority first (data-tb-priority, default 1): the reader's tools (3) and
  // Fit Width (2) stay on the bar after its other buttons have moved into "More".
  const shed = (maxPriority = Infinity) => {
    while (bar.scrollWidth > bar.clientWidth + 1 && guard++ < 60) {
      const vis = visibleItems();
      if (vis.length <= 1) break;
      const lowest = Math.min(...vis.map(priorityOf));
      if (lowest > maxPriority) break;
      const candidates = vis.filter((el) => priorityOf(el) === lowest);
      moveToPanel(candidates[candidates.length - 1]);
    }
    tidySpacers(bar);
  };
  // Reserve room for the widest "More (NN) ▾" caption before measuring, so the final label cannot push the row over.
  const moreCap = wrap.querySelector<HTMLElement>('.aug-tb-caption');
  if (moreCap) moreCap.textContent = 'More (00) ▾';
  shed(1);
  // Narrow panes: before hiding prioritised buttons, drop captions to icons (each keeps its caption as its name).
  if (bar.scrollWidth > bar.clientWidth + 1) {
    bar.classList.add('tb-icons-only');
    bar.querySelectorAll<HTMLElement>(':scope > .aug-tb-btn, :scope > .tb-more-wrap > .tb-more-btn').forEach((btn) => {
      const cap = captionOf(btn);
      if (cap && !btn.getAttribute('aria-label')) btn.setAttribute('aria-label', cap);
      if (cap && !btn.title) btn.title = cap;
    });
    shed();
  }
  // Keep the panel's buttons in original order.
  Array.from(panel.children)
    .sort((a, b) => Number((a as HTMLElement).dataset.tbOrder) - Number((b as HTMLElement).dataset.tbOrder))
    .forEach((c) => panel.appendChild(c));

  if (panel.children.length === 0) {
    wrap.remove();
    return;
  }
  const moreBtn = wrap.querySelector<HTMLButtonElement>('.tb-more-btn')!;
  moreBtn.querySelector('.aug-tb-caption')!.textContent = `More (${panel.children.length}) ▾`;
  moreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = panel.hidden;
    closeAllMorePanels();
    if (!open) return;
    const r = moreBtn.getBoundingClientRect();
    panel.hidden = false;
    panel.style.top = `${Math.round(r.bottom + 2)}px`;
    const left = Math.min(r.left, window.innerWidth - Math.max(panel.offsetWidth, 200) - 8);
    panel.style.left = `${Math.max(4, Math.round(left))}px`;
    moreBtn.setAttribute('aria-expanded', 'true');
    (panel.querySelector('button') as HTMLButtonElement | null)?.focus();
  });
  panel.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const btn = t.closest('button');
    // Plain actions close the panel; dropdown buttons (▾) keep it open so their own menu anchors here.
    if (btn && !(btn.textContent ?? '').includes('▾')) window.setTimeout(closeAllMorePanels, 0);
  });
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeAllMorePanels();
      moreBtn.focus();
    }
  });
  void captionOf;
}

function closeAllMorePanels() {
  document.querySelectorAll<HTMLElement>('.tb-more-panel').forEach((p) => {
    p.hidden = true;
    p.parentElement?.querySelector('.tb-more-btn')?.setAttribute('aria-expanded', 'false');
  });
}

function processAllToolbars() {
  const mode = loadUiCustomization().toolbarMode;
  document.querySelectorAll<HTMLElement>('.aug-toolbar-left').forEach((bar) => {
    if (!observedToolbars.has(bar)) {
      observedToolbars.add(bar);
      resizeObserver?.observe(bar.parentElement ?? bar);
    }
    processToolbar(bar, mode);
  });
}

/** Watches every Classic toolbar (they re-render often) and applies the disclosure mode. */
export function installToolbarDisclosureEngine() {
  applyUiCustomizationToDom();
  if (typeof ResizeObserver !== 'undefined') {
    let lastWidths = new WeakMap<Element, number>();
    resizeObserver = new ResizeObserver((entries) => {
      let changed = false;
      for (const en of entries) {
        const w = Math.round(en.contentRect.width);
        if (lastWidths.get(en.target) !== w) {
          lastWidths.set(en.target, w);
          changed = true;
        }
      }
      if (changed) scheduleToolbarPass();
    });
    lastWidths = new WeakMap();
  }
  const mo = new MutationObserver((records) => {
    for (const r of records) {
      for (const n of Array.from(r.addedNodes)) {
        if (n instanceof HTMLElement && (n.classList.contains('aug-toolbar-left') || n.querySelector?.('.aug-toolbar-left'))) {
          scheduleToolbarPass();
          refreshChordLabels(n);
          return;
        }
        if (n instanceof HTMLElement && n.querySelector?.('[data-chord-for]')) refreshChordLabels(n);
      }
    }
  });
  mo.observe(document.body, { childList: true, subtree: true });
  document.addEventListener('mousedown', (e) => {
    const t = e.target as HTMLElement;
    if (!t.closest('.tb-more-wrap') && !t.closest('.aug-popup-menu')) closeAllMorePanels();
  });
  window.addEventListener('resize', () => scheduleToolbarPass());
  // Caption widths change once web fonts (e.g. Looseleaf's hand-lettered face) finish loading.
  if (typeof document !== 'undefined' && document.fonts) {
    void document.fonts.ready.then(() => scheduleToolbarPass());
    document.fonts.addEventListener?.('loadingdone', () => scheduleToolbarPass());
  }
}

// ---------------------------------------------------------------------------
// Pinned tools bar (header) — pin any Ctrl+K command
// ---------------------------------------------------------------------------

export function mountPinnedToolsBar(slot: HTMLElement, actions: PaletteActionItem[]) {
  const c = loadUiCustomization();
  const byId = new Map(actions.map((a) => [a.id, a]));
  const pinned = c.pinnedActionIds.map((id) => byId.get(id)).filter((a): a is PaletteActionItem => Boolean(a));
  slot.innerHTML = pinned
    .map(
      (a) => `<button class="dtl-top-pill dtl-pin-btn" data-pin-action="${escapeHtml(a.id)}" title="${escapeHtml(a.title)}${a.shortcut ? ` (${escapeHtml(a.shortcut)})` : ''}" aria-label="${escapeHtml(a.title)}">
          ${icon(a.iconName, 13)}${c.pinnedShowLabels ? `<span class="dtl-pin-label">${escapeHtml(shortPinLabel(a))}</span>` : ''}
        </button>`
    )
    .join('');
  slot.querySelectorAll<HTMLButtonElement>('[data-pin-action]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      const a = byId.get(btn.dataset.pinAction!);
      a?.onExecute({ shiftKey: e.shiftKey, altKey: e.altKey });
    })
  );
}

const SHORT_PIN_LABELS: Record<string, string> = {
  'v11:unified-vault': 'Vault',
  'v11:submission-desk': 'Submission',
  'v11:open-discovery': 'Discovery',
  'v11:research-sync': 'Sync',
  'v11:customize-workspace': 'Customize',
  'v11:keyboard-shortcuts': 'Shortcuts',
  'v11:save-layout': 'Save layout',
};

function shortPinLabel(a: PaletteActionItem): string {
  if (SHORT_PIN_LABELS[a.id]) return SHORT_PIN_LABELS[a.id];
  const t = a.title.replace(/\s*[—(:].*$/, '').replace(/^(Open|Go to|Switch Theme:)\s+/i, '');
  return t.length > 18 ? `${t.slice(0, 17)}…` : t;
}

// ---------------------------------------------------------------------------
// Named split layouts
// ---------------------------------------------------------------------------

export function loadNamedLayouts(): NamedLayout[] {
  return loadLocalJson(LAYOUTS_KEY, 'saved layouts', (v) => (Array.isArray(v) ? (v as NamedLayout[]) : null), () => []);
}

export function saveNamedLayout(name: string, layout: LayoutStateLike): NamedLayout[] {
  const next = upsertNamedLayout(loadNamedLayouts(), snapshotLayout(name, layout));
  saveLocalJson(LAYOUTS_KEY, next, `the layout "${name}"`);
  return next;
}

export function deleteNamedLayout(name: string): NamedLayout[] {
  const next = loadNamedLayouts().filter((l) => l.name !== name);
  saveLocalJson(LAYOUTS_KEY, next, 'the saved layouts');
  return next;
}

/** Inline "name this layout" prompt (no blocking window.prompt dialogs). */
export function promptLayoutName(onSave: (name: string) => void) {
  openStudioModal({
    id: 'save-layout-modal',
    title: 'Save current split layout',
    width: '420px',
    render: (body, h) => {
      body.innerHTML = `
        <form id="slm-form" style="display:flex;flex-direction:column;gap:8px;">
          <label for="slm-name" style="font-size:12.5px;">Layout name</label>
          <input id="slm-name" class="aug-search-input" style="border:1px solid var(--q-veryverydark);padding:6px;border-radius:4px;" maxlength="60" placeholder="e.g. PDF + Writer R&amp;R" required />
          <div style="display:flex;gap:6px;justify-content:flex-end;">
            <button type="button" class="aug-small-btn" data-close-modal>Cancel</button>
            <button type="submit" class="aug-small-btn primary">Save layout</button>
          </div>
        </form>`;
      body.querySelector('[data-close-modal]')?.addEventListener('click', () => h.close());
      body.querySelector('#slm-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = (body.querySelector('#slm-name') as HTMLInputElement).value.trim();
        if (!v) return;
        h.close();
        onSave(v);
      });
    },
  });
}

// ---------------------------------------------------------------------------
// Customize Workspace dialog (toolbar mode, pins, suites, shortcuts)
// ---------------------------------------------------------------------------

export interface CustomizeCtx {
  actions: PaletteActionItem[];
  onChanged: () => void;
  onToast: (msg: string) => void;
}

type CustomizeTab = 'toolbar' | 'suites' | 'shortcuts';

export function openCustomizeWorkspaceDialog(ctx: CustomizeCtx, initialTab: CustomizeTab = 'toolbar') {
  let tab: CustomizeTab = initialTab;
  let pinFilter = '';
  let recording: ShortcutActionId | null = null;
  let recordHandler: ((e: KeyboardEvent) => void) | null = null;

  const stopRecording = () => {
    if (recordHandler) window.removeEventListener('keydown', recordHandler, true);
    recordHandler = null;
    recording = null;
  };

  const commit = (next: UiCustomization, h: { rerender: () => void }) => {
    saveUiCustomization(next);
    ctx.onChanged();
    h.rerender();
  };

  openStudioModal({
    id: 'customize-workspace-modal',
    title: 'Customize workspace: toolbars, pinned tools, suites & shortcuts',
    width: '860px',
    onClose: stopRecording,
    render: (body, h) => {
      const c = loadUiCustomization();
      const km = resolveKeymap(c.keymapPreset, c.keymapOverrides);
      const conflicts = findKeymapConflicts(km);
      const tabBtn = (id: CustomizeTab, label: string) =>
        `<button role="tab" aria-selected="${tab === id}" class="aug-small-btn ${tab === id ? 'primary' : ''}" data-cw-tab="${id}">${label}</button>`;
      let section = '';
      if (tab === 'toolbar') {
        const filtered = ctx.actions
          .filter((a) => !a.id.startsWith('theme:'))
          .filter((a) => !pinFilter || `${a.title} ${a.subtitle} ${a.keywords ?? ''}`.toLowerCase().includes(pinFilter.toLowerCase()))
          .slice(0, 60);
        const pinned = c.pinnedActionIds
          .map((id) => ctx.actions.find((a) => a.id === id))
          .filter((a): a is PaletteActionItem => Boolean(a));
        section = `
          <fieldset style="border:1px solid var(--q-verydark);padding:8px;border-radius:4px;">
            <legend style="font-weight:700;">Toolbar density</legend>
            ${TOOLBAR_MODES.map(
              (m) => `<label style="display:flex;gap:8px;align-items:flex-start;margin:4px 0;font-size:12.5px;">
                  <input type="radio" name="cw-mode" value="${m.id}" ${c.toolbarMode === m.id ? 'checked' : ''} />
                  <span><strong>${m.label}</strong> — ${escapeHtml(m.description)}</span></label>`
            ).join('')}
            <p style="margin:4px 0 0;font-size:12px;color:var(--q-muted);">Cycle modes anytime with <kbd>${escapeHtml(formatChordsForDisplay(km.cycleToolbarMode))}</kbd>.</p>
          </fieldset>
          <fieldset style="border:1px solid var(--q-verydark);padding:8px;border-radius:4px;margin-top:10px;">
            <legend style="font-weight:700;">Pinned tools (top bar, up to 12)</legend>
            <label style="font-size:12px;display:flex;gap:6px;align-items:center;margin-bottom:6px;"><input type="checkbox" id="cw-pin-labels" ${c.pinnedShowLabels ? 'checked' : ''}/> Show labels next to pinned icons (windows narrower than 1100 px show icons only; hover for the name)</label>
            <ol style="margin:0 0 8px;padding-left:18px;font-size:12.5px;">
              ${
                pinned.length
                  ? pinned
                      .map(
                        (a) => `<li style="margin:2px 0;">${escapeHtml(a.title)}
                          <button class="aug-small-btn" data-pin-up="${escapeHtml(a.id)}" aria-label="Move ${escapeHtml(a.title)} left">←</button>
                          <button class="aug-small-btn" data-pin-down="${escapeHtml(a.id)}" aria-label="Move ${escapeHtml(a.title)} right">→</button>
                          <button class="aug-small-btn" data-pin-toggle="${escapeHtml(a.id)}">Unpin</button></li>`
                      )
                      .join('')
                  : '<li style="list-style:none;color:var(--q-muted);">Nothing pinned yet.</li>'
              }
            </ol>
            <label for="cw-pin-filter" style="font-size:12px;">Find a command to pin</label>
            <input id="cw-pin-filter" value="${escapeHtml(pinFilter)}" placeholder="Search commands…" style="width:100%;padding:5px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-surface);color:var(--q-text);" />
            <ul style="list-style:none;margin:6px 0 0;padding:0;max-height:220px;overflow:auto;font-size:12.5px;">
              ${filtered
                .map(
                  (a) => `<li style="display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-bottom:1px dashed var(--q-verydark);">
                    <span>${escapeHtml(a.title)}</span>
                    <button class="aug-small-btn ${c.pinnedActionIds.includes(a.id) ? 'primary' : ''}" data-pin-toggle="${escapeHtml(a.id)}" aria-pressed="${c.pinnedActionIds.includes(a.id)}">${c.pinnedActionIds.includes(a.id) ? 'Pinned' : 'Pin'}</button></li>`
                )
                .join('')}
            </ul>
          </fieldset>`;
      } else if (tab === 'suites') {
        section = `
          <p style="font-size:12.5px;margin:0 0 8px;">Hide suites you never use. Their launchers and commands disappear; data stays in your vault and comes back when you show the suite again. Home, Library, Reader and Configuration always stay.</p>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:6px;">
            ${HIDEABLE_SUITES.map(
              (s) => `<label style="display:flex;gap:8px;align-items:center;border:1px solid var(--q-verydark);padding:6px;border-radius:4px;font-size:12.5px;">
                <input type="checkbox" data-suite-toggle="${s.id}" ${c.hiddenSuiteIds.includes(s.id) ? '' : 'checked'} />
                <span>${escapeHtml(s.label)}</span></label>`
            ).join('')}
          </div>`;
      } else {
        section = `
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px;">
            <label for="cw-preset" style="font-weight:700;font-size:12.5px;">Preset</label>
            <select id="cw-preset" style="padding:4px;">
              ${(Object.keys(KEYMAP_PRESETS) as KeymapPresetId[])
                .map((p) => `<option value="${p}" ${c.keymapPreset === p ? 'selected' : ''}>${escapeHtml(KEYMAP_PRESETS[p].label)}</option>`)
                .join('')}
            </select>
            <span style="font-size:12px;color:var(--q-muted);">${escapeHtml(KEYMAP_PRESETS[c.keymapPreset].description)}</span>
            <button class="aug-small-btn" id="cw-reset-keys">Reset overrides</button>
          </div>
          <div role="status" aria-live="polite" style="font-size:12.5px;margin-bottom:6px;${conflicts.length ? 'color:var(--accent-danger);font-weight:700;' : 'color:var(--accent-success);'}">
            ${
              conflicts.length
                ? `⚠ ${conflicts.length} conflict(s): ${conflicts
                    .map((cf) => `${escapeHtml(cf.chord)} → ${cf.reason === 'reserved' ? 'reserved for text editing' : cf.actions.join(' + ')}`)
                    .join('; ')}`
                : '✓ No conflicts'
            }
          </div>
          <table class="studio-table" style="width:100%;border-collapse:collapse;font-size:12.5px;">
            <thead><tr><th scope="col" style="text-align:left;">Action</th><th scope="col" style="text-align:left;">Shortcuts (comma-separated)</th><th scope="col"></th></tr></thead>
            <tbody>
              ${SHORTCUT_ACTIONS.map((a) => {
                const conflicting = conflicts.some((cf) => cf.actions.includes(a.id));
                return `<tr>
                  <td>${escapeHtml(a.label)} <span style="color:var(--q-muted);font-size:max(11px, calc(11px * var(--q-fs, 1)));">${escapeHtml(a.group)}</span></td>
                  <td><input aria-label="Shortcuts for ${escapeHtml(a.label)}" data-key-input="${a.id}" value="${escapeHtml(km[a.id].join(', '))}" style="width:100%;padding:3px;border:1px solid ${conflicting ? 'var(--accent-danger)' : 'var(--q-veryverydark)'};border-radius:3px;background:var(--q-surface);color:var(--q-text);" />${conflicting ? '<span class="sr-only">conflict</span>' : ''}</td>
                  <td><button class="aug-small-btn ${recording === a.id ? 'primary' : ''}" data-key-record="${a.id}">${recording === a.id ? 'Press keys…' : 'Record'}</button></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>`;
      }
      body.innerHTML = `
        <div role="tablist" aria-label="Customize sections" style="display:flex;gap:6px;margin-bottom:10px;">
          ${tabBtn('toolbar', 'Toolbar & pinned tools')}${tabBtn('suites', 'Show / hide suites')}${tabBtn('shortcuts', 'Keyboard shortcuts')}
        </div>
        <div role="tabpanel">${section}</div>`;

      body.querySelectorAll<HTMLButtonElement>('[data-cw-tab]').forEach((b) =>
        b.addEventListener('click', () => {
          stopRecording();
          tab = b.dataset.cwTab as CustomizeTab;
          h.rerender();
        })
      );
      body.querySelectorAll<HTMLInputElement>('input[name="cw-mode"]').forEach((r) =>
        r.addEventListener('change', () => {
          commit({ ...loadUiCustomization(), toolbarMode: r.value as ToolbarMode }, h);
          ctx.onToast(`Toolbar mode: ${TOOLBAR_MODES.find((m) => m.id === r.value)?.label}`);
        })
      );
      body.querySelector<HTMLInputElement>('#cw-pin-labels')?.addEventListener('change', (e) =>
        commit({ ...loadUiCustomization(), pinnedShowLabels: (e.target as HTMLInputElement).checked }, h)
      );
      const filterInput = body.querySelector<HTMLInputElement>('#cw-pin-filter');
      filterInput?.addEventListener('input', () => {
        pinFilter = filterInput.value;
        const pos = filterInput.selectionStart;
        h.rerender();
        const again = body.querySelector<HTMLInputElement>('#cw-pin-filter');
        again?.focus();
        if (pos !== null) again?.setSelectionRange(pos, pos);
      });
      body.querySelectorAll<HTMLButtonElement>('[data-pin-toggle]').forEach((b) =>
        b.addEventListener('click', () => commit(togglePinned(loadUiCustomization(), b.dataset.pinToggle!), h))
      );
      body.querySelectorAll<HTMLButtonElement>('[data-pin-up]').forEach((b) =>
        b.addEventListener('click', () => commit(movePinned(loadUiCustomization(), b.dataset.pinUp!, -1), h))
      );
      body.querySelectorAll<HTMLButtonElement>('[data-pin-down]').forEach((b) =>
        b.addEventListener('click', () => commit(movePinned(loadUiCustomization(), b.dataset.pinDown!, 1), h))
      );
      body.querySelectorAll<HTMLInputElement>('[data-suite-toggle]').forEach((cb) =>
        cb.addEventListener('change', () => {
          const cur = loadUiCustomization();
          const id = cb.dataset.suiteToggle!;
          const hidden = new Set(cur.hiddenSuiteIds);
          if (cb.checked) hidden.delete(id);
          else hidden.add(id);
          commit({ ...cur, hiddenSuiteIds: Array.from(hidden) }, h);
        })
      );
      body.querySelector<HTMLSelectElement>('#cw-preset')?.addEventListener('change', (e) =>
        commit({ ...loadUiCustomization(), keymapPreset: (e.target as HTMLSelectElement).value as KeymapPresetId, keymapOverrides: {} }, h)
      );
      body.querySelector('#cw-reset-keys')?.addEventListener('click', () => commit({ ...loadUiCustomization(), keymapOverrides: {} }, h));
      body.querySelectorAll<HTMLInputElement>('[data-key-input]').forEach((inp) =>
        inp.addEventListener('change', () => {
          const id = inp.dataset.keyInput as ShortcutActionId;
          const chords = inp.value.split(',').map((x) => normalizeChord(x)).filter(Boolean);
          const cur = loadUiCustomization();
          commit({ ...cur, keymapOverrides: { ...cur.keymapOverrides, [id]: chords } }, h);
        })
      );
      body.querySelectorAll<HTMLButtonElement>('[data-key-record]').forEach((b) =>
        b.addEventListener('click', () => {
          const id = b.dataset.keyRecord as ShortcutActionId;
          stopRecording();
          recording = id;
          recordHandler = (e: KeyboardEvent) => {
            if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
            e.preventDefault();
            e.stopPropagation();
            const chord = eventToChord(e);
            stopRecording();
            if (chord && chord !== 'Escape') {
              const cur = loadUiCustomization();
              const existing = resolveKeymap(cur.keymapPreset, cur.keymapOverrides)[id];
              commit({ ...cur, keymapOverrides: { ...cur.keymapOverrides, [id]: [chord, ...existing.filter((c2) => c2 !== chord)] } }, h);
            } else {
              h.rerender();
            }
          };
          window.addEventListener('keydown', recordHandler, true);
          h.rerender();
        })
      );
    },
  });
}

export function openToolbarModeMenu(anchor: HTMLElement, onChanged: () => void) {
  const c = loadUiCustomization();
  openPopupBelowButton(
    anchor,
    TOOLBAR_MODES.map((m) => ({
      label: m.label,
      checked: c.toolbarMode === m.id,
      onClick: () => {
        saveUiCustomization({ ...loadUiCustomization(), toolbarMode: m.id });
        onChanged();
      },
    }))
  );
}
