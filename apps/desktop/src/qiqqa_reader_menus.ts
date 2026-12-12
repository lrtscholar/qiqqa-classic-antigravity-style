// Reader toolbar menus: split controls, Cite, Explore, Zoom, full screen, ruler, Companion Lab and PDF Tools.
import { openReaderProInspectorModal } from './home_library_reader_pro';
import { openPopupBelowButton } from './qiqqa_widgets';
import { loadAppearanceSettings, saveAppearanceSettings } from './theme_and_layout';
import { scrollReaderToPage } from './qiqqa_reader_nav';
import { deepOcrMenuItems, triggerLocalOcr } from './qiqqa_reader_ocr';
import type { ReaderSession } from './qiqqa_reader_types';
import { copyTextReporting } from './copy_text';
import { isTauriRuntime } from './bridge';
import { exportAnnotatedPdf, importAnnotationsFromPdf, printWithAnnotations } from './reader_annot_io';
import { isReadAloudActive, startReadAloud, stopReadAloud } from './reader_tts';

export function wireSplitControls(rv: ReaderSession) {
  const { container, ctx, doc, rs } = rv;
  // In-Reader Split Menu + Inline Splitter + Secondary Controls
  const btnSplit = container.querySelector<HTMLElement>('#pr-btn-split');
  btnSplit?.addEventListener('click', () => {
    openPopupBelowButton(btnSplit, [
      { kind: 'header', label: 'Split Current Paper (Dual Independent Scroll)' },
      {
        label: 'Split Same PDF: Left | Right (Read + References)',
        iconName: 'dock_right',
        checked: rs.inlineSplitMode === 'vertical',
        onClick: () => {
          const turningOn = rs.inlineSplitMode !== 'vertical';
          rs.inlineSplitMode = turningOn ? 'vertical' : 'none';
          if (turningOn) {
            rs.fitMode = 'width';
            rs.secondaryFitMode = 'width';
            rs.secondaryPage = rv.totalPages;
          }
          ctx.onRerender();
        },
      },
      {
        label: 'Split Same PDF: Top / Bottom (Horizontal Split)',
        iconName: 'dock_bottom',
        checked: rs.inlineSplitMode === 'horizontal',
        onClick: () => {
          rs.inlineSplitMode = rs.inlineSplitMode === 'horizontal' ? 'none' : 'horizontal';
          rs.secondaryFitMode = 'width';
          rs.secondaryPage = rv.totalPages;
          ctx.onRerender();
        },
      },
      ...(rs.inlineSplitMode !== 'none'
        ? [
            {
              label: 'Close Same-PDF Split',
              iconName: 'close' as const,
              onClick: () => {
                rs.inlineSplitMode = 'none';
                ctx.onRerender();
              },
            },
          ]
        : []),
      { kind: 'separator' },
      { kind: 'header', label: 'Split Side-by-Side With Studio Tools' },
      {
        label: 'Split PDF + Word (.docx) Manuscript Editor',
        iconName: 'word',
        onClick: () =>
          ctx.onSplitWithTool ? ctx.onSplitWithTool('word') : ctx.onOpenSameDocRefsSplit(doc),
      },
      {
        label: 'Split PDF + IronCalc Excel (.xlsx) Spreadsheet',
        iconName: 'sheet',
        onClick: () =>
          ctx.onSplitWithTool ? ctx.onSplitWithTool('sheet') : ctx.onOpenSameDocRefsSplit(doc),
      },
      {
        label: 'Split PDF + Markdown Notes ([[Wikilinks]])',
        iconName: 'notes',
        onClick: () =>
          ctx.onSplitWithTool ? ctx.onSplitWithTool('notes') : ctx.onOpenSameDocRefsSplit(doc),
      },
      {
        label: 'Split PDF + Stylus Digital Ink Notebook',
        iconName: 'ink',
        onClick: () =>
          ctx.onSplitWithTool ? ctx.onSplitWithTool('ink') : ctx.onOpenSameDocRefsSplit(doc),
      },
      {
        label: 'Split Workspace into 2×2 Quarters',
        iconName: 'split',
        onClick: () =>
          ctx.onSplitWithTool ? ctx.onSplitWithTool('quarters') : ctx.onOpenSameDocRefsSplit(doc),
      },
      { kind: 'separator' },
      {
        label: 'Clone Paper into Separate Dock Tab',
        iconName: 'copy',
        onClick: () => ctx.onCloneDocTab(doc),
      },
      {
        label: 'Pop Out Reader to Secondary Monitor Window ↗',
        iconName: 'dock_float',
        onClick: () => ctx.onPopOutFloating(doc, rs.page),
      },
    ]);
  });

  const inlineSp = container.querySelector<HTMLElement>('#pr-inline-splitter');
  const dualWrap = container.querySelector<HTMLElement>('#pr-dual-split-wrap');
  if (inlineSp && dualWrap) {
    inlineSp.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      inlineSp.setPointerCapture(ev.pointerId);
      const isHoriz = rs.inlineSplitMode === 'horizontal';
      const onMove = (me: PointerEvent) => {
        const rect = dualWrap.getBoundingClientRect();
        const ratio = isHoriz
          ? (me.clientY - rect.top) / Math.max(1, rect.height)
          : (me.clientX - rect.left) / Math.max(1, rect.width);
        rs.inlineSplitRatio = Math.min(0.8, Math.max(0.2, ratio));
        const pri = container.querySelector<HTMLElement>('#pr-stage');
        const sec = inlineSp.nextElementSibling as HTMLElement | null;
        if (pri && sec) {
          pri.style.flex = `${rs.inlineSplitRatio * 100} 1 0%`;
          sec.style.flex = `${(1 - rs.inlineSplitRatio) * 100} 1 0%`;
        }
      };
      const onDone = () => {
        inlineSp.removeEventListener('pointermove', onMove);
        inlineSp.removeEventListener('pointerup', onDone);
        inlineSp.removeEventListener('pointercancel', onDone);
        inlineSp.removeEventListener('lostpointercapture', onDone);
      };
      inlineSp.addEventListener('pointermove', onMove);
      inlineSp.addEventListener('pointerup', onDone);
      inlineSp.addEventListener('pointercancel', onDone);
      inlineSp.addEventListener('lostpointercapture', onDone);
    });
    inlineSp.addEventListener('dblclick', () => {
      rs.inlineSplitRatio = 0.5;
      ctx.onRerender();
    });
  }

  container.querySelector('#pr-sec-jump-refs')?.addEventListener('click', () =>
    scrollReaderToPage(rv, rv.totalPages, 'secondary')
  );
  container.querySelector('#pr-sec-jump-p1')?.addEventListener('click', () =>
    scrollReaderToPage(rv, 1, 'secondary')
  );
  const secPageIn = container.querySelector<HTMLInputElement>('#pr-sec-page-in');
  secPageIn?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') scrollReaderToPage(rv, Number(secPageIn.value) || 1, 'secondary');
  });
  container.querySelector('#pr-sec-fitw')?.addEventListener('click', () => {
    rs.secondaryFitMode = 'width';
    if (rv.secondaryViewportCtrl) {
      rv.secondaryViewportCtrl.rescaleInPlace();
      container.querySelector('#pr-sec-fitw')?.classList.add('primary');
    } else {
      ctx.onRerender();
    }
  });
  container.querySelector('#pr-sec-zout')?.addEventListener('click', () => {
    rs.secondaryFitMode = 'manual';
    rs.secondaryScale = Math.max(0.5, Number((rs.secondaryScale - 0.15).toFixed(2)));
    if (rv.secondaryViewportCtrl) {
      rv.secondaryViewportCtrl.rescaleInPlace();
      container.querySelector('#pr-sec-fitw')?.classList.remove('primary');
    } else {
      ctx.onRerender();
    }
  });
  container.querySelector('#pr-sec-zin')?.addEventListener('click', () => {
    rs.secondaryFitMode = 'manual';
    rs.secondaryScale = Math.min(3.2, Number((rs.secondaryScale + 0.15).toFixed(2)));
    if (rv.secondaryViewportCtrl) {
      rv.secondaryViewportCtrl.rescaleInPlace();
      container.querySelector('#pr-sec-fitw')?.classList.remove('primary');
    } else {
      ctx.onRerender();
    }
  });
  container.querySelector('#pr-sec-close')?.addEventListener('click', () => {
    rs.inlineSplitMode = 'none';
    ctx.onRerender();
  });

}

export function wireToolbarMenus(rv: ReaderSession) {
  const { container, ctx, doc, rs } = rv;
  // Top Popups: InCite, Explore, Zoom, Bookmarks, Misc
  const btnInCite = container.querySelector<HTMLElement>('#pr-btn-incite');
  btnInCite?.addEventListener('click', () => {
    openPopupBelowButton(btnInCite, [
      {
        label: 'Cite in Word at Cursor — (Author, Year)',
        iconName: 'quote',
        onClick: () => ctx.onCiteInWord(doc, false),
      },
      {
        label: 'Cite in Word at Cursor — Author (Year)',
        iconName: 'quote',
        onClick: () => ctx.onCiteInWord(doc, true),
      },
      {
        label: 'Copy Formatted Citation Snippet',
        iconName: 'copy',
        onClick: () => {
          const snip = `${doc.authors_display} (${doc.year ?? 'n.d.'}). ${doc.title}. ${doc.venue || ''}`;
          void copyTextReporting(snip, 'Copied formatted citation snippet to clipboard', ctx.onToast);
        },
      },
      {
        label: 'Copy BibTeX \\cite{key} to Clipboard',
        iconName: 'copy',
        onClick: () => {
          void copyTextReporting(`\\cite{${doc.citekey}}`, `Copied \\cite{${doc.citekey}} to clipboard`, ctx.onToast);
        },
      },
    ]);
  });

  const btnExplore = container.querySelector<HTMLElement>('#pr-btn-explore');
  btnExplore?.addEventListener('click', () => {
    openPopupBelowButton(btnExplore, [
      {
        label: 'Inspect this paper in Research Studio',
        iconName: 'expedition',
        onClick: () => ctx.onResearchStudio?.(doc),
      },
      {
        label: 'Run Qiqqa Expedition on this document',
        iconName: 'expedition',
        onClick: () => ctx.onOpenExpedition(doc),
      },
      {
        label: 'Explore this document in a Brainstorm',
        iconName: 'brainstorm',
        onClick: () => ctx.onOpenBrainstorm(doc),
      },
      {
        label: 'Generate Annotation Report for this paper',
        iconName: 'report',
        onClick: () => ctx.onOpenAnnotationReport(doc),
      },
      { kind: 'separator' },
      {
        label: rs.showPortalSplit ? 'Hide Sioyek Portal Split' : 'Show Sioyek Portal Split',
        iconName: 'split',
        checked: rs.showPortalSplit,
        onClick: () => {
          rs.showPortalSplit = !rs.showPortalSplit;
          ctx.onRerender();
        },
      },
    ]);
  });

  const btnZoom = container.querySelector<HTMLElement>('#pr-btn-zoom');
  btnZoom?.addEventListener('click', () => {
    openPopupBelowButton(btnZoom, [
      { kind: 'header', label: 'Dynamic Fit & Zoom' },
      {
        label: 'Fit Full Stage Width (Auto-Reflow on Resize)',
        checked: rs.fitMode === 'width' && rs.zoomLayout !== 'whole',
        shortcut: 'W / Ctrl+0',
        onClick: () => {
          rs.fitMode = 'width';
          if (rs.zoomLayout === 'whole') rs.zoomLayout = '1up';
          rs.continuousScroll = true;
          ctx.onRerender();
        },
      },
      {
        label: 'Fit Entire Page in Viewport',
        checked: rs.fitMode === 'page',
        shortcut: 'F',
        onClick: () => {
          rs.fitMode = 'page';
          ctx.onRerender();
        },
      },
      ...[75, 100, 125, 150, 200].map((pct) => ({
        label: `Fixed Zoom: ${pct}%`,
        checked: rs.fitMode === 'manual' && Math.round(rs.scale * 100) === pct,
        onClick: () => {
          rs.fitMode = 'manual';
          rs.scale = pct / 100;
          ctx.onRerender();
        },
      })),
      { kind: 'separator' },
      { kind: 'header', label: 'Page Flow & Layout' },
      {
        label: '1 Page Across — Continuous Vertical Scroll',
        checked: rs.zoomLayout === '1up' && rs.continuousScroll,
        onClick: () => {
          rs.zoomLayout = '1up';
          rs.continuousScroll = true;
          ctx.onRerender();
        },
      },
      {
        label: '2 Pages Across — Continuous Spread Scroll',
        checked: rs.zoomLayout === '2up' && rs.continuousScroll,
        onClick: () => {
          rs.zoomLayout = '2up';
          rs.fitMode = 'width';
          rs.continuousScroll = true;
          ctx.onRerender();
        },
      },
      {
        label: 'Book Spread — Cover Page Alone (2-Up, odd pages right)',
        checked: rs.zoomLayout === '2up' && rs.spreadCoverAlone,
        onClick: () => {
          const on = !(rs.zoomLayout === '2up' && rs.spreadCoverAlone);
          rs.spreadCoverAlone = on;
          rs.zoomLayout = '2up';
          rs.fitMode = 'width';
          rs.continuousScroll = true;
          ctx.onRerender();
        },
      },
      {
        label: '4 Pages Across — Continuous 4-Up Overview Scroll',
        checked: rs.zoomLayout === '4up' && rs.continuousScroll,
        onClick: () => {
          rs.zoomLayout = '4up';
          rs.fitMode = 'width';
          rs.continuousScroll = true;
          ctx.onRerender();
        },
      },
      {
        label: 'Many Pages Thumbnail Overview (N-Up)',
        checked: rs.zoomLayout === 'nup',
        onClick: () => {
          rs.zoomLayout = 'nup';
          rs.continuousScroll = true;
          ctx.onRerender();
        },
      },
      {
        label: 'Single Page Only (Non-Scrolling Fit)',
        checked: !rs.continuousScroll && rs.zoomLayout === 'whole',
        onClick: () => {
          rs.zoomLayout = 'whole';
          rs.fitMode = 'page';
          rs.continuousScroll = false;
          ctx.onRerender();
        },
      },
      { kind: 'separator' },
      {
        label: 'Rotate Page Clockwise (90°)',
        iconName: 'rotate',
        onClick: () => {
          rs.rotationDeg = (rs.rotationDeg + 90) % 360;
          ctx.onRerender();
        },
      },
      {
        label: 'Auto Margin Crop (detect and hide blank margins)',
        checked: rs.columnCrop,
        onClick: () => {
          rs.columnCrop = !rs.columnCrop;
          ctx.onRerender();
        },
      },
    ]);
  });

  container.querySelector('#pr-btn-fs')?.addEventListener('click', () => {
    rs.fullScreen = !rs.fullScreen;
    ctx.onRerender();
  });

  container.querySelector('#pr-btn-ruler')?.addEventListener('click', () => {
    const cur = loadAppearanceSettings();
    cur.readingRulerEnabled = !cur.readingRulerEnabled;
    saveAppearanceSettings(cur);
    ctx.onRerender();
  });
}

async function extractFullDocumentTextFromProxy(rv: ReaderSession): Promise<string> {
  const { doc, extra } = rv;
  if (!rv.loadedPdfProxy) return `${doc.title}\n\n${doc.abstract_text}`;
  const pagesTxt: string[] = [];
  for (let p = 1; p <= rv.loadedPdfProxy.numPages; p++) {
    try {
      const pageObj = await rv.loadedPdfProxy.getPage(p);
      const tc = await pageObj.getTextContent();
      const s = tc.items
        .map((it) => ('str' in it ? it.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (s) {
        pagesTxt.push(s);
      } else if (extra.ocrPages?.[p]?.text) {
        pagesTxt.push(extra.ocrPages[p].text);
      }
    } catch {
      if (extra.ocrPages?.[p]?.text) pagesTxt.push(extra.ocrPages[p].text);
    }
  }
  return pagesTxt.length > 0 ? pagesTxt.join('\n\n') : `${doc.title}\n\n${doc.abstract_text}`;
}

function openCompanionNow(rv: ReaderSession, initialTab: 'diff' | 'glossary' | 'refs' = 'glossary') {
  const { ctx, doc } = rv;
  openReaderProInspectorModal({
    doc,
    allDocs: ctx.allDocs,
    getExtra: ctx.getExtra,
    marginNotes: ctx.marginNotes[doc.id] ?? [],
    initialTab,
    onSendToObsidianLitNote: (d) => {
      if (ctx.onSendToObsidianLitNote) ctx.onSendToObsidianLitNote(d);
      else ctx.onToast(`Created Obsidian Literature Note for @${d.citekey}`);
    },
    onGenerateAnkiFromHighlights: (d) => {
      if (ctx.onGenerateAnkiFromHighlights) ctx.onGenerateAnkiFromHighlights(d);
      else ctx.onToast(`Generated Anki FSRS-6 cards from @${d.citekey} highlights`);
    },
    onOpenOtherDoc: ctx.onOpenOtherDoc,
    onToast: ctx.onToast,
  });
}

export function wireCompanionAndMiscMenu(rv: ReaderSession) {
  const { container, ctx, doc, rs } = rv;
  container.querySelector('#pr-btn-companion')?.addEventListener('click', () => openCompanionNow(rv, 'glossary'));

  const btnMisc = container.querySelector<HTMLElement>('#pr-btn-misc');
  btnMisc?.addEventListener('click', () => {
    const curApp = loadAppearanceSettings();
    openPopupBelowButton(btnMisc, [
      {
        label: '🔬 Paper Companion Lab (Acronym Glossary, Diff Comparator & Cited Refs)',
        iconName: 'sparkles',
        onClick: () => openCompanionNow(rv, 'glossary'),
      },
      {
        label: '💎 Send Paper + Highlights to Obsidian Literature Note',
        iconName: 'notes',
        onClick: () => {
          if (ctx.onSendToObsidianLitNote) ctx.onSendToObsidianLitNote(doc);
          else openCompanionNow(rv, 'glossary');
        },
      },
      {
        label: '🃏 Auto-Build Anki FSRS-6 Deck from PDF Highlights',
        iconName: 'cards',
        onClick: () => {
          if (ctx.onGenerateAnkiFromHighlights) ctx.onGenerateAnkiFromHighlights(doc);
          else openCompanionNow(rv, 'glossary');
        },
      },
      { kind: 'separator' },
      {
        label: `Run Local OCR on Page ${rs.page}`,
        iconName: 'sparkles',
        onClick: () => void triggerLocalOcr(rv, 'page'),
      },
      {
        label: `Run Local OCR on Entire PDF (${rv.totalPages} pages)`,
        iconName: 'sparkles',
        onClick: () => void triggerLocalOcr(rv, 'all'),
      },
      ...deepOcrMenuItems(rv),
      { kind: 'separator' },
      {
        label: 'Annotation Report (This Document)',
        iconName: 'report',
        onClick: () => ctx.onOpenAnnotationReport(doc),
      },
      {
        label: 'Sioyek Visual Focus Reading Ruler',
        iconName: 'ruler',
        checked: curApp.readingRulerEnabled,
        onClick: () => {
          curApp.readingRulerEnabled = !curApp.readingRulerEnabled;
          saveAppearanceSettings(curApp);
          ctx.onRerender();
        },
      },
      {
        label: 'Scrollbar Annotation Minimap Gutter',
        checked: curApp.minimapEnabled,
        onClick: () => {
          curApp.minimapEnabled = !curApp.minimapEnabled;
          saveAppearanceSettings(curApp);
          ctx.onRerender();
        },
      },
      { kind: 'separator' },
      {
        label: 'Split Same Paper + References Side-by-Side',
        iconName: 'split',
        onClick: () => {
          rs.inlineSplitMode = 'vertical';
          rs.fitMode = 'width';
          rs.secondaryFitMode = 'width';
          rs.secondaryPage = rv.totalPages;
          ctx.onRerender();
        },
      },
      {
        label: 'Open in another tab (Clone PDF)',
        iconName: 'copy',
        onClick: () => ctx.onCloneDocTab(doc),
      },
      {
        label: 'Move to Floating Monitor Window ↗',
        iconName: 'dock_float',
        onClick: () => ctx.onPopOutFloating(doc, rs.page),
      },
      { kind: 'separator' },
      {
        label: 'Open Parent Library',
        iconName: 'library',
        onClick: ctx.onOpenParentLibrary,
      },
      {
        label: 'Speed Read PDF (RSVP Full Text)',
        iconName: 'play',
        onClick: () => {
          void extractFullDocumentTextFromProxy(rv).then((txt) => ctx.onOpenSpeedRead(txt, doc.title));
        },
      },
      rv.isEpub || rv.hasPdfPayload
        ? {
            label: isReadAloudActive(doc.id) ? 'Stop Reading Aloud' : `Read Aloud from ${rv.isEpub ? 'This Chapter' : `Page ${rs.page}`} (word follow-along)`,
            iconName: 'speaker' as const,
            checked: isReadAloudActive(doc.id),
            onClick: () => (isReadAloudActive(doc.id) ? stopReadAloud() : startReadAloud(rv)),
          }
        : {
            label: ctx.ttsPlaying ? 'Stop Reading Out Loud' : 'Read Abstract Out Loud',
            iconName: 'speaker' as const,
            checked: ctx.ttsPlaying,
            onClick: () => ctx.onToggleReadAloud(doc),
          },
      {
        label: 'Hover Previews for Citations, Figures & Tables (click to jump; Alt+Enter on a selection)',
        iconName: 'search',
        checked: rs.hoverPortals,
        onClick: () => {
          rs.hoverPortals = !rs.hoverPortals;
          ctx.onToast(rs.hoverPortals ? 'Hover previews on' : 'Hover previews off');
        },
      },
      {
        label: 'View Negative (Dark-Paper Contrast Mode)',
        iconName: 'moon',
        checked: rs.negativeMode,
        onClick: () => {
          rs.negativeMode = !rs.negativeMode;
          ctx.onRerender();
        },
      },
      { kind: 'separator' },
      {
        label: 'Copy Full Extracted PDF/OCR Text to Clipboard',
        iconName: 'notes',
        onClick: () => {
          void extractFullDocumentTextFromProxy(rv).then((txt) => {
            void copyTextReporting(txt, 'Copied full extracted PDF/OCR text to clipboard', ctx.onToast);
          });
        },
      },
      {
        label: 'Print Document',
        iconName: 'print',
        onClick: () => window.print(),
      },
      ...(rv.hasPdfPayload && !rv.isEpub
        ? [
            { kind: 'separator' as const },
            { label: 'Print with annotations…', iconName: 'print' as const, onClick: () => void printWithAnnotations(rv) },
            ...(isTauriRuntime() ? [{ label: 'Save PDF with annotations…', iconName: 'export' as const, onClick: () => void exportAnnotatedPdf(rv) }] : []),
            { label: 'Import annotations from this PDF', iconName: 'import' as const, onClick: () => void importAnnotationsFromPdf(rv) },
          ]
        : []),
    ]);
  });
}
