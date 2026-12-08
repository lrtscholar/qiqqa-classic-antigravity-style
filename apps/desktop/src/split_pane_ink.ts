// Split workspace ink pane: freehand sketch canvas in a split pane.

import {
  invokeDesktop,
  desktopStep,
  invokeDesktopReporting,
  isTauriRuntime,
  type InkNoteHitDto,
  type InkStrokeItem,
} from './bridge';
import { renderInkCanvasSurface } from './ink';
import { type SplitPaneConfig, type SplitWorkspaceHostCtx } from './split_workspace_state';
import { escapeHtml } from './html_util';

export function mountInkSplitPane(
  controlsEl: HTMLElement,
  bodyEl: HTMLElement,
  pane: SplitPaneConfig,
  ctx: SplitWorkspaceHostCtx
) {
  let strokes: InkStrokeItem[] = [];
  let penColor = '#1c1917';
  let penWidth = 3.0;
  let currentTranscript = '';
  let searchHits: InkNoteHitDto[] = [];

  const loadPage = async () => {
    if (isTauriRuntime()) {
      const loaded = await invokeDesktop<
        {
          id: string;
          tool_kind: string;
          color_argb: number;
          base_width: number;
          layer_id: string;
          audio_offset_ms?: number | null;
          points: { x: number; y: number; pressure: number; tilt_x: number; tilt_y: number; dt_ms: number }[];
        }[]
      >('list_notebook_page_strokes', {
        notebookId: pane.notebookId,
        pageIndex: pane.inkPage,
      });
      if (loaded) {
        strokes = loaded.map((s) => ({
          id: s.id,
          tool: (s.tool_kind === 'highlighter' ? 'highlighter' : 'fountain') as InkStrokeItem['tool'],
          color: `#${(s.color_argb & 0xffffff).toString(16).padStart(6, '0')}`,
          width: s.base_width,
          layerId: s.layer_id || 'layer-main',
          audioOffsetMs: s.audio_offset_ms ?? 0,
          points: s.points,
        }));
      }
      const tr = await invokeDesktop<string>('get_ink_page_transcript', {
        notebookId: pane.notebookId,
        pageIndex: pane.inkPage,
      });
      currentTranscript = tr ?? '';
    }
    renderInkPane();
  };

  const renderInkPane = () => {
    controlsEl.innerHTML = `
      <select class="inline-select" data-inbsel style="max-width:140px;">
        ${ctx.notebooks
          .map(
            (n) =>
              `<option value="${escapeHtml(n.id)}" ${n.id === pane.notebookId ? 'selected' : ''}>${escapeHtml(n.title.slice(0, 22))}</option>`
          )
          .join('')}
      </select>
      <button class="btn" data-iprev aria-label="Previous page" title="Previous page">←</button>
      <span style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));">p.${pane.inkPage + 1}</span>
      <button class="btn" data-inext aria-label="Next page" title="Next page">→</button>
      <button class="btn ${pane.penOnly ? 'btn-primary' : ''}" data-ipenonly title="When ON, only Stylus/Pen writes while finger touches scroll/pan (Palm Rejection)">
        ${pane.penOnly ? 'Pen-Only ON' : 'Pen + Touch'}
      </button>
      <input type="color" data-icolor value="${penColor}" style="width:26px;height:24px;border:none;background:none;cursor:pointer;" />
    `;

    bodyEl.innerHTML = `
      <div style="display:flex;flex-direction:column;height:100%;">
        <div style="display:flex;gap:6px;padding:6px 10px;border-bottom:1px solid var(--border-hairline);background:var(--bg-surface-2);align-items:center;flex-wrap:wrap;">
          <input class="search-input" data-isearch style="flex:1;min-width:140px;border:1px solid var(--border-hairline);border-radius:4px;padding:4px 8px;font-size:12px;" placeholder="Search handwritten notes & transcripts…" />
          <button class="btn" data-isearch-btn>Find Ink</button>
        </div>
        ${
          searchHits.length > 0
            ? `<div style="padding:6px 10px;background:var(--accent-primary-soft);border-bottom:1px solid var(--border-hairline);display:flex;flex-wrap:wrap;gap:6px;">
                ${searchHits
                  .slice(0, 5)
                  .map(
                    (h) =>
                      `<button class="btn" data-ijump-nb="${escapeHtml(h.notebook_id)}" data-ijump-pg="${h.page_index}" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));padding:2px 8px;">${escapeHtml(h.notebook_title)} p.${h.page_index + 1}: "${escapeHtml(h.snippet.slice(0, 34))}"</button>`
                  )
                  .join('')}
              </div>`
            : ''
        }
        <div style="flex:1;position:relative;overflow:hidden;touch-action:${pane.penOnly ? 'pan-y pinch-zoom' : 'none'};">
          <canvas data-icanvas style="width:100%;height:100%;display:block;cursor:crosshair;"></canvas>
        </div>
        <div style="display:flex;gap:6px;padding:6px 10px;border-top:1px solid var(--border-hairline);background:var(--bg-surface);align-items:center;">
          <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);white-space:nowrap;">Index / OCR:</span>
          <input class="search-input" data-itranscript style="flex:1;border:1px solid var(--border-hairline);border-radius:4px;padding:4px 8px;font-size:12px;" value="${escapeHtml(currentTranscript)}" placeholder="Type keywords or OCR transcript for this ink page so you can retrieve it later…" />
          <button class="btn btn-primary" data-isave-tr>Index Page</button>
        </div>
      </div>
    `;

    controlsEl.querySelector<HTMLSelectElement>('[data-inbsel]')?.addEventListener('change', (e) => {
      pane.notebookId = (e.target as HTMLSelectElement).value;
      pane.inkPage = 0;
      void loadPage();
    });
    controlsEl.querySelector('[data-iprev]')?.addEventListener('click', () => {
      pane.inkPage = Math.max(0, pane.inkPage - 1);
      void loadPage();
    });
    controlsEl.querySelector('[data-inext]')?.addEventListener('click', () => {
      pane.inkPage += 1;
      void loadPage();
    });
    controlsEl.querySelector('[data-ipenonly]')?.addEventListener('click', () => {
      pane.penOnly = !pane.penOnly;
      ctx.onPersistState();
      ctx.onToast(
        pane.penOnly
          ? 'Pen-Only Palm Rejection ON — stylus writes while fingers pan/scroll'
          : 'Pen + Touch drawing enabled'
      );
      renderInkPane();
    });
    controlsEl.querySelector<HTMLInputElement>('[data-icolor]')?.addEventListener('input', (e) => {
      penColor = (e.target as HTMLInputElement).value;
    });

    const searchInput = bodyEl.querySelector<HTMLInputElement>('[data-isearch]');
    const runSearch = async () => {
      const q = searchInput?.value.trim() || '';
      if (isTauriRuntime()) {
        const res = await desktopStep<InkNoteHitDto[]>(
          'search_ink_notes',
          { libraryId: ctx.libraryId, query: q },
          'search handwritten notes',
          ctx.onToast
        );
        if (!res.ok) return;
        searchHits = res.value;
        ctx.onToast(`Found ${res.value.length} indexed handwritten page(s)`);
        renderInkPane();
        return;
      }
      ctx.onToast('Searching handwritten notes runs in the desktop app; this browser preview has no ink index.');
    };
    bodyEl.querySelector('[data-isearch-btn]')?.addEventListener('click', () => void runSearch());
    searchInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void runSearch();
    });

    bodyEl.querySelectorAll<HTMLButtonElement>('[data-ijump-nb]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pane.notebookId = btn.dataset.ijumpNb || pane.notebookId;
        pane.inkPage = Number(btn.dataset.ijumpPg || '0');
        void loadPage();
      });
    });

    bodyEl.querySelector('[data-isave-tr]')?.addEventListener('click', async () => {
      const trEl = bodyEl.querySelector<HTMLInputElement>('[data-itranscript]');
      currentTranscript = trEl?.value.trim() || '';
      if (!currentTranscript) return;
      if (isTauriRuntime()) {
        const saved = await desktopStep(
          'upsert_ink_page_transcript',
          { libraryId: ctx.libraryId, notebookId: pane.notebookId, pageIndex: pane.inkPage, transcript: currentTranscript },
          'save the page transcript',
          ctx.onToast
        );
        if (!saved.ok) return;
        ctx.onToast(`Saved the transcript of page ${pane.inkPage + 1}; it is now searchable.`);
      } else {
        ctx.onToast(`Kept the transcript of page ${pane.inkPage + 1} for this browser session.`);
      }
    });

    const canvas = bodyEl.querySelector<HTMLCanvasElement>('[data-icanvas]');
    if (!canvas) return;
    const draw = () => {
      renderInkCanvasSurface(canvas, {
        strokes,
        layers: [{ id: 'layer-main', name: 'Ink', visible: true, locked: false }],
        selectedStrokeIds: new Set(),
        lassoPolygon: [],
        template: 'dot_grid',
        paperMode: 'fixed',
        theme: ctx.theme,
        smartDarkInvert: true,
        audioPlayheadMs: 999999,
      });
    };
    requestAnimationFrame(draw);

    let activeStroke: InkStrokeItem | null = null;
    let strokeStart = 0;
    canvas.addEventListener('pointerdown', (e) => {
      // Palm rejection + Pen-Only touchscreen lock
      if (pane.penOnly && e.pointerType === 'touch') return;
      if (e.pointerType === 'touch' && (e.width > 34 || e.height > 34)) return;
      canvas.setPointerCapture(e.pointerId);
      const r = canvas.getBoundingClientRect();
      strokeStart = performance.now();
      const nextStroke: InkStrokeItem = {
        id: `sp-${Date.now()}`,
        tool: 'fountain',
        color: penColor,
        width: penWidth,
        layerId: 'layer-main',
        audioOffsetMs: 0,
        points: [
          {
            x: e.clientX - r.left,
            y: e.clientY - r.top,
            pressure: e.pressure || 0.55,
            tilt_x: e.tiltX ?? 0,
            tilt_y: e.tiltY ?? 0,
            dt_ms: 0,
          },
        ],
      };
      activeStroke = nextStroke;
      strokes.push(nextStroke);
      draw();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!activeStroke) return;
      const r = canvas.getBoundingClientRect();
      const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of events) {
        activeStroke.points.push({
          x: ev.clientX - r.left,
          y: ev.clientY - r.top,
          pressure: ev.pressure || 0.55,
          tilt_x: ev.tiltX ?? 0,
          tilt_y: ev.tiltY ?? 0,
          dt_ms: Math.max(0, Math.round(performance.now() - strokeStart)),
        });
      }
      draw();
    });
    const finish = async () => {
      if (!activeStroke) return;
      const finished = activeStroke;
      activeStroke = null;
      if (isTauriRuntime() && finished.points.length >= 2) {
        const argb = (0xff000000 | parseInt(finished.color.replace('#', ''), 16)) >>> 0;
        await invokeDesktopReporting('save_ink_stroke_points', {
          libraryId: ctx.libraryId,
          notebookId: pane.notebookId,
          pageIndex: pane.inkPage,
          layerId: finished.layerId,
          tool: finished.tool,
          colorArgb: argb,
          baseWidth: finished.width,
          audioOffsetMs: null,
          points: finished.points,
        }, ctx.onToast);
      }
    };
    canvas.addEventListener('pointerup', () => void finish());
    canvas.addEventListener('pointercancel', () => void finish());
  };

  void loadPage();
}

// ── 4. Independent Interactive Citation Map Split Pane (with Relationship Linking & 1-Click Citing) ──
