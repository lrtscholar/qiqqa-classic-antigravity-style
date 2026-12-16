// Reader page navigation: visited-page history, scroll-to-page, minimap and right metadata refresh,
// reading ruler, bookmarks and the prev/next/page-number controls.
import { ensureDocExtraNormalized, escapeHtml, openPopupBelowButton, renderDocumentMetadataControlsPanel } from './qiqqa_widgets';
import { loadAppearanceSettings, onAppearanceChange } from './theme_and_layout';
import type { ReaderSession } from './qiqqa_reader_types';

export function refreshAnnotationMinimapInPlace(rv: ReaderSession) {
  const { container, ctx, doc, rs, isEpub, hasPdfPayload } = rv;
  const gutter = container.querySelector<HTMLElement>('#pr-minimap-gutter');
  if (!gutter) return;
  const curApp = loadAppearanceSettings();
  if (!curApp.minimapEnabled || isEpub || !hasPdfPayload) {
    gutter.style.display = 'none';
    return;
  }
  gutter.style.display = 'block';
  const exNow = ensureDocExtraNormalized(ctx.getExtra(doc));
  const ticks: string[] = [];
  for (const hl of exNow.highlights ?? []) {
    const yMid = hl.rects[0] ? hl.rects[0].top + hl.rects[0].height * 0.5 : 0.4;
    const pct = Math.min(98, Math.max(1.5, ((hl.page - 1 + yMid) / Math.max(1, rv.totalPages)) * 100));
    ticks.push(
      `<button class="q-minimap-tick" data-mm-page="${hl.page}" style="top:${pct.toFixed(2)}%;background:${escapeHtml(hl.color)};" title="p.${hl.page} Highlight (${escapeHtml(hl.semanticLabel || 'Highlight')}): ${escapeHtml(hl.text.slice(0, 64))}"></button>`
    );
  }
  for (const bx of exNow.boxAnnotations ?? []) {
    const yMid = bx.top + bx.height * 0.5;
    const pct = Math.min(98, Math.max(1.5, ((bx.page - 1 + yMid) / Math.max(1, rv.totalPages)) * 100));
    ticks.push(
      `<button class="q-minimap-tick box-tick" data-mm-page="${bx.page}" style="top:${pct.toFixed(2)}%;background:${escapeHtml(bx.color)};" title="p.${bx.page} Box Note: ${escapeHtml((bx.text || bx.extractedText || 'Snapshot').slice(0, 64))}"></button>`
    );
  }
  const curPct = Math.min(96, Math.max(1, ((rs.page - 0.5) / Math.max(1, rv.totalPages)) * 100));
  gutter.innerHTML = `
    <div class="q-minimap-cur-indicator" style="top:${curPct.toFixed(2)}%;" title="Current Page ${rs.page} / ${rv.totalPages}"></div>
    ${ticks.join('')}
  `;
  gutter.querySelectorAll<HTMLButtonElement>('[data-mm-page]').forEach((btn) =>
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      scrollReaderToPage(rv, Number(btn.dataset.mmPage) || 1, 'primary');
    })
  );
}

export function refreshRightMetadataInPlace(rv: ReaderSession) {
  const { container, ctx, doc, rs } = rv;
  refreshAnnotationMinimapInPlace(rv);
  rv.onAnnotationsChanged?.();
  const rightMeta = container.querySelector<HTMLElement>('#pr-right-meta');
  if (!rightMeta) return;
  renderDocumentMetadataControlsPanel(rightMeta, doc, rs.metaPanel, {
    getExtra: ctx.getExtra,
    marginNotes: ctx.marginNotes,
    visibleTabs: rv.readerRightVisibleTabs,
    onMutateDoc: (d, tags) => {
      ctx.onMutateDoc(d, tags);
      refreshAnnotationMinimapInPlace(rv);
    },
    onAttachFileToVanilla: ctx.onAttachFileToVanilla,
    onOpenSniffer: (d) => ctx.onOpenSniffer(d),
    onAutoFindBibtex: ctx.onAutoFindBibtex,
    onOpenAnnotationReport: ctx.onOpenAnnotationReport,
    onOpenDocAtPage: (_id, p) => scrollReaderToPage(rv, p, 'primary'),
    onSelectPreviewPage: (p) => scrollReaderToPage(rv, p, 'primary'),
    onToast: ctx.onToast,
  });
}

export function pushVisitedPage(rv: ReaderSession, p: number) {
  const { container, rs } = rv;
  if (rs.visitedHistory[rs.visitedCursor] === p) return;
  rs.visitedHistory = rs.visitedHistory.slice(0, rs.visitedCursor + 1);
  rs.visitedHistory.push(p);
  if (rs.visitedHistory.length > 50) rs.visitedHistory.shift();
  rs.visitedCursor = rs.visitedHistory.length - 1;
  const backBtn = container.querySelector<HTMLButtonElement>('#pr-btn-hist-back');
  if (backBtn) backBtn.disabled = rs.visitedCursor <= 0;
}

export function scrollReaderToPage(
  rv: ReaderSession,
  targetPage: number,
  pane: 'primary' | 'secondary' = 'primary',
  recordHistory = true
) {
  const { container, ctx, rs } = rv;
  const clamped = Math.max(1, Math.min(rv.totalPages, targetPage));
  if (pane === 'secondary') {
    rs.secondaryPage = clamped;
    const secStage = container.querySelector<HTMLElement>('#pr-stage-secondary');
    const secSheet = secStage?.querySelector<HTMLElement>(`[data-page-sheet="${clamped}"]`);
    if (secSheet && secStage) {
      secStage.scrollTo({ top: Math.max(0, secSheet.offsetTop - 8), behavior: 'smooth' });
    }
    const secIn = container.querySelector<HTMLInputElement>('#pr-sec-page-in');
    if (secIn) secIn.value = String(clamped);
    return;
  }

  if (recordHistory && clamped !== rs.page) pushVisitedPage(rv, clamped);
  rs.page = clamped;
  if (!rs.continuousScroll && rs.zoomLayout !== 'nup') {
    ctx.onRerender();
    return;
  }
  const stageEl = container.querySelector<HTMLElement>('#pr-stage');
  const sheetEl = stageEl?.querySelector<HTMLElement>(`[data-page-sheet="${clamped}"]`);
  if (sheetEl && stageEl) {
    stageEl.scrollTo({ top: Math.max(0, sheetEl.offsetTop - 8), behavior: 'smooth' });
    const pageInEl = container.querySelector<HTMLInputElement>('#pr-page-input');
    if (pageInEl) pageInEl.value = String(clamped);
    refreshAnnotationMinimapInPlace(rv);
  }
}

export function wireRulerAndMinimap(rv: ReaderSession) {
  const { container } = rv;
  // Wire Sioyek Focus Reading Ruler pointer tracking & Chartero Minimap click-to-jump
  const rulerStageWrap = container.querySelector<HTMLElement>('#pr-dual-split-wrap');
  const rulerEl = container.querySelector<HTMLElement>('#pr-reading-ruler');
  onAppearanceChange(container, (appearance) => {
    const previous = rv.appAppearance;
    rv.appAppearance = appearance;
    if (rulerEl) rulerEl.style.display = appearance.readingRulerEnabled ? 'block' : 'none';
    const toggle = container.querySelector('#pr-btn-ruler');
    toggle?.classList.toggle('checked', appearance.readingRulerEnabled);
    toggle?.setAttribute('aria-pressed', String(appearance.readingRulerEnabled));
    if (previous.minimapEnabled !== appearance.minimapEnabled) refreshAnnotationMinimapInPlace(rv);
  });
  rulerStageWrap?.addEventListener('pointermove', (ev) => {
    if (!rulerEl || rulerEl.style.display === 'none') return;
    const rect = rulerStageWrap.getBoundingClientRect();
    const y = Math.max(0, Math.min(rect.height - 28, ev.clientY - rect.top - 14));
    rulerEl.style.top = `${y}px`;
  });
  const minimapEl = container.querySelector<HTMLElement>('#pr-minimap-gutter');
  minimapEl?.addEventListener('click', (ev) => {
    if ((ev.target as HTMLElement).closest('[data-mm-page]')) return;
    const rect = minimapEl.getBoundingClientRect();
    const frac = Math.max(0, Math.min(0.999, (ev.clientY - rect.top) / Math.max(1, rect.height)));
    const targetP = Math.max(1, Math.min(rv.totalPages, Math.floor(frac * rv.totalPages) + 1));
    scrollReaderToPage(rv, targetP, 'primary');
  });
}

export function wirePageNavigation(rv: ReaderSession) {
  const { container, ctx, rs, isEpub, epubChapters } = rv;
  const btnBm = container.querySelector<HTMLElement>('#pr-btn-bookmarks');
  btnBm?.addEventListener('click', () => {
    openPopupBelowButton(btnBm, [
      { kind: 'header', label: 'Bookmarks (Set & Smooth Jump)' },
      ...[1, 2, 3, 4, 5].map((slot) => ({
        label: rs.bookmarks[slot]
          ? `Bookmark ${slot} → Jump to Page ${rs.bookmarks[slot]}`
          : `Set Bookmark ${slot} at Page ${rs.page}`,
        iconName: 'bookmark' as const,
        onClick: () => {
          if (rs.bookmarks[slot] && rs.bookmarks[slot] !== rs.page) {
            scrollReaderToPage(rv, rs.bookmarks[slot], 'primary');
          } else {
            rs.bookmarks[slot] = rs.page;
            ctx.onToast(`Bookmark ${slot} set to Page ${rs.page}`);
          }
        },
      })),
      { kind: 'separator' },
      { kind: 'header', label: 'Document Sections:' },
      { label: '1. Title & Abstract (p.1)', onClick: () => scrollReaderToPage(rv, 1, 'primary') },
      {
        label: `2. Methods & Architecture (p.${Math.min(rv.totalPages, 2)})`,
        onClick: () => scrollReaderToPage(rv, Math.min(rv.totalPages, 2), 'primary'),
      },
      {
        label: `3. Results & Tables (p.${Math.max(1, Math.floor(rv.totalPages * 0.6))})`,
        onClick: () => scrollReaderToPage(rv, Math.max(1, Math.floor(rv.totalPages * 0.6)), 'primary'),
      },
      {
        label: `4. References & Cited Literature (p.${rv.totalPages})`,
        onClick: () => scrollReaderToPage(rv, rv.totalPages, 'primary'),
      },
    ]);
  });

  container.querySelector('#pr-btn-hist-back')?.addEventListener('click', () => {
    if (rs.visitedCursor > 0) {
      rs.visitedCursor -= 1;
      scrollReaderToPage(rv, rs.visitedHistory[rs.visitedCursor] ?? 1, 'primary', false);
      const backBtn = container.querySelector<HTMLButtonElement>('#pr-btn-hist-back');
      if (backBtn) backBtn.disabled = rs.visitedCursor <= 0;
    }
  });

  container.querySelector('#pr-btn-prev')?.addEventListener('click', () => {
    if (isEpub) {
      rs.epubChapterIdx = Math.max(0, rs.epubChapterIdx - 1);
      ctx.onRerender();
    } else {
      scrollReaderToPage(rv, Math.max(1, rs.page - 1), 'primary');
    }
  });
  container.querySelector('#pr-btn-next')?.addEventListener('click', () => {
    if (isEpub) {
      rs.epubChapterIdx = Math.min(epubChapters.length - 1, rs.epubChapterIdx + 1);
      ctx.onRerender();
    } else {
      scrollReaderToPage(rv, Math.min(rv.totalPages, rs.page + 1), 'primary');
    }
  });
  const pageIn = container.querySelector<HTMLInputElement>('#pr-page-input');
  pageIn?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const target = Number(pageIn.value) || 1;
      if (isEpub) {
        if (!Number.isSafeInteger(Number(pageIn.value)) || Number(pageIn.value) < 1) {
          pageIn.value = String(rs.epubChapterIdx + 1);
          return ctx.onToast('Enter a whole chapter number starting at 1.');
        }
        rs.epubChapterIdx = target - 1;
        ctx.onRerender();
      } else {
        scrollReaderToPage(rv, target, 'primary');
      }
    }
  });
}
