// Sidebar layout manager: per-view sidebar configs, section ordering, the sections modal and header bar.

import { escapeHtml } from './html_util';
import { icon } from './icons';
import { preserveUnreadable, readLocal, saveLocalJson } from './local_store';

// ============================================================================
// 2. Universal Reshapable, Movable & Reorderable Sidebar Layout Manager
// ============================================================================

export type SidebarId =
  | 'start_right'
  | 'library_left'
  | 'library_right'
  | 'reader_left'
  | 'reader_right';

export type SidebarDockMode = 'left' | 'right' | 'bottom' | 'float';

export interface SidebarPanelConfig {
  id: SidebarId;
  title: string;
  dock: SidebarDockMode;
  collapsed: boolean;
  widthPx: number;
  defaultWidthPx: number;
  minWidthPx: number;
  maxWidthPx: number;
  bottomHeightPx: number;
  floatRect: { x: number; y: number; w: number; h: number };
  sectionOrder: string[];
  hiddenSections: string[];
}

const SIDEBAR_STORAGE_KEY = 'folio_sidebar_layouts_v7';

export function createDefaultSidebarLayouts(): Record<SidebarId, SidebarPanelConfig> {
  return {
    start_right: {
      id: 'start_right',
      title: 'Quick-Start & Studio Tools',
      dock: 'right',
      collapsed: false,
      widthPx: 288,
      defaultWidthPx: 288,
      minWidthPx: 190,
      maxWidthPx: 500,
      bottomHeightPx: 220,
      floatRect: { x: 980, y: 92, w: 310, h: 520 },
      sectionOrder: ['webcasts', 'extensions'],
      hiddenSections: [],
    },
    library_left: {
      id: 'library_left',
      title: 'Filter Explorer',
      dock: 'left',
      collapsed: false,
      widthPx: 252,
      defaultWidthPx: 252,
      minWidthPx: 175,
      maxWidthPx: 480,
      bottomHeightPx: 230,
      floatRect: { x: 40, y: 100, w: 280, h: 560 },
      sectionOrder: [
        'sort',
        'tags',
        'autotags',
        'stage',
        'author',
        'publication',
        'year',
        'rating',
        'theme',
        'type',
      ],
      hiddenSections: [],
    },
    library_right: {
      id: 'library_right',
      title: 'Document Inspector',
      dock: 'right',
      collapsed: false,
      widthPx: 308,
      defaultWidthPx: 308,
      minWidthPx: 210,
      maxWidthPx: 560,
      bottomHeightPx: 250,
      floatRect: { x: 960, y: 100, w: 340, h: 600 },
      sectionOrder: ['properties', 'annotations', 'preview'],
      hiddenSections: [],
    },
    reader_left: {
      id: 'reader_left',
      title: 'Discovery InfoBar',
      dock: 'left',
      collapsed: false,
      widthPx: 214,
      defaultWidthPx: 214,
      minWidthPx: 165,
      maxWidthPx: 440,
      bottomHeightPx: 215,
      floatRect: { x: 36, y: 104, w: 260, h: 540 },
      sectionOrder: [
        'duplicates',
        'online',
        'linked',
        'citations',
        'also_by',
        'keywords',
        'themes',
        'relevant',
        'portals',
      ],
      hiddenSections: [],
    },
    reader_right: {
      id: 'reader_right',
      title: 'Metadata & Notes',
      dock: 'right',
      collapsed: false,
      widthPx: 274,
      defaultWidthPx: 274,
      minWidthPx: 200,
      maxWidthPx: 540,
      bottomHeightPx: 240,
      floatRect: { x: 980, y: 104, w: 320, h: 580 },
      sectionOrder: ['properties', 'annotations', 'preview'],
      hiddenSections: [],
    },
  };
}

let cachedSidebarLayouts: Record<SidebarId, SidebarPanelConfig> | null = null;

export function getSidebarLayouts(): Record<SidebarId, SidebarPanelConfig> {
  if (cachedSidebarLayouts) return cachedSidebarLayouts;
  const defaults = createDefaultSidebarLayouts();
  try {
    const raw = readLocal(SIDEBAR_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<SidebarId, Partial<SidebarPanelConfig>>>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not a sidebar layout');
      for (const k of Object.keys(defaults) as SidebarId[]) {
        if (parsed[k]) {
          defaults[k] = {
            ...defaults[k],
            ...parsed[k],
            floatRect: { ...defaults[k].floatRect, ...(parsed[k]?.floatRect ?? {}) },
            sectionOrder:
              Array.isArray(parsed[k]?.sectionOrder) && parsed[k]!.sectionOrder!.length > 0
                ? parsed[k]!.sectionOrder!
                : defaults[k].sectionOrder,
            hiddenSections: Array.isArray(parsed[k]?.hiddenSections)
              ? parsed[k]!.hiddenSections!
              : [],
          };
        }
      }
    }
  } catch {
    preserveUnreadable(SIDEBAR_STORAGE_KEY, 'sidebar layout');
  }
  cachedSidebarLayouts = defaults;
  return defaults;
}

export function saveSidebarLayouts() {
  if (!cachedSidebarLayouts) return;
  saveLocalJson(SIDEBAR_STORAGE_KEY, cachedSidebarLayouts, 'the sidebar layout');
}

export function resetAllSidebarLayouts() {
  cachedSidebarLayouts = createDefaultSidebarLayouts();
  saveSidebarLayouts();
}

export function swapViewSidebars(view: 'start' | 'library' | 'reader') {
  const layouts = getSidebarLayouts();
  if (view === 'start') {
    layouts.start_right.dock = layouts.start_right.dock === 'left' ? 'right' : 'left';
    layouts.start_right.collapsed = false;
  } else if (view === 'library') {
    const a = layouts.library_left.dock;
    const b = layouts.library_right.dock;
    if ((a === 'left' && b === 'right') || (a === 'right' && b === 'left')) {
      layouts.library_left.dock = b;
      layouts.library_right.dock = a;
    } else {
      layouts.library_left.dock = a === 'left' ? 'right' : 'left';
      layouts.library_right.dock = layouts.library_left.dock === 'left' ? 'right' : 'left';
    }
    layouts.library_left.collapsed = false;
    layouts.library_right.collapsed = false;
  } else {
    const a = layouts.reader_left.dock;
    const b = layouts.reader_right.dock;
    if ((a === 'left' && b === 'right') || (a === 'right' && b === 'left')) {
      layouts.reader_left.dock = b;
      layouts.reader_right.dock = a;
    } else {
      layouts.reader_left.dock = a === 'left' ? 'right' : 'left';
      layouts.reader_right.dock = layouts.reader_left.dock === 'left' ? 'right' : 'left';
    }
    layouts.reader_left.collapsed = false;
    layouts.reader_right.collapsed = false;
  }
  saveSidebarLayouts();
}

export function orderAndFilterSections<T extends { id: string }>(
  items: T[],
  cfg: SidebarPanelConfig
): T[] {
  const orderMap = new Map<string, number>();
  cfg.sectionOrder.forEach((id, i) => orderMap.set(id, i));
  const hidden = new Set(cfg.hiddenSections);
  const visible = items.filter((it) => !hidden.has(it.id));
  const pool = visible.length > 0 ? visible : items.slice(0, 1);
  return [...pool].sort((a, b) => (orderMap.get(a.id) ?? 999) - (orderMap.get(b.id) ?? 999));
}

export interface SidebarSectionMeta {
  id: string;
  label: string;
}

export function openSidebarSectionsModal(
  sidebarId: SidebarId,
  availableSections: SidebarSectionMeta[],
  onChanged: () => void
) {
  document.getElementById('qiqqa-sidebar-sections-modal')?.remove();
  const layouts = getSidebarLayouts();
  const cfg = layouts[sidebarId];
  // Ensure every available section ID is present in sectionOrder
  for (const s of availableSections) {
    if (!cfg.sectionOrder.includes(s.id)) cfg.sectionOrder.push(s.id);
  }

  const wrap = document.createElement('div');
  wrap.id = 'qiqqa-sidebar-sections-modal';
  wrap.className = 'qiqqa-modal-backdrop';

  const renderInner = () => {
    const orderedIds = cfg.sectionOrder.filter((id) => availableSections.some((s) => s.id === id));
    wrap.innerHTML = `
      <div class="qiqqa-modal-window" style="width:460px;">
        <div class="qiqqa-modal-titlebar">
          <span>Customize Sidebar: ${escapeHtml(cfg.title)}</span>
          <button class="aug-small-btn" id="qssm-close" aria-label="Close dialog" title="Close dialog">✕</button>
        </div>
        <div style="padding:12px 14px;background:var(--q-surface);display:flex;flex-direction:column;gap:10px;">
          <div>
            <div style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-bottom:5px;">Dock Position &amp; Width</div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              ${(['left', 'right', 'bottom', 'float'] as SidebarDockMode[])
                .map(
                  (d) =>
                    `<button class="aug-small-btn ${cfg.dock === d ? 'primary' : ''}" data-qssm-dock="${d}">${
                      d === 'left'
                        ? '◧ Dock Left'
                        : d === 'right'
                          ? '◨ Dock Right'
                          : d === 'bottom'
                            ? '⬓ Dock Bottom'
                            : '❐ Float Panel'
                    }</button>`
                )
                .join('')}
              <button class="aug-small-btn" id="qssm-reset-size" title="Reset width/height to default">↺ Reset Size (${cfg.defaultWidthPx}px)</button>
            </div>
          </div>

          <div>
            <div style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-bottom:4px;">Reorder &amp; Show/Hide Sections</div>
            <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);margin-bottom:6px;">Use ↑/↓ to reorder sections or uncheck sections you rarely use.</div>
            <div style="display:flex;flex-direction:column;gap:4px;max-height:280px;overflow-y:auto;">
              ${orderedIds
                .map((id, idx) => {
                  const meta = availableSections.find((s) => s.id === id)!;
                  const visible = !cfg.hiddenSections.includes(id);
                  return `
                    <div style="display:flex;align-items:center;justify-content:space-between;padding:5px 8px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;">
                      <label style="display:flex;align-items:center;gap:7px;cursor:pointer;font-size:12px;font-weight:500;">
                        <input type="checkbox" data-qssm-vis="${escapeHtml(id)}" ${visible ? 'checked' : ''} />
                        <span>${escapeHtml(meta.label)}</span>
                      </label>
                      <div style="display:inline-flex;gap:3px;">
                        <button aria-label="Move section up" class="aug-small-btn" data-qssm-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move section up">↑</button>
                        <button aria-label="Move section down" class="aug-small-btn" data-qssm-dn="${idx}" ${idx === orderedIds.length - 1 ? 'disabled' : ''} title="Move section down">↓</button>
                      </div>
                    </div>`;
                })
                .join('')}
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;padding-top:4px;border-top:1px solid var(--q-verydark);">
            <button class="aug-small-btn" id="qssm-reset-all">Restore Default Order</button>
            <button class="aug-small-btn primary" id="qssm-done">Done</button>
          </div>
        </div>
      </div>
    `;

    wrap.querySelectorAll<HTMLButtonElement>('[data-qssm-dock]').forEach((btn) =>
      btn.addEventListener('click', () => {
        cfg.dock = btn.dataset.qssmDock as SidebarDockMode;
        cfg.collapsed = false;
        saveSidebarLayouts();
        onChanged();
        renderInner();
      })
    );
    wrap.querySelector('#qssm-reset-size')?.addEventListener('click', () => {
      cfg.widthPx = cfg.defaultWidthPx;
      cfg.bottomHeightPx = 225;
      saveSidebarLayouts();
      onChanged();
    });
    wrap.querySelectorAll<HTMLInputElement>('[data-qssm-vis]').forEach((chk) =>
      chk.addEventListener('change', () => {
        const id = chk.dataset.qssmVis!;
        if (chk.checked) {
          cfg.hiddenSections = cfg.hiddenSections.filter((x) => x !== id);
        } else {
          const remaining = availableSections.filter(
            (s) => s.id !== id && !cfg.hiddenSections.includes(s.id)
          );
          if (remaining.length > 0 && !cfg.hiddenSections.includes(id)) {
            cfg.hiddenSections.push(id);
          } else {
            chk.checked = true;
          }
        }
        saveSidebarLayouts();
        onChanged();
      })
    );
    wrap.querySelectorAll<HTMLButtonElement>('[data-qssm-up]').forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.qssmUp);
        if (i > 0) {
          const tmp = orderedIds[i - 1];
          orderedIds[i - 1] = orderedIds[i];
          orderedIds[i] = tmp;
          cfg.sectionOrder = orderedIds;
          saveSidebarLayouts();
          onChanged();
          renderInner();
        }
      })
    );
    wrap.querySelectorAll<HTMLButtonElement>('[data-qssm-dn]').forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.qssmDn);
        if (i < orderedIds.length - 1) {
          const tmp = orderedIds[i + 1];
          orderedIds[i + 1] = orderedIds[i];
          orderedIds[i] = tmp;
          cfg.sectionOrder = orderedIds;
          saveSidebarLayouts();
          onChanged();
          renderInner();
        }
      })
    );
    wrap.querySelector('#qssm-reset-all')?.addEventListener('click', () => {
      const def = createDefaultSidebarLayouts()[sidebarId];
      cfg.sectionOrder = [...def.sectionOrder];
      cfg.hiddenSections = [];
      saveSidebarLayouts();
      onChanged();
      renderInner();
    });
    const closeModal = () => {
      window.removeEventListener('keydown', onEsc, true);
      wrap.remove();
    };
    wrap.querySelector('#qssm-close')?.addEventListener('click', closeModal);
    wrap.querySelector('#qssm-done')?.addEventListener('click', closeModal);
  };

  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      window.removeEventListener('keydown', onEsc, true);
      wrap.remove();
    }
  };
  window.addEventListener('keydown', onEsc, true);

  renderInner();
  wrap.addEventListener('click', (ev) => {
    if (ev.target === wrap) {
      window.removeEventListener('keydown', onEsc, true);
      wrap.remove();
    }
  });
  document.body.appendChild(wrap);
}

/**
 * Renders the sleek 24px reshapable/movable header bar inside any sidebar panel,
 * wiring Swap Left/Right, Dock Bottom, Float Panel, Customize Sections, and Collapse.
 */
export function renderSidebarHeaderBarHtml(
  sidebarId: SidebarId,
  overrideTitle?: string
): string {
  const cfg = getSidebarLayouts()[sidebarId];
  const title = overrideTitle || cfg.title;
  return `
    <div class="q-sidebar-header-bar" data-sb-header="${sidebarId}">
      <span class="q-sidebar-header-title" title="${escapeHtml(title)} — Drag splitter edge to resize, or move Left / Right / Bottom / Float!">${escapeHtml(title)}</span>
      <span class="q-sidebar-header-actions">
        <button class="q-sb-icon-btn" data-sb-swap="${sidebarId}" title="Move / Swap Sidebar Left ↔ Right">${icon('swap_h', 12)}</button>
        <button class="q-sb-icon-btn ${cfg.dock === 'bottom' ? 'active' : ''}" data-sb-bottom="${sidebarId}" title="${cfg.dock === 'bottom' ? 'Dock back to Side' : 'Dock Sidebar at Bottom'}">${icon('dock_bottom', 12)}</button>
        <button class="q-sb-icon-btn ${cfg.dock === 'float' ? 'active' : ''}" data-sb-float="${sidebarId}" title="${cfg.dock === 'float' ? 'Pin Floating Panel back to Side' : 'Detach as Floating Draggable Panel'}">${icon('dock_float', 12)}</button>
        <button class="q-sb-icon-btn" data-sb-gear="${sidebarId}" title="Reorder or Show/Hide Sections in this Sidebar">${icon('settings', 12)}</button>
        <button aria-label="${cfg.dock === 'float' ? 'Dock & Collapse Sidebar' : 'Collapse Sidebar'}" class="q-sb-icon-btn" data-sb-collapse="${sidebarId}" title="${cfg.dock === 'float' ? 'Dock & Collapse Sidebar' : 'Collapse Sidebar'}">✕</button>
      </span>
    </div>
  `;
}
