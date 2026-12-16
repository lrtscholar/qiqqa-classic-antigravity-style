// 1-for-1 Clean-Sheet Port of Classic Qiqqa Utilities/GUI/DualTabbedLayout.cs + ItemHeader.xaml.cs
// + CrossLibrarySearchControl.xaml
// Implements Qiqqa's signature top DockingManager where Home (F1) is pinned on the left,
// QiqqaTopLogoControl sits on the right, and right-clicking ANY tab header docks that tab into
// Top-Left, Top-Right, Bottom-Left, Bottom-Right (2x2 Quarters), or a Floating OS Window!

import type { DocRecord, GroundedExcerptDto, SearchHitDto } from './bridge';
import { icon, type IconName } from './icons';
import { html, setHtml } from './html_util';
import { snippetParts, snippetText } from './quick_search_core';
let tabOverflowObserver: ResizeObserver | null = null;
import { escapeHtml, openPopupBelowButton, openPopupMenuAt, type PopupMenuEntry } from './qiqqa_widgets';

export type DockLocation = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export type DockTabKind =
  | 'start'
  | 'library'
  | 'reader'
  | 'incite'
  | 'expedition'
  | 'canvas'
  | 'web'
  | 'sniffer'
  | 'pivot'
  | 'duplicates'
  | 'annreport'
  | 'crosssearch'
  | 'manual'
  | 'settings'
  | 'word'
  | 'sheet'
  | 'ink'
  | 'notes'
  | 'srs'
  | 'review'
  | 'publish'
  | 'workspace'
  | 'journals'
  | 'matrix'
  | 'discourse'
  | 'shelf3d'
  | 'cpu_ai'
  | 'knowledge_suite'
  | 'office_stats'
  | 'open_discovery'
  | 'submission_desk'
  | 'clipboard';

export interface DockTab {
  id: string;
  kind: DockTabKind;
  title: string;
  iconName: IconName;
  canClose: boolean;
  location: DockLocation;
  libraryId?: string;
  docId?: string;
  badge?: string;
  tintColor?: string;
}

export interface DockLayoutState {
  tabs: DockTab[];
  activeTabByGroup: Record<DockLocation, string>;
  focusedGroup: DockLocation;
  topSplitRatio: number; // 0.18 .. 0.82
  bottomSplitRatio: number; // 0.18 .. 0.82
  rowSplitRatio: number; // 0.20 .. 0.80
}

export function createInitialDockLayoutState(): DockLayoutState {
  return {
    tabs: [
      {
        id: 'start',
        kind: 'start',
        title: 'Home (F1)',
        iconName: 'home',
        canClose: false,
        location: 'top-left',
      },
      {
        id: 'library',
        kind: 'library',
        title: 'Research Library',
        iconName: 'library',
        canClose: true,
        location: 'top-left',
        libraryId: 'default',
      },
    ],
    activeTabByGroup: {
      'top-left': 'start',
      'top-right': '',
      'bottom-left': '',
      'bottom-right': '',
    },
    focusedGroup: 'top-left',
    topSplitRatio: 0.52,
    bottomSplitRatio: 0.5,
    rowSplitRatio: 0.56,
  };
}

export function normalizeDockActiveTabs(d: DockLayoutState) {
  const locs: DockLocation[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
  for (const loc of locs) {
    const groupTabs = d.tabs.filter((t) => t.location === loc);
    if (groupTabs.length === 0) {
      d.activeTabByGroup[loc] = '';
    } else if (!groupTabs.some((t) => t.id === d.activeTabByGroup[loc])) {
      d.activeTabByGroup[loc] = groupTabs[groupTabs.length - 1].id;
    }
  }
  if (!d.activeTabByGroup[d.focusedGroup]) {
    d.focusedGroup =
      locs.find((loc) => Boolean(d.activeTabByGroup[loc])) ?? 'top-left';
  }
}

export interface DualTabbedLayoutCallbacks {
  isTauri: boolean;
  onActivateTab: (tab: DockTab) => void;
  onFocusTab?: (tab: DockTab, cause: 'layout' | 'interaction') => void;
  onMoveTab: (tabId: string, dest: DockLocation) => void;
  onUnsplitAll?: () => void;
  onFloatTab: (tab: DockTab) => void;
  onCloneTab: (tab: DockTab) => void;
  onSplitDocRefs: (tab: DockTab) => void;
  onCloseTab: (tabId: string) => void;
  onCloseOtherTabs: (keepTabId: string) => void;
  onRenderPaneContent: (paneEl: HTMLElement, tab: DockTab) => void;
  onOpenCommandPalette?: () => void;
  onOpenAppearanceDrawer?: () => void;
  /** v1.1.0: extra Split ▾ menu entries (saved named layouts, synchronized scrolling, ...). */
  buildExtraSplitMenuEntries?: () => PopupMenuEntry[];
  /** v1.1.0: fills the pinned-tools slot in the header with the user's pinned commands. */
  onMountPinnedTools?: (slot: HTMLElement) => void;
}

export function renderDualTabbedLayout(
  host: HTMLElement,
  d: DockLayoutState,
  cb: DualTabbedLayoutCallbacks
) {
  normalizeDockActiveTabs(d);
  // A close, move or layout restore can reveal another tab without a click.
  const focused = d.tabs.find((tab) => tab.id === d.activeTabByGroup[d.focusedGroup]);
  if (focused) cb.onFocusTab?.(focused, 'layout');
  const tl = d.tabs.filter((t) => t.location === 'top-left');
  const tr = d.tabs.filter((t) => t.location === 'top-right');
  const bl = d.tabs.filter((t) => t.location === 'bottom-left');
  const br = d.tabs.filter((t) => t.location === 'bottom-right');

  const populatedGroupCount = [tl, tr, bl, br].filter((g) => g.length > 0).length;
  const isSplitView = populatedGroupCount > 1;
  const hasTopRow = tl.length > 0 || tr.length > 0;
  const hasBottomRow = bl.length > 0 || br.length > 0;

  const renderGroupHtml = (loc: DockLocation, groupTabs: DockTab[], showLogo: boolean, flexBasisPct: number) => {
    const activeId = d.activeTabByGroup[loc];
    return `
      <div class="dtl-group" data-dtl-group="${loc}" style="flex:${flexBasisPct} 1 0%;">
        <div class="dtl-tabstrip">
          <div class="dtl-tabs-scroll">
            ${groupTabs
              .map((t) => {
                const isActive = t.id === activeId;
                const tintStyle = t.tintColor
                  ? `border-top:3px solid ${escapeHtml(t.tintColor)};`
                  : '';
                return `
                  <div class="dtl-tab ${isActive ? 'active' : ''}" data-dtl-tab="${escapeHtml(t.id)}" style="${tintStyle}" title="${escapeHtml(t.title)} — Right-click to split Left/Right/Bottom or Float">
                    ${icon(t.iconName, 14)}
                    ${html`<button type="button" class="dtl-tab-title" title="${t.title}" aria-current="${isActive ? 'page' : 'false'}">${t.title}</button>`}
                    ${t.badge ? `<span class="is-13ea1c4 qiqqa-logo-sub">${escapeHtml(t.badge)}</span>` : ''}
                    ${
                      t.canClose
                        ? `<button aria-label="Close ${escapeHtml(t.title)}" class="dtl-tab-close" data-dtl-close="${escapeHtml(t.id)}" title="Close pane (Ctrl+W)">✕</button>`
                        : ''
                    }
                  </div>`;
              })
              .join('')}
          </div>
          ${
            showLogo
              ? `
            <div class="dtl-quick-actions-cluster">
              ${
                isSplitView && cb.onUnsplitAll
                  ? `<button class="dtl-top-pill dtl-unsplit-pill" id="dtl-btn-unsplit" aria-label="Unsplit" title="Merge all split panes back into a single full-width workspace (Alt+1)">
                      ${icon('close', 12)} <span>Unsplit</span>
                    </button>`
                  : ''
              }
              <div class="dtl-pinned-tools" id="dtl-pinned-tools" role="toolbar" aria-label="Pinned tools"></div>
              <button class="dtl-top-pill" id="dtl-btn-cmdk" title="Find Any Command, Option, Theme, Tag, or Paper (Ctrl+K / Cmd+K)">
                ${icon('command', 13)} <span>Commands</span> <kbd data-chord-for="palette">Ctrl+K</kbd>
              </button>
              <button class="dtl-top-pill" id="dtl-btn-quick-split" title="Split or Dock the Active Tab Side-by-Side, Top/Bottom, 2×2 Quarters, or Floating">
                ${icon('split', 13)} <span>Split ▾</span>
              </button>
              <button class="dtl-top-pill" id="dtl-btn-themes" title="Themes, custom palette, sidebars and workspace presets">
                ${icon('palette', 13)} <span>Themes</span>
              </button>
              <div class="qiqqa-top-logo" title="Qiqqa Classic · Folio Studio. Right-click any tab to split or float it.">
                <span class="qiqqa-logo-wordmark">Qiqqa</span>
                <span class="qiqqa-logo-sub">${cb.isTauri ? 'Desktop' : 'Browser preview'}</span>
              </div>
            </div>`
              : ''
          }
        </div>
        <div class="dtl-content" data-dtl-content="${loc}"></div>
      </div>`;
  };

  const topRowHtml = (() => {
    if (!hasTopRow) return '';
    const rowPct = hasBottomRow ? d.rowSplitRatio * 100 : 100;
    const showLogoOnLeft = tr.length === 0;
    const leftPct = tr.length > 0 ? d.topSplitRatio * 100 : 100;
    const rightPct = tl.length > 0 ? (1 - d.topSplitRatio) * 100 : 100;
    return `
      <div class="dtl-row" id="dtl-row-top" style="flex:${rowPct} 1 0%;">
        ${tl.length > 0 ? renderGroupHtml('top-left', tl, showLogoOnLeft, leftPct) : ''}
        ${tl.length > 0 && tr.length > 0 ? `<div class="dtl-splitter-v" id="dtl-split-top-v" title="Drag to resize left/right split (double-click for 50/50)"></div>` : ''}
        ${tr.length > 0 ? renderGroupHtml('top-right', tr, true, rightPct) : ''}
      </div>`;
  })();

  const bottomRowHtml = (() => {
    if (!hasBottomRow) return '';
    const rowPct = hasTopRow ? (1 - d.rowSplitRatio) * 100 : 100;
    const leftPct = br.length > 0 ? d.bottomSplitRatio * 100 : 100;
    const rightPct = bl.length > 0 ? (1 - d.bottomSplitRatio) * 100 : 100;
    return `
      <div class="dtl-row" id="dtl-row-bottom" style="flex:${rowPct} 1 0%;">
        ${bl.length > 0 ? renderGroupHtml('bottom-left', bl, !hasTopRow && br.length === 0, leftPct) : ''}
        ${bl.length > 0 && br.length > 0 ? `<div class="dtl-splitter-v" id="dtl-split-bot-v" title="Drag to resize bottom split (double-click for 50/50)"></div>` : ''}
        ${br.length > 0 ? renderGroupHtml('bottom-right', br, !hasTopRow, rightPct) : ''}
      </div>`;
  })();

  host.innerHTML = `
    ${topRowHtml}
    ${hasTopRow && hasBottomRow ? `<div class="dtl-splitter-h" id="dtl-split-row-h" title="Drag to resize top/bottom split (double-click for 50/50)"></div>` : ''}
    ${bottomRowHtml}
  `;

  // Wire tab click, middle-click close, close button, and right-click ItemHeader docking menu
  host.querySelectorAll<HTMLElement>('[data-dtl-tab]').forEach((tabEl) => {
    const tabId = tabEl.dataset.dtlTab!;
    const tab = d.tabs.find((x) => x.id === tabId);
    if (!tab) return;

    tabEl.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-dtl-close]')) return;
      const byKey = e.detail === 0 && (e.target as Element).matches('.dtl-tab-title');
      cb.onActivateTab(tab);
      // Most activations rebuild the strip. Respect any explicit editor focus.
      if (byKey) requestAnimationFrame(() => {
        if (document.activeElement === document.body) {
          document.querySelector<HTMLButtonElement>(
            `[data-dtl-tab="${CSS.escape(tabId)}"].active .dtl-tab-title`
          )?.focus({ preventScroll: true });
        }
      });
    });

    tabEl.addEventListener('auxclick', (e) => {
      if (e.button === 1 && tab.canClose) {
        e.preventDefault();
        cb.onCloseTab(tab.id);
      }
    });

    tabEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const entries: PopupMenuEntry[] = [
        { kind: 'header', label: 'Classic Qiqqa DualTabbedLayout Docking' },
      ];
      if (isSplitView && cb.onUnsplitAll) {
        entries.push(
          {
            label: 'Unsplit Workspace (Merge All Panes — Alt+1)',
            iconName: 'dock_left',
            onClick: () => cb.onUnsplitAll?.(),
          },
          { kind: 'separator' }
        );
      }
      entries.push(
        {
          label: 'Move pane to top-left-hand group',
          iconName: 'dock_left',
          checked: tab.location === 'top-left',
          onClick: () => cb.onMoveTab(tab.id, 'top-left'),
        },
        {
          label: 'Move pane to top-right-hand group (Split Side-by-Side)',
          iconName: 'dock_right',
          checked: tab.location === 'top-right',
          onClick: () => cb.onMoveTab(tab.id, 'top-right'),
        },
        {
          label: 'Move pane to bottom-left group (Split Top/Bottom)',
          iconName: 'dock_bottom',
          checked: tab.location === 'bottom-left',
          onClick: () => cb.onMoveTab(tab.id, 'bottom-left'),
        },
        {
          label: 'Move pane to bottom-right group (2×2 Quarters)',
          iconName: 'split',
          checked: tab.location === 'bottom-right',
          onClick: () => cb.onMoveTab(tab.id, 'bottom-right'),
        },
        {
          label: 'Move pane to a floating window (Multi-Monitor)',
          iconName: 'dock_float',
          onClick: () => cb.onFloatTab(tab),
        }
      );
      if (tab.kind === 'reader') {
        entries.push(
          { kind: 'separator' },
          {
            label: 'Open in another tab (Clone PDF/EPUB)',
            iconName: 'copy',
            onClick: () => cb.onCloneTab(tab),
          },
          {
            label: 'Split Same Paper + References Section',
            iconName: 'split',
            onClick: () => cb.onSplitDocRefs(tab),
          }
        );
      }
      if (tab.canClose) {
        entries.push(
          { kind: 'separator' },
          {
            label: 'Close pane (Ctrl+W)',
            iconName: 'close',
            onClick: () => cb.onCloseTab(tab.id),
          },
          {
            label: 'Close all other panes',
            onClick: () => cb.onCloseOtherTabs(tab.id),
          }
        );
      }
      openPopupMenuAt(e.clientX, e.clientY, entries);
    });
  });

  host.querySelectorAll<HTMLButtonElement>('[data-dtl-close]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      cb.onCloseTab(btn.dataset.dtlClose!);
    })
  );

  host.querySelector('#dtl-btn-unsplit')?.addEventListener('click', (e) => {
    e.stopPropagation();
    cb.onUnsplitAll?.();
  });
  host.querySelector('#dtl-btn-cmdk')?.addEventListener('click', (e) => {
    e.stopPropagation();
    cb.onOpenCommandPalette?.();
  });
  host.querySelector('#dtl-btn-themes')?.addEventListener('click', (e) => {
    e.stopPropagation();
    cb.onOpenAppearanceDrawer?.();
  });
  const btnQuickSplit = host.querySelector<HTMLElement>('#dtl-btn-quick-split');
  btnQuickSplit?.addEventListener('click', (e) => {
    e.stopPropagation();
    const activeId = d.activeTabByGroup[d.focusedGroup];
    const activeTab = d.tabs.find((x) => x.id === activeId) ?? d.tabs[d.tabs.length - 1];
    if (!activeTab) return;
    const entries: PopupMenuEntry[] = [
      { kind: 'header', label: `Split / Dock "${activeTab.title}"` },
    ];
    if (isSplitView && cb.onUnsplitAll) {
      entries.push(
        {
          label: 'Unsplit Workspace (Single Full-Width Pane — Alt+1)',
          iconName: 'close',
          onClick: () => cb.onUnsplitAll?.(),
        },
        { kind: 'separator' }
      );
    }
    entries.push(
      {
        label: 'Dock Top-Left (Primary Pane)',
        iconName: 'dock_left',
        checked: activeTab.location === 'top-left',
        onClick: () => cb.onMoveTab(activeTab.id, 'top-left'),
      },
      {
        label: 'Split Side-by-Side (Dock Top-Right)',
        iconName: 'dock_right',
        checked: activeTab.location === 'top-right',
        onClick: () => cb.onMoveTab(activeTab.id, 'top-right'),
      },
      {
        label: 'Split Top / Bottom (Dock Bottom-Left)',
        iconName: 'dock_bottom',
        checked: activeTab.location === 'bottom-left',
        onClick: () => cb.onMoveTab(activeTab.id, 'bottom-left'),
      },
      {
        label: 'Dock 2×2 Quarters (Bottom-Right)',
        iconName: 'split',
        checked: activeTab.location === 'bottom-right',
        onClick: () => cb.onMoveTab(activeTab.id, 'bottom-right'),
      },
      {
        label: 'Pop Out to Floating Multi-Monitor Window ↗',
        iconName: 'dock_float',
        onClick: () => cb.onFloatTab(activeTab),
      }
    );
    if (activeTab.kind === 'reader') {
      entries.push(
        { kind: 'separator' },
        {
          label: 'Clone Paper into Side-by-Side Tab',
          iconName: 'copy',
          onClick: () => cb.onCloneTab(activeTab),
        },
        {
          label: 'Split Same Paper + References Section',
          iconName: 'split',
          onClick: () => cb.onSplitDocRefs(activeTab),
        }
      );
    }
    const extra = cb.buildExtraSplitMenuEntries?.() ?? [];
    if (extra.length > 0) entries.push({ kind: 'separator' }, ...extra);
    openPopupBelowButton(btnQuickSplit, entries);
  });
  const pinnedSlot = host.querySelector<HTMLElement>('#dtl-pinned-tools');
  if (pinnedSlot) cb.onMountPinnedTools?.(pinnedSlot);
  // When a group's tabs do not all fit, add a "tab list" button that lists every tab in that group.
  // Scroll a strip so its active tab shows whole (after the "more" button has taken its space).
  const revealActiveTab = (strip: HTMLElement) => {
    const active = strip.querySelector<HTMLElement>('.dtl-tab.active');
    if (!active) return;
    const left = active.offsetLeft - strip.offsetLeft;
    const right = left + active.offsetWidth;
    if (left >= strip.scrollLeft - 1 && right <= strip.scrollLeft + strip.clientWidth + 1) return;
    const room = strip.clientWidth - active.offsetWidth;
    strip.scrollLeft = room <= 0 ? left : Math.max(0, Math.min(left, right - strip.clientWidth + Math.min(48, room)));
  };
  const syncTabOverflow = (reveal = false) => {
    host.querySelectorAll<HTMLElement>('.dtl-tabs-scroll').forEach((strip) => {
      const tabstrip = strip.parentElement;
      if (!tabstrip) return;
      let btn = tabstrip.querySelector<HTMLButtonElement>(':scope > .dtl-tab-list-btn');
      const tabs = Array.from(strip.querySelectorAll<HTMLElement>('.dtl-tab'));
      const overflowing = strip.scrollWidth > strip.clientWidth + 2;
      // A tab is shown whole or not at all: tabs only partly inside the strip are hidden (they stay in the "N more" list).
      for (const t of tabs) {
        const l = t.offsetLeft - strip.offsetLeft - strip.scrollLeft;
        const partial = overflowing && !t.classList.contains('active') && (l < -1 || l + t.offsetWidth > strip.clientWidth + 1);
        t.classList.toggle('dtl-tab-partial', partial);
      }
      strip.classList.toggle('is-overflowing', overflowing && strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 2);
      if (!overflowing) {
        btn?.remove();
        return;
      }
      if (reveal) revealActiveTab(strip);
      const hidden = tabs.filter((t) => {
        const l = t.offsetLeft - strip.offsetLeft - strip.scrollLeft;
        return l < -2 || l + t.offsetWidth > strip.clientWidth + 2;
      }).length;
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dtl-top-pill dtl-tab-list-btn';
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const entries: PopupMenuEntry[] = Array.from(strip.querySelectorAll<HTMLElement>('.dtl-tab')).map((t) => ({
            label: t.querySelector('.dtl-tab-title')?.textContent?.trim() || 'Tab',
            checked: t.classList.contains('active'),
            onClick: () => t.click(),
          }));
          openPopupBelowButton(btn!, entries);
        });
        strip.insertAdjacentElement('afterend', btn);
        // The new button narrows the strip, so the active tab may need scrolling again.
        if (reveal) revealActiveTab(strip);
      }
      btn.textContent = hidden > 0 ? `${hidden} more ▾` : 'Tabs ▾';
      btn.title = `Show all ${tabs.length} tabs in this pane`;
      btn.setAttribute('aria-label', `Show all ${tabs.length} tabs in this pane`);
    });
  };
  requestAnimationFrame(() => syncTabOverflow(true));
  host.querySelectorAll<HTMLElement>('.dtl-tabs-scroll').forEach((strip) =>
    strip.addEventListener('scroll', () => syncTabOverflow(), { passive: true })
  );
  tabOverflowObserver?.disconnect();
  if (typeof ResizeObserver !== 'undefined') {
    tabOverflowObserver = new ResizeObserver(() => syncTabOverflow(true));
    host.querySelectorAll<HTMLElement>('.dtl-tabs-scroll').forEach((strip) => tabOverflowObserver!.observe(strip));
  }
  // Keep each group's active tab visible when its strip has to scroll (narrow windows, many tabs).
  host.querySelectorAll<HTMLElement>('.dtl-tabs-scroll').forEach(revealActiveTab);

  // Wire draggable vertical & horizontal splitters
  const bindVerticalSplitter = (splitterId: string, rowId: string, key: 'topSplitRatio' | 'bottomSplitRatio') => {
    const sp = host.querySelector<HTMLElement>(splitterId);
    const row = host.querySelector<HTMLElement>(rowId);
    if (!sp || !row) return;
    sp.addEventListener('dblclick', () => {
      d[key] = 0.5;
      const groups = row.querySelectorAll<HTMLElement>(':scope > .dtl-group');
      if (groups[0] && groups[1]) {
        groups[0].style.flex = '50 1 0%';
        groups[1].style.flex = '50 1 0%';
      }
    });
    sp.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      try {
        sp.setPointerCapture(ev.pointerId);
      } catch {
        // ignore synthetic events
      }
      const onMove = (me: PointerEvent) => {
        const rect = row.getBoundingClientRect();
        const ratio = Math.min(0.82, Math.max(0.18, (me.clientX - rect.left) / Math.max(1, rect.width)));
        d[key] = ratio;
        const groups = row.querySelectorAll<HTMLElement>(':scope > .dtl-group');
        if (groups[0] && groups[1]) {
          groups[0].style.flex = `${ratio * 100} 1 0%`;
          groups[1].style.flex = `${(1 - ratio) * 100} 1 0%`;
        }
      };
      const onUp = () => {
        sp.removeEventListener('pointermove', onMove);
        sp.removeEventListener('pointerup', onUp);
        sp.removeEventListener('pointercancel', onUp);
        sp.removeEventListener('lostpointercapture', onUp);
      };
      sp.addEventListener('pointermove', onMove);
      sp.addEventListener('pointerup', onUp);
      sp.addEventListener('pointercancel', onUp);
      sp.addEventListener('lostpointercapture', onUp);
    });
  };
  bindVerticalSplitter('#dtl-split-top-v', '#dtl-row-top', 'topSplitRatio');
  bindVerticalSplitter('#dtl-split-bot-v', '#dtl-row-bottom', 'bottomSplitRatio');

  const rowSp = host.querySelector<HTMLElement>('#dtl-split-row-h');
  if (rowSp) {
    rowSp.addEventListener('dblclick', () => {
      d.rowSplitRatio = 0.5;
      const topRow = host.querySelector<HTMLElement>('#dtl-row-top');
      const botRow = host.querySelector<HTMLElement>('#dtl-row-bottom');
      if (topRow && botRow) {
        topRow.style.flex = '50 1 0%';
        botRow.style.flex = '50 1 0%';
      }
    });
    rowSp.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      try {
        rowSp.setPointerCapture(ev.pointerId);
      } catch {
        // ignore synthetic events
      }
      const onMove = (me: PointerEvent) => {
        const rect = host.getBoundingClientRect();
        const ratio = Math.min(0.8, Math.max(0.2, (me.clientY - rect.top) / Math.max(1, rect.height)));
        d.rowSplitRatio = ratio;
        const topRow = host.querySelector<HTMLElement>('#dtl-row-top');
        const botRow = host.querySelector<HTMLElement>('#dtl-row-bottom');
        if (topRow && botRow) {
          topRow.style.flex = `${ratio * 100} 1 0%`;
          botRow.style.flex = `${(1 - ratio) * 100} 1 0%`;
        }
      };
      const onUp = () => {
        rowSp.removeEventListener('pointermove', onMove);
        rowSp.removeEventListener('pointerup', onUp);
        rowSp.removeEventListener('pointercancel', onUp);
        rowSp.removeEventListener('lostpointercapture', onUp);
      };
      rowSp.addEventListener('pointermove', onMove);
      rowSp.addEventListener('pointerup', onUp);
      rowSp.addEventListener('pointercancel', onUp);
      rowSp.addEventListener('lostpointercapture', onUp);
    });
  }

  // Render each visible group's active tab content
  const locs: DockLocation[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
  for (const loc of locs) {
    const paneEl = host.querySelector<HTMLElement>(`[data-dtl-content="${loc}"]`);
    const activeId = d.activeTabByGroup[loc];
    const activeTab = d.tabs.find((t) => t.id === activeId);
    if (paneEl && activeTab) {
      const focusPane = () => {
        d.focusedGroup = loc;
        cb.onFocusTab?.(activeTab, 'interaction');
      };
      paneEl.addEventListener('pointerdown', focusPane);
      paneEl.addEventListener('focusin', focusPane);
      cb.onRenderPaneContent(paneEl, activeTab);
    }
  }
}

export interface LibrarySearchSheet {
  libraryId: string;
  query: string;
  source: 'index' | 'catalog' | 'pending';
  hits: SearchHitDto[];
  excerpts: GroundedExcerptDto[];
}

type CatalogLoad = 'loading' | 'error' | 'ready' | null;

export function renderCrossLibrarySearchView(
  container: HTMLElement,
  sheet: LibrarySearchSheet | undefined,
  docs: DocRecord[],
  load: CatalogLoad,
  onRunSearch: (q: string) => void,
  onOpenDoc: (docId: string, page?: number) => void
) {
  setHtml(container, html`
    <section class="cls-workspace" aria-label="Library search">
      <div class="cls-desktop">
        <div class="cls-sheet">
          <form class="cls-query" role="search">
            <label for="cls-input">Search this library</label>
            <input id="cls-input" type="search" value="${sheet?.query}" placeholder="Title, author or topic" />
            <button class="aug-small-btn primary" id="cls-go" type="submit">Search</button>
          </form>
          <p class="cls-status" role="status"></p>
          <div class="cls-matches"></div>
        </div>
        <aside class="cls-notepad"></aside>
      </div>
    </section>`);
  const root = container.querySelector<HTMLElement>('.cls-workspace')!;
  const input = root.querySelector<HTMLInputElement>('#cls-input')!;
  root.querySelector('form')!.addEventListener('submit', (event) => {
    event.preventDefault();
    onRunSearch(input.value.trim());
  });
  root.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-cls-open]');
    if (button?.dataset.clsOpen) onOpenDoc(button.dataset.clsOpen, Number(button.dataset.clsPage) || undefined);
  });
  refreshLibrarySearch(root, sheet, docs, load);
}

// Leave the input, selection and neighboring docked tools alone when a slow
// search finishes. The submitted query remains in the status beside its results.
export function refreshLibrarySearch(
  root: HTMLElement, sheet: LibrarySearchSheet | undefined, docs: DocRecord[], load: CatalogLoad,
) {
  const query = sheet?.query ?? '';
  const pending = sheet?.source === 'pending';
  const catalog = sheet?.source === 'catalog';
  const byId = new Map((query && !pending ? docs : []).map((doc) => [doc.id, doc]));
  const papers = new Map<string, SearchHitDto>();
  for (const hit of sheet?.hits ?? []) {
    if (byId.has(hit.doc_id) && !papers.has(hit.doc_id)) papers.set(hit.doc_id, hit);
  }
  const passages = sheet?.excerpts.filter((ex) => byId.has(ex.doc_id)) ?? [];
  const source = catalog ? 'Titles, abstracts, authors and tags' : 'Library index';
  const verifying = !!query && !pending && (load === 'loading' || load === 'error');
  const hint = !verifying ? '' : load === 'error'
    ? ' Some records could not be checked. Reopen this library and search again.'
    : ' Checking the rest of the library…';
  const status = !query ? 'Enter a title, author or topic.' : pending ? 'Searching…'
    : `${papers.size} ${papers.size === 1 ? 'paper' : 'papers'} for “${query}” · ${source}`;
  const page = (location: string) => /^page:([1-9]\d*)$/.exec(location)?.[1];
  const label = (location: string) => page(location) ? `Page ${page(location)}` : location;
  const open = (id: string, location: string) =>
    html`data-cls-open="${id}" data-cls-page="${page(location)}"`;
  root.querySelector<HTMLElement>('.cls-status')!.textContent = status + hint;
  const matches = root.querySelector<HTMLElement>('.cls-matches')!;
  matches.setAttribute('aria-busy', String(pending || (verifying && load === 'loading')));
  setHtml(matches, html`
    ${!pending && !verifying && query && !papers.size && html`<p>No papers found. Try a shorter phrase or a different spelling.</p>`}
    ${[...papers.values()].map((h, i) => {
      const d = byId.get(h.doc_id);
      const where = catalog ? '' : h.location === 'semantic' ? 'Related paper' : label(h.location);
      const detail = [d?.authors_display, d?.year, d?.venue, where].filter(Boolean).join(' · ');
      const text = catalog || h.location === 'semantic' ? h.snippet_html : snippetText(snippetParts(h.snippet_html));
      return html`<button type="button" class="cls-paper" ${open(h.doc_id, h.location)}>
        <span class="cls-rank">${i + 1}</span>
        <span><strong>${d?.title || h.title}</strong>
          ${detail && html`<span class="cls-byline">${detail}</span>`}
          ${text && html`<span>${text}</span>`}
        </span>
      </button>`;
    })}`);
  setHtml(root.querySelector('.cls-notepad')!, html`
    <h2>${catalog ? 'Abstracts' : 'Passages'}</h2>
    ${passages.length ? passages.map((ex) => html`
      <button type="button" class="cls-passage" ${open(ex.doc_id, ex.location)}>
        <span>${ex.sentence}</span>
        <strong>${byId.get(ex.doc_id)?.title || ex.title || ex.location}</strong>
        ${!catalog && ex.location && html`<span>${label(ex.location)}</span>`}
      </button>`) : html`<p>${!query || pending || verifying ? 'Excerpts from your papers will appear here.'
        : catalog ? 'No abstracts to display.' : 'No matching passages.'}</p>`}`);
}

