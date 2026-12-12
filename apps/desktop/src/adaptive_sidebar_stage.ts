// Adaptive sidebar stage: mounts a view centre with reshapable, movable and reorderable sidebars.

import { escapeHtml } from './html_util';
import {
  getSidebarLayouts,
  openSidebarSectionsModal,
  renderSidebarHeaderBarHtml,
  saveSidebarLayouts,
  type SidebarId,
  type SidebarPanelConfig,
  type SidebarSectionMeta,
  swapViewSidebars,
} from './sidebar_layouts';

export interface AdaptiveSidebarSlotSpec {
  id: SidebarId;
  toggleBtnId?: string;
  availableSections: SidebarSectionMeta[];
  mountContent: (bodyHost: HTMLElement, cfg: SidebarPanelConfig) => void;
  forceHidden?: boolean;
  autoCollapsedOverride?: boolean;
  onClearAutoCollapse?: () => void;
}

const splitExpandedOverrides = new Set<SidebarId>();
const activeStageObservers = new Map<HTMLElement, ResizeObserver>();

/**
 * Mounts a responsive, reshapable, movable multi-sidebar stage around `mountCenter`.
 * Supports Left, Right, Bottom, and Draggable Floating sidebars with 60fps pointer-capture splitters!
 */
export function mountAdaptiveSidebarStage(
  stageRoot: HTMLElement,
  opts: {
    viewKind: 'start' | 'library' | 'reader';
    mountCenter: (centerHost: HTMLElement) => void;
    sidebars: AdaptiveSidebarSlotSpec[];
    onLayoutMutated: () => void;
  }
) {
  for (const [el, obs] of Array.from(activeStageObservers.entries())) {
    if (el === stageRoot || !el.isConnected) {
      obs.disconnect();
      activeStageObservers.delete(el);
    }
  }

  const layouts = getSidebarLayouts();
  stageRoot.replaceChildren();
  stageRoot.className = 'q-adaptive-stage-root';

  const activeDockGroups = document.querySelectorAll('.dtl-group').length;
  const measuredW = stageRoot.getBoundingClientRect().width;
  const resizeHome: Array<() => void> = [];
  let isNarrowOrSplitPane = activeDockGroups > 1 || (measuredW > 0 && measuredW < 880);
  if (!isNarrowOrSplitPane && !opts.sidebars.some((s) => s.autoCollapsedOverride)) {
    splitExpandedOverrides.clear();
  }
  if (isNarrowOrSplitPane) {
    stageRoot.classList.add('q-compact-pane');
  }

  const isEffectivelyCollapsed = (spec: AdaptiveSidebarSlotSpec, cfg: SidebarPanelConfig): boolean => {
    if (cfg.collapsed) return true;
    if (spec.autoCollapsedOverride && !splitExpandedOverrides.has(spec.id)) return true;
    if (isNarrowOrSplitPane && cfg.dock !== 'float' && !splitExpandedOverrides.has(spec.id)) {
      return true;
    }
    return false;
  };

  const toggleCollapsedState = (spec: AdaptiveSidebarSlotSpec, cfg: SidebarPanelConfig, expand: boolean) => {
    if (isNarrowOrSplitPane) {
      if (expand) {
        splitExpandedOverrides.add(spec.id);
        cfg.collapsed = false;
      } else {
        splitExpandedOverrides.delete(spec.id);
      }
    } else if (spec.autoCollapsedOverride) {
      if (expand) {
        spec.onClearAutoCollapse?.();
        splitExpandedOverrides.add(spec.id);
        cfg.collapsed = false;
      } else {
        splitExpandedOverrides.delete(spec.id);
        cfg.collapsed = true;
      }
    } else {
      cfg.collapsed = !expand;
    }
    saveSidebarLayouts();
    opts.onLayoutMutated();
  };

  const topRow = document.createElement('div');
  topRow.className = 'q-adaptive-top-row';
  stageRoot.appendChild(topRow);

  const visibleSpecs = opts.sidebars.filter((s) => !s.forceHidden);
  const leftSpecs = visibleSpecs.filter((s) => layouts[s.id].dock === 'left');
  const rightSpecs = visibleSpecs.filter((s) => layouts[s.id].dock === 'right');
  const bottomSpecs = visibleSpecs.filter((s) => layouts[s.id].dock === 'bottom');
  const floatSpecs = visibleSpecs.filter((s) => layouts[s.id].dock === 'float');

  const wireHeaderButtons = (hostEl: HTMLElement, spec: AdaptiveSidebarSlotSpec) => {
    const cfg = layouts[spec.id];
    hostEl.querySelector(`[data-sb-swap="${spec.id}"]`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (cfg.dock === 'bottom' || cfg.dock === 'float') {
        cfg.dock = spec.id.endsWith('_left') ? 'right' : 'left';
        saveSidebarLayouts();
      } else {
        swapViewSidebars(opts.viewKind);
      }
      splitExpandedOverrides.add(spec.id);
      opts.onLayoutMutated();
    });
    hostEl.querySelector(`[data-sb-bottom="${spec.id}"]`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      cfg.dock = cfg.dock === 'bottom' ? (spec.id.endsWith('_left') ? 'left' : 'right') : 'bottom';
      cfg.collapsed = false;
      splitExpandedOverrides.add(spec.id);
      saveSidebarLayouts();
      opts.onLayoutMutated();
    });
    hostEl.querySelector(`[data-sb-float="${spec.id}"]`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      cfg.dock = cfg.dock === 'float' ? (spec.id.endsWith('_left') ? 'left' : 'right') : 'float';
      cfg.collapsed = false;
      splitExpandedOverrides.add(spec.id);
      saveSidebarLayouts();
      opts.onLayoutMutated();
    });
    hostEl.querySelector(`[data-sb-gear="${spec.id}"]`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      openSidebarSectionsModal(spec.id, spec.availableSections, opts.onLayoutMutated);
    });
    hostEl.querySelector(`[data-sb-collapse="${spec.id}"]`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (cfg.dock === 'float') {
        cfg.dock = spec.id.endsWith('_left') ? 'left' : 'right';
      }
      toggleCollapsedState(spec, cfg, false);
    });
  };

  const buildSidePanel = (spec: AdaptiveSidebarSlotSpec, side: 'left' | 'right') => {
    const cfg = layouts[spec.id];
    let collapsedNow = isEffectivelyCollapsed(spec, cfg);
    const region = document.createElement('div');
    region.className = `collapsible-region q-sidebar-dock-${side}`;
    region.dataset.sidebarId = spec.id;

    const edgeStrip = document.createElement('div');
    edgeStrip.className = 'collapsible-edge';
    if (spec.toggleBtnId) edgeStrip.id = spec.toggleBtnId;
    const paintEdge = () => {
      edgeStrip.title = `${collapsedNow ? 'Expand' : 'Collapse'} ${cfg.title} (Right-click for Sidebar Move/Dock options)`;
      edgeStrip.textContent = side === 'left' ? (collapsedNow ? '›' : '‹') : collapsedNow ? '‹' : '›';
    };
    paintEdge();
    edgeStrip.addEventListener('click', () => {
      toggleCollapsedState(spec, cfg, collapsedNow);
    });
    edgeStrip.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      openSidebarSectionsModal(spec.id, spec.availableSections, opts.onLayoutMutated);
    });

    const rail = () => {
      const collapsedRail = document.createElement('button');
      collapsedRail.className = 'q-collapsed-sidebar-rail';
      collapsedRail.title = `Click to expand ${cfg.title}`;
      collapsedRail.innerHTML = `<span>${escapeHtml(cfg.title)}</span>`;
      collapsedRail.addEventListener('click', () => {
        toggleCollapsedState(spec, cfg, true);
      });
      return collapsedRail;
    };
    const autoHome = opts.viewKind === 'start' && !cfg.collapsed && !spec.autoCollapsedOverride;
    if (collapsedNow && !autoHome) {
      const collapsedRail = rail();
      if (side === 'left') {
        region.appendChild(collapsedRail);
        region.appendChild(edgeStrip);
      } else {
        region.appendChild(edgeStrip);
        region.appendChild(collapsedRail);
      }
      topRow.appendChild(region);
      return;
    }

    const panelBox = document.createElement('div');
    panelBox.className = 'q-resizable-sidebar-box';
    const maxStageSideW =
      measuredW > 320 ? Math.max(180, Math.floor(measuredW * 0.44)) : cfg.maxWidthPx;
    // A sidebar left at its default width grows with the wide-screen text factor, so its larger text still fits.
    const wideFactor = typeof window === 'undefined' ? 1 : Math.max(1, Math.min(1.4, window.innerWidth / 1600));
    const effectiveW =
      cfg.widthPx === cfg.defaultWidthPx ? Math.min(cfg.maxWidthPx, Math.round(cfg.defaultWidthPx * wideFactor)) : cfg.widthPx;
    panelBox.style.width = `${Math.min(effectiveW, maxStageSideW)}px`;
    panelBox.innerHTML = renderSidebarHeaderBarHtml(spec.id);
    const bodyHost = document.createElement('div');
    bodyHost.className = 'q-resizable-sidebar-body';
    panelBox.appendChild(bodyHost);

    const splitter = document.createElement('div');
    splitter.className = 'q-sidebar-splitter-v';
    splitter.dataset.sidebarSplitter = spec.id;
    splitter.title = `Drag to resize ${cfg.title} (${cfg.widthPx}px) · Double-click to reset`;

    splitter.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      splitter.setPointerCapture(ev.pointerId);
      const startX = ev.clientX;
      const startW = panelBox.getBoundingClientRect().width || cfg.widthPx;
      const maxAllowed = Math.min(
        cfg.maxWidthPx,
        Math.max(cfg.minWidthPx + 30, Math.floor(stageRoot.getBoundingClientRect().width * 0.5))
      );
      const onMove = (me: PointerEvent) => {
        const dx = side === 'left' ? me.clientX - startX : startX - me.clientX;
        const nextW = Math.round(Math.max(cfg.minWidthPx, Math.min(maxAllowed, startW + dx)));
        cfg.widthPx = nextW;
        panelBox.style.width = `${nextW}px`;
      };
      const onDone = () => {
        splitter.removeEventListener('pointermove', onMove);
        splitter.removeEventListener('pointerup', onDone);
        splitter.removeEventListener('pointercancel', onDone);
        splitter.removeEventListener('lostpointercapture', onDone);
        saveSidebarLayouts();
      };
      splitter.addEventListener('pointermove', onMove);
      splitter.addEventListener('pointerup', onDone);
      splitter.addEventListener('pointercancel', onDone);
      splitter.addEventListener('lostpointercapture', onDone);
    });
    splitter.addEventListener('dblclick', () => {
      cfg.widthPx = cfg.defaultWidthPx;
      panelBox.style.width = `${cfg.widthPx}px`;
      saveSidebarLayouts();
    });

    if (side === 'left') {
      region.appendChild(panelBox);
      region.appendChild(edgeStrip);
      topRow.appendChild(region);
      topRow.appendChild(splitter);
    } else {
      topRow.appendChild(splitter);
      region.appendChild(edgeStrip);
      region.appendChild(panelBox);
      topRow.appendChild(region);
    }

    // A large Quick Start panel can consume the whole Home view after
    // resizing. Keep both panes mounted so text, selection and scroll survive.
    if (autoHome) {
      const button = rail();
      if (side === 'left') region.prepend(button);
      else region.append(button);
      const fold = () => {
        collapsedNow = isEffectivelyCollapsed(spec, cfg);
        const focusInPanel = panelBox.contains(document.activeElement);
        const focusOnRail = button === document.activeElement;
        panelBox.hidden = splitter.hidden = collapsedNow;
        button.hidden = !collapsedNow;
        paintEdge();
        if (collapsedNow && focusInPanel) button.focus({ preventScroll: true });
        if (!collapsedNow && focusOnRail) panelBox.querySelector<HTMLElement>('[data-sb-collapse]')?.focus({ preventScroll: true });
      };
      resizeHome.push(fold);
      fold();
    }
    spec.mountContent(bodyHost, cfg);
    wireHeaderButtons(panelBox, spec);
  };

  // 1. Left Docked Sidebars
  for (const s of leftSpecs) buildSidePanel(s, 'left');

  // 2. Center Main Viewport
  const centerHost = document.createElement('div');
  centerHost.className = 'q-adaptive-center-host';
  topRow.appendChild(centerHost);
  opts.mountCenter(centerHost);

  // 3. Right Docked Sidebars
  for (const s of rightSpecs) buildSidePanel(s, 'right');

  // 4. Bottom Docked Sidebars
  const activeBottomCount = Math.max(1, bottomSpecs.length);
  for (const spec of bottomSpecs) {
    const cfg = layouts[spec.id];
    const collapsedNow = isEffectivelyCollapsed(spec, cfg);
    if (collapsedNow) {
      const botBar = document.createElement('button');
      botBar.className = 'q-collapsed-bottom-bar';
      botBar.textContent = `▲ Expand ${cfg.title}`;
      botBar.addEventListener('click', () => {
        toggleCollapsedState(spec, cfg, true);
      });
      stageRoot.appendChild(botBar);
      continue;
    }

    const hSplitter = document.createElement('div');
    hSplitter.className = 'q-sidebar-splitter-h';
    hSplitter.title = `Drag vertically to resize ${cfg.title} · Double-click to reset`;
    const botPane = document.createElement('div');
    botPane.className = 'q-bottom-sidebar-pane q-sidebar-dock-bottom';
    const stageH = stageRoot.getBoundingClientRect().height || window.innerHeight;
    const maxEachH = Math.max(130, Math.floor((stageH * 0.44) / activeBottomCount));
    botPane.style.height = `${Math.min(cfg.bottomHeightPx, maxEachH)}px`;
    botPane.innerHTML = renderSidebarHeaderBarHtml(spec.id, `${cfg.title} (Bottom Dock)`);
    const bodyHost = document.createElement('div');
    bodyHost.className = 'q-bottom-sidebar-body';
    botPane.appendChild(bodyHost);

    hSplitter.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      hSplitter.setPointerCapture(ev.pointerId);
      const startY = ev.clientY;
      const startH = botPane.getBoundingClientRect().height || cfg.bottomHeightPx;
      const onMove = (me: PointerEvent) => {
        const dy = startY - me.clientY;
        const curStageH = stageRoot.getBoundingClientRect().height || window.innerHeight;
        const capH = Math.max(130, Math.floor((curStageH * 0.48) / activeBottomCount));
        const nextH = Math.round(Math.max(120, Math.min(capH, startH + dy)));
        cfg.bottomHeightPx = nextH;
        botPane.style.height = `${nextH}px`;
      };
      const onDone = () => {
        hSplitter.removeEventListener('pointermove', onMove);
        hSplitter.removeEventListener('pointerup', onDone);
        hSplitter.removeEventListener('pointercancel', onDone);
        hSplitter.removeEventListener('lostpointercapture', onDone);
        saveSidebarLayouts();
      };
      hSplitter.addEventListener('pointermove', onMove);
      hSplitter.addEventListener('pointerup', onDone);
      hSplitter.addEventListener('pointercancel', onDone);
      hSplitter.addEventListener('lostpointercapture', onDone);
    });
    hSplitter.addEventListener('dblclick', () => {
      cfg.bottomHeightPx = 215;
      botPane.style.height = '215px';
      saveSidebarLayouts();
    });

    stageRoot.appendChild(hSplitter);
    stageRoot.appendChild(botPane);
    spec.mountContent(bodyHost, cfg);
    wireHeaderButtons(botPane, spec);
  }

  // 5. Floating Overlay Sidebars (clamped to stageRoot bounds & kept visible on window resize!)
  const floatingEls: { el: HTMLElement; cfg: SidebarPanelConfig }[] = [];
  const clampFloatToStage = (el: HTMLElement, cfg: SidebarPanelConfig) => {
    const sr = stageRoot.getBoundingClientRect();
    const sW = sr.width > 120 ? sr.width : window.innerWidth;
    const sH = sr.height > 120 ? sr.height : window.innerHeight - 60;
    const w = Math.max(210, Math.min(cfg.floatRect.w, sW - 20));
    const h = Math.max(180, Math.min(cfg.floatRect.h, sH - 20));
    const x = Math.max(8, Math.min(cfg.floatRect.x, Math.max(8, sW - w - 8)));
    const y = Math.max(8, Math.min(cfg.floatRect.y, Math.max(8, sH - Math.min(h, 96))));
    el.style.width = `${Math.round(w)}px`;
    el.style.height = `${Math.round(h)}px`;
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
  };

  for (const spec of floatSpecs) {
    const cfg = layouts[spec.id];
    if (cfg.collapsed) {
      cfg.dock = spec.id.endsWith('_left') ? 'left' : 'right';
      saveSidebarLayouts();
      buildSidePanel(spec, cfg.dock);
      continue;
    }
    const fl = document.createElement('div');
    fl.className = 'q-floating-sidebar-win';
    fl.dataset.sidebarId = spec.id;
    fl.innerHTML = renderSidebarHeaderBarHtml(spec.id, `❐ ${cfg.title}`);
    const bodyHost = document.createElement('div');
    bodyHost.className = 'q-resizable-sidebar-body';
    fl.appendChild(bodyHost);

    const resizeGrip = document.createElement('div');
    resizeGrip.className = 'q-float-resize-grip';
    resizeGrip.title = 'Drag corner to resize floating sidebar';
    fl.appendChild(resizeGrip);

    stageRoot.appendChild(fl);
    clampFloatToStage(fl, cfg);
    floatingEls.push({ el: fl, cfg });

    const headerEl = fl.querySelector<HTMLElement>(`[data-sb-header="${spec.id}"]`);
    headerEl?.addEventListener('pointerdown', (ev) => {
      if ((ev.target as HTMLElement).closest('button')) return;
      ev.preventDefault();
      headerEl.setPointerCapture(ev.pointerId);
      const sx = ev.clientX;
      const sy = ev.clientY;
      const origX = fl.offsetLeft;
      const origY = fl.offsetTop;
      const onMove = (me: PointerEvent) => {
        const sr = stageRoot.getBoundingClientRect();
        const sW = sr.width > 120 ? sr.width : window.innerWidth;
        const sH = sr.height > 120 ? sr.height : window.innerHeight - 60;
        const curW = fl.offsetWidth || cfg.floatRect.w;
        cfg.floatRect.x = Math.round(Math.max(6, Math.min(Math.max(6, sW - curW - 6), origX + (me.clientX - sx))));
        cfg.floatRect.y = Math.round(Math.max(6, Math.min(Math.max(6, sH - 56), origY + (me.clientY - sy))));
        fl.style.left = `${cfg.floatRect.x}px`;
        fl.style.top = `${cfg.floatRect.y}px`;
      };
      const onDone = () => {
        headerEl.removeEventListener('pointermove', onMove);
        headerEl.removeEventListener('pointerup', onDone);
        headerEl.removeEventListener('pointercancel', onDone);
        headerEl.removeEventListener('lostpointercapture', onDone);
        saveSidebarLayouts();
      };
      headerEl.addEventListener('pointermove', onMove);
      headerEl.addEventListener('pointerup', onDone);
      headerEl.addEventListener('pointercancel', onDone);
      headerEl.addEventListener('lostpointercapture', onDone);
    });

    resizeGrip.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      resizeGrip.setPointerCapture(ev.pointerId);
      const sx = ev.clientX;
      const sy = ev.clientY;
      const origW = fl.offsetWidth || cfg.floatRect.w;
      const origH = fl.offsetHeight || cfg.floatRect.h;
      const onMove = (me: PointerEvent) => {
        const sr = stageRoot.getBoundingClientRect();
        const maxW = Math.max(220, (sr.width || window.innerWidth) - fl.offsetLeft - 8);
        const maxH = Math.max(200, (sr.height || window.innerHeight) - fl.offsetTop - 8);
        cfg.floatRect.w = Math.round(Math.max(210, Math.min(maxW, origW + (me.clientX - sx))));
        cfg.floatRect.h = Math.round(Math.max(180, Math.min(maxH, origH + (me.clientY - sy))));
        fl.style.width = `${cfg.floatRect.w}px`;
        fl.style.height = `${cfg.floatRect.h}px`;
      };
      const onDone = () => {
        resizeGrip.removeEventListener('pointermove', onMove);
        resizeGrip.removeEventListener('pointerup', onDone);
        resizeGrip.removeEventListener('pointercancel', onDone);
        resizeGrip.removeEventListener('lostpointercapture', onDone);
        saveSidebarLayouts();
      };
      resizeGrip.addEventListener('pointermove', onMove);
      resizeGrip.addEventListener('pointerup', onDone);
      resizeGrip.addEventListener('pointercancel', onDone);
      resizeGrip.addEventListener('lostpointercapture', onDone);
    });

    spec.mountContent(bodyHost, cfg);
    wireHeaderButtons(fl, spec);
  }

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver((entries) => {
      if (!stageRoot.isConnected) {
        ro.disconnect();
        activeStageObservers.delete(stageRoot);
        return;
      }
      const w = entries[0]?.contentRect.width ?? stageRoot.clientWidth;
      if (opts.viewKind === 'start' && w > 0) {
        const compact = activeDockGroups > 1 || w < 880;
        if (isNarrowOrSplitPane !== compact) {
          isNarrowOrSplitPane = compact;
          if (!compact) for (const spec of visibleSpecs) splitExpandedOverrides.delete(spec.id);
          for (const fold of resizeHome) fold();
        }
      }
      stageRoot.classList.toggle('q-compact-pane', opts.viewKind === 'start' ? isNarrowOrSplitPane : w > 0 && w < 880);
      for (const item of floatingEls) {
        clampFloatToStage(item.el, item.cfg);
      }
    });
    ro.observe(stageRoot);
    activeStageObservers.set(stageRoot, ro);
  }
}
