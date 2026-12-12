// Reader keyboard navigation and shortcuts (Space, PageUp/Down, arrows, Home/End, W, F, Alt+arrows, Ctrl+keys).
import { drawPageInkOverlayInSheet } from './qiqqa_reader_boxes';
import { scrollReaderToPage } from './qiqqa_reader_nav';
import { applyFitPageNow, applyFitWidthNow, applyZoomDelta, setMode } from './qiqqa_reader_tools';
import { emitReaderClip } from './reader_clip_events';
import { makeReaderClip, pageOfRange } from './reader_copy';
import { popJumpBack } from './reader_portals';
import type { ReaderSession } from './qiqqa_reader_types';

export function wireReaderKeyboard(rv: ReaderSession) {
  const { container, ctx, doc, rs, extra } = rv;
  const displayed = { ...doc };
    const pageIn = container.querySelector<HTMLInputElement>('#pr-page-input');
  // Comprehensive Reader Keyboard Navigation & Shortcuts
  const rootFocus = container.querySelector<HTMLElement>('#pr-root-focus');
  rootFocus?.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement).isContentEditable) {
      return;
    }

    const priStage = container.querySelector<HTMLElement>('#pr-stage');
    if (e.key === 'Escape' && rs.fullScreen) {
      e.preventDefault();
      rs.fullScreen = false;
      ctx.onRerender();
      return;
    }
    if (e.key === 'F11') {
      e.preventDefault();
      rs.fullScreen = !rs.fullScreen;
      ctx.onRerender();
      return;
    }

    // Standard reading navigation (Space, PageDown/Up, Arrows, Home/End, W, F)
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === ' ' && priStage) {
        e.preventDefault();
        priStage.scrollBy({ top: (e.shiftKey ? -0.85 : 0.85) * priStage.clientHeight, behavior: 'smooth' });
        return;
      }
      if (e.key === 'PageDown') {
        e.preventDefault();
        if (rs.continuousScroll && priStage) {
          priStage.scrollBy({ top: 0.88 * priStage.clientHeight, behavior: 'smooth' });
        } else {
          scrollReaderToPage(rv, rs.page + 1, 'primary');
        }
        return;
      }
      if (e.key === 'PageUp') {
        e.preventDefault();
        if (rs.continuousScroll && priStage) {
          priStage.scrollBy({ top: -0.88 * priStage.clientHeight, behavior: 'smooth' });
        } else {
          scrollReaderToPage(rv, rs.page - 1, 'primary');
        }
        return;
      }
      if (e.key === 'ArrowDown' && priStage) {
        e.preventDefault();
        priStage.scrollBy({ top: 76, behavior: 'auto' });
        return;
      }
      if (e.key === 'ArrowUp' && priStage) {
        e.preventDefault();
        priStage.scrollBy({ top: -76, behavior: 'auto' });
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        scrollReaderToPage(rv, 1, 'primary');
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        scrollReaderToPage(rv, rv.totalPages, 'primary');
        return;
      }
      if (e.key === 'Backspace' && popJumpBack(rv)) {
        e.preventDefault();
        return;
      }
      if (e.key === 'Backspace' && rs.visitedCursor > 0) {
        e.preventDefault();
        rs.visitedCursor -= 1;
        scrollReaderToPage(rv, rs.visitedHistory[rs.visitedCursor] ?? 1, 'primary', false);
        return;
      }
      if (e.key.toLowerCase() === 'w') {
        e.preventDefault();
        applyFitWidthNow(rv);
        return;
      }
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        applyFitPageNow(rv);
        return;
      }
    }

    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      if (e.key === 'ArrowLeft' && popJumpBack(rv)) {
        e.preventDefault();
        return;
      }
      if (e.key === 'ArrowLeft' && rs.visitedCursor > 0) {
        e.preventDefault();
        rs.visitedCursor -= 1;
        scrollReaderToPage(rv, rs.visitedHistory[rs.visitedCursor] ?? 1, 'primary', false);
        return;
      }
      if (e.key === 'ArrowRight' && rs.visitedCursor < rs.visitedHistory.length - 1) {
        e.preventDefault();
        rs.visitedCursor += 1;
        scrollReaderToPage(rv, rs.visitedHistory[rs.visitedCursor] ?? 1, 'primary', false);
        return;
      }
      if (e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setMode(rv, 'annotation');
        return;
      }
    }

    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
      const sel = window.getSelection();
      const text = sel && !sel.isCollapsed ? sel.toString().replace(/\s+/g, ' ').trim() : '';
      if (text && sel && sel.rangeCount > 0) {
        e.preventDefault();
        const page = rv.isEpub ? rs.epubChapterIdx + 1 : pageOfRange(sel.getRangeAt(0), rs.page);
        e.stopPropagation();
        const accepted = emitReaderClip(makeReaderClip(displayed, rv.isEpub, text, page, 'quote', { sourceLibraryId: rv.source.libraryId }));
        ctx.onToast(accepted ? `Added to Clipboard Stack (p.${page})` : 'Passage not saved to the stack. Copy the text or retry.');
        return;
      }
    }

    if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === 'm') {
        e.preventDefault();
        setMode(rv, 'hand');
      } else if (k === 'h') {
        e.preventDefault();
        setMode(rv, 'highlight');
      } else if (k === 'i') {
        e.preventDefault();
        setMode(rv, 'ink');
      } else if (k === 'r') {
        e.preventDefault();
        setMode(rv, 'camera');
      } else if (k === 'b') {
        e.preventDefault();
        ctx.onOpenSniffer(doc);
      } else if (k === 'g') {
        e.preventDefault();
        pageIn?.focus();
        pageIn?.select();
      } else if (k === 'z' && rs.toolMode === 'ink') {
        e.preventDefault();
        const strokes = extra.inkStrokes?.[rs.page];
        if (strokes && strokes.length > 0) {
          strokes.pop();
          ctx.onMutateDoc(doc);
          const sh = container.querySelector<HTMLElement>(`#pr-stage [data-page-sheet="${rs.page}"]`);
          if (sh) {
            const sr = sh.getBoundingClientRect();
            drawPageInkOverlayInSheet(sh, extra, rs.page, sr.width, sr.height);
          }
        }
      } else if (k === '0') {
        e.preventDefault();
        applyFitWidthNow(rv);
      } else if (k === '=' || k === '+') {
        e.preventDefault();
        applyZoomDelta(rv, 0.15);
      } else if (k === '-') {
        e.preventDefault();
        applyZoomDelta(rv, -0.15);
      }
    }
  });

}
