// Ink & digital paper view: notebooks, pages, pen/lasso tools, undo/redo and audio-synced notes.
import { safeUrl } from './html_util';
import { escapeHtml, setToast, state } from './app_state';
import type { AppState } from './app_state';
import { shell } from './app_shell';
import {
  argbToHex,
  bytesToBase64,
  desktopStep,
  hexToArgb,
  invokeDesktop,
  invokeDesktopReporting,
  isTauriRuntime,
  pickNativeSavePath,
  studioCasUrl,
  triggerBrowserDownload,
} from './bridge';
import type {
  AudioRecordingItem,
  InkNoteHitDto,
  InkNotebookRecord,
  InkSample,
  InkStrokeItem,
  StylusTelemetrySnapshot,
} from './bridge';
import { exportInkStrokesSvg, pointInPolygon, renderInkCanvasSurface, snapFreehandStroke } from './ink';
import type { PaperModeType } from './ink';
import { copyTextReporting } from './copy_text';
import { html, setHtml } from './html_util';
import { scheduleNoteSave } from './main_notes_views';
import {
  copySelectionSvg,
  recognizeSelection,
  searchInkAllLibraries,
  selectionNoteMarkdown,
} from './ink_view_actions';

/** Fills the search-hit list; hits from other libraries show the library name. */
function renderInkSearchHits() {
  const slot = document.getElementById('ink-search-hits-slot');
  if (!slot) return;
  const hits = state.inkSearchHits.slice(0, 8);
  setHtml(
    slot,
    hits.length === 0
      ? html``
      : html`<div style="display:flex;flex-direction:column;gap:4px;margin-bottom:8px;">
          ${hits.map(
            (h) =>
              html`<button class="btn" data-jump-ink-nb="${h.notebook_id}" data-jump-ink-pg="${h.page_index}" data-jump-ink-lib="${h.library_id ?? ''}" title="${h.snippet}" style="justify-content:flex-start;text-align:left;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));padding:4px 6px;overflow:hidden;text-overflow:ellipsis;">${h.library_title && h.library_id !== state.activeLibraryId ? `${h.library_title} › ` : ''}${h.notebook_title} p.${h.page_index + 1} (${h.stroke_count}s)</button>`
          )}
        </div>`
  );
}

let activeLassoPolygon: { x: number; y: number }[] = [];
let mediaRecorder: MediaRecorder | null = null;
let audioChunks: Blob[] = [];
let recordingStartPerf = 0;
let recordingTickTimer: number | null = null;
// ============================================================================
// Vector Ink & Digital Paper (Multi-Notebook + Multi-Page + Undo/Redo + Width)
// ============================================================================

async function loadInkNotebookPage(notebookId: string, pageIndex: number) {
  state.activeNotebookId = notebookId;
  state.activeInkPage = Math.max(0, pageIndex);
  state.selectedStrokeIds.clear();
  state.inkUndoStack = [];
  state.inkRedoStack = [];
  if (isTauriRuntime()) {
    const strokes = await invokeDesktop<
      {
        id: string;
        layer_id: string;
        tool_kind: string;
        color_argb: number;
        base_width: number;
        audio_offset_ms: number | null;
        points: InkSample[];
      }[]
    >('list_notebook_page_strokes', {
      notebookId: state.activeNotebookId,
      pageIndex: state.activeInkPage,
    });
    state.inkStrokes = (strokes ?? []).map((s) => ({
      id: s.id,
      layerId: s.layer_id || 'layer-base',
      tool:
        s.tool_kind === 'highlighter' || s.tool_kind === 'fountain' || s.tool_kind === 'shape'
          ? s.tool_kind
          : 'pen',
      color: argbToHex(s.color_argb),
      width: s.base_width,
      points: s.points,
      audioOffsetMs: s.audio_offset_ms ?? 0,
    }));
    const savedTr = await invokeDesktop<string>('get_ink_page_transcript', {
      notebookId: state.activeNotebookId,
      pageIndex: state.activeInkPage,
    });
    state.inkPageTranscript = savedTr ?? '';
  }
  shell.renderWorkspace();
}

function pushInkUndoSnapshot() {
  state.inkUndoStack.push(structuredClone(state.inkStrokes));
  if (state.inkUndoStack.length > 30) state.inkUndoStack.shift();
  state.inkRedoStack = [];
}

export function renderInkView(container: HTMLElement) {
  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Digital Paper &amp; Vector Ink</h1>
        <span class="workspace-subtitle">Multi-Notebook &amp; Multi-Page SQLite zstd Ink · Touchscreen/Stylus Palm Rejection · Searchable Ink Retrieval</span>
      </div>
      <div class="toolbar">
        <select id="ink-notebook-select" class="select-ctrl">
          ${state.notebooks
            .map(
              (nb) =>
                `<option value="${escapeHtml(nb.id)}" ${nb.id === state.activeNotebookId ? 'selected' : ''}>${escapeHtml(nb.title)}</option>`
            )
            .join('')}
        </select>
        <button class="btn" id="btn-new-notebook">+ Notebook</button>
        <button class="btn" id="btn-ink-prev-page">← p.${state.activeInkPage + 1}</button>
        <button class="btn" id="btn-ink-next-page">p.${state.activeInkPage + 2} →</button>
        <button class="btn ${state.inkPenOnly ? 'active-toggle' : ''}" id="btn-ink-pen-only" title="Pen-Only locks drawing to Stylus while fingers pan/scroll">${state.inkPenOnly ? 'Pen-Only ON' : 'Pen + Touch'}</button>
        ${(['pen', 'fountain', 'highlighter', 'lasso', 'eraser'] as const)
          .map(
            (t) =>
              `<button class="btn ${state.inkTool === t ? 'active-toggle' : ''}" data-ink-tool="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`
          )
          .join('')}
        <input type="color" id="ink-color" value="${state.inkColor}" title="Ink Color" />
        <input type="range" id="ink-width-slider" min="1.5" max="12" step="0.5" value="${state.inkWidth}" title="Stroke Width (${state.inkWidth}px)" style="width:74px;" />
        <button aria-label="Undo" class="btn" id="btn-ink-undo" title="Undo (Ctrl+Z)">↶</button>
        <button aria-label="Redo" class="btn" id="btn-ink-redo" title="Redo (Ctrl+Y)">↷</button>
        <select id="ink-template" class="select-ctrl">
          <option value="dot_grid" ${state.inkTemplate === 'dot_grid' ? 'selected' : ''}>Dot Grid</option>
          <option value="ruled" ${state.inkTemplate === 'ruled' ? 'selected' : ''}>Ruled</option>
          <option value="grid" ${state.inkTemplate === 'grid' ? 'selected' : ''}>Grid</option>
          <option value="cornell" ${state.inkTemplate === 'cornell' ? 'selected' : ''}>Cornell</option>
          <option value="blank" ${state.inkTemplate === 'blank' ? 'selected' : ''}>Blank</option>
        </select>
        <select id="ink-paper-mode" class="select-ctrl">
          <option value="fixed" ${state.paperMode === 'fixed' ? 'selected' : ''}>Fixed</option>
          <option value="continuous" ${state.paperMode === 'continuous' ? 'selected' : ''}>Continuous</option>
          <option value="infinite" ${state.paperMode === 'infinite' ? 'selected' : ''}>Infinite</option>
        </select>
        <button class="btn ${state.snapToShape ? 'active-toggle' : ''}" id="btn-snap">Snap</button>
        <button class="btn ${state.smartDarkInvert ? 'active-toggle' : ''}" id="btn-smart-inv">Smart Dark</button>
        <button class="btn" id="btn-export-ink-pdf">PDF</button>
        <button class="btn" id="btn-export-svg">SVG</button>
        <button class="btn" id="btn-clear-ink">Clear</button>
      </div>
    </div>

    <div class="ink-studio-grid">
      <div class="ink-surface-wrap">
        <canvas id="ink-canvas" class="ink-canvas"></canvas>
      </div>

      <aside class="ink-layers-pane">
        <div class="inspector-section">
          <h4>Retrieve Handwritten Notes</h4>
          <div style="display:flex;gap:4px;margin-bottom:6px;">
            <input id="input-ink-search" class="search-input" style="border:1px solid var(--border-hairline);padding:4px 6px;border-radius:4px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));min-width:0;flex:1;" value="${escapeHtml(state.inkSearchQuery)}" placeholder="Search ink keywords..." />
            <button class="btn" id="btn-ink-search" style="padding:3px 7px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">Find</button>
          </div>
          <label style="display:flex;align-items:center;gap:4px;font-size:max(11px, calc(11px * var(--q-fs, 1)));margin-bottom:6px;"><input type="checkbox" id="ink-search-all-libs" /> Search all libraries</label>
          <div id="ink-search-hits-slot"></div>
          <textarea id="input-ink-transcript" rows="3" style="width:100%;border:1px solid var(--border-hairline);border-radius:4px;padding:6px;background:var(--bg-canvas);color:var(--ink-primary);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));resize:vertical;" placeholder="Keywords or OCR text for p.${state.activeInkPage + 1} so this handwritten page is searchable...">${escapeHtml(state.inkPageTranscript)}</textarea>
          <button class="btn btn-primary" id="btn-save-ink-transcript" style="width:100%;justify-content:center;margin-top:4px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">Index Page for Search</button>
        </div>

        <div class="inspector-section">
          <h4>Ink Layers (${state.inkLayers.length})</h4>
          <button class="btn" id="btn-add-layer" style="width:100%;justify-content:center;margin-bottom:8px;">+ New Layer</button>
          <div>
            ${state.inkLayers
              .map(
                (layer) => `
              <div class="layer-row ${layer.id === state.activeLayerId ? 'active' : ''}" data-select-layer="${layer.id}">
                <span>${escapeHtml(layer.name)}</span>
                <button class="btn" data-toggle-layer="${layer.id}" style="padding:2px 6px;font-size:max(11px, calc(10px * var(--q-fs, 1)));">
                  ${layer.visible ? 'Hide' : 'Show'}
                </button>
              </div>`
              )
              .join('')}
          </div>
        </div>

        <div class="inspector-section">
          <h4>Lasso Selection</h4>
          <div style="font-size:12px;color:var(--ink-secondary);margin-bottom:8px;">
            Selected strokes: <strong>${state.selectedStrokeIds.size}</strong>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn" id="btn-lasso-copy" title="Copy the selected strokes as an SVG image">Copy SVG</button>
            <button class="btn" id="btn-lasso-ocr" title="Run local text OCR (Tesseract, tuned for printed text) on the lasso selection and add the result to the page transcript. Neat block letters work best; cursive handwriting is often misread.">Text OCR</button>
            <button class="btn" id="btn-lasso-note" title="Send the selection (image + recognised text) to Notes">→ Note</button>
            <button class="btn" id="btn-lasso-nudge">Nudge +24px</button>
            <button class="btn" id="btn-lasso-delete">Delete Selected</button>
          </div>
        </div>

        <div class="inspector-section" style="margin-top:auto;">
          <h4>Live Stylus Telemetry</h4>
          <div id="stylus-telemetry-box" style="font-family:var(--font-mono);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--ink-muted);line-height:1.6;">
            Page: #${state.activeInkPage + 1}<br/>
            Cadence: ${Math.round(state.stylusTelemetry.estimated_hz)} Hz<br/>
            Avg Pressure: ${state.stylusTelemetry.avg_pressure.toFixed(2)}<br/>
            Max Tilt: ${Math.round(state.stylusTelemetry.max_tilt_deg)}°<br/>
            Palm Rejections: ${state.stylusTelemetry.palm_rejections}
          </div>
        </div>
      </aside>
    </div>

    <div class="ink-audio-bar">
      <button class="btn ${state.isRecordingAudio ? 'active-toggle' : ''}" id="btn-toggle-record">
        ${state.isRecordingAudio ? '<span class="rec-dot"></span> Stop &amp; Save Lecture' : '● Record Lecture'}
      </button>
      <input id="audio-scrub" type="range" min="0" max="${state.audioDurationMs}" step="100" value="${Math.min(state.audioPlayheadMs, state.audioDurationMs)}" style="flex:1;" />
      <span style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));" id="audio-time-label">${(state.audioPlayheadMs / 1000).toFixed(1)}s / ${(state.audioDurationMs / 1000).toFixed(1)}s</span>
      ${
        state.recordedAudioUrl
          ? `<audio id="ink-lecture-audio" controls src="${escapeHtml(safeUrl(state.recordedAudioUrl, true))}" style="height:26px;"></audio>`
          : `<span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);">Scrub or record audio synced to ink strokes</span>`
      }
    </div>
  `;

  document.getElementById('btn-ink-pen-only')?.addEventListener('click', () => {
    state.inkPenOnly = !state.inkPenOnly;
    setToast(
      state.inkPenOnly
        ? 'Pen-Only Palm Rejection ON — only Stylus writes; fingers pan safely'
        : 'Pen + Touch drawing enabled for touchscreen computers'
    );
    shell.renderWorkspace();
  });

  document.getElementById('btn-save-ink-transcript')?.addEventListener('click', async () => {
    const tr = (document.getElementById('input-ink-transcript') as HTMLTextAreaElement | null)?.value.trim() || '';
    state.inkPageTranscript = tr;
    if (!tr) return;
    if (isTauriRuntime()) {
      const saved = await desktopStep(
        'upsert_ink_page_transcript',
        {
          libraryId: state.activeLibraryId,
          notebookId: state.activeNotebookId,
          pageIndex: state.activeInkPage,
          transcript: tr,
        },
        'save the page transcript',
        setToast
      );
      if (!saved.ok) return;
      setToast(`Saved the transcript of page ${state.activeInkPage + 1}; it is now searchable.`);
    } else {
      setToast(`Kept the transcript of page ${state.activeInkPage + 1} for this browser session.`);
    }
  });

  renderInkSearchHits();
  const allLibsBox = document.getElementById('ink-search-all-libs') as HTMLInputElement | null;
  if (allLibsBox) {
    allLibsBox.checked = state.inkSearchAllLibraries;
    allLibsBox.addEventListener('change', () => {
      state.inkSearchAllLibraries = allLibsBox.checked;
    });
  }
  const runInkSearch = async () => {
    const q = (document.getElementById('input-ink-search') as HTMLInputElement | null)?.value.trim() || '';
    state.inkSearchQuery = q;
    if (isTauriRuntime() && state.inkSearchAllLibraries) {
      state.inkSearchHits = await searchInkAllLibraries(state.libraries, q, setToast);
      const libs = new Set(state.inkSearchHits.map((h) => h.library_id)).size;
      setToast(`Found ${state.inkSearchHits.length} matching handwritten page(s) in ${libs} of ${state.libraries.length} libraries`);
      shell.renderWorkspace();
      return;
    }
    if (isTauriRuntime()) {
      const hits = await desktopStep<InkNoteHitDto[]>(
        'search_ink_notes',
        { libraryId: state.activeLibraryId, query: q },
        'search handwritten notes',
        setToast
      );
      if (!hits.ok) return;
      state.inkSearchHits = hits.value;
      setToast(`Found ${hits.value.length} matching handwritten page(s)`);
      shell.renderWorkspace();
      return;
    }
    setToast('Searching handwritten notes runs in the desktop app; this browser preview has no ink index.');
  };
  document.getElementById('btn-ink-search')?.addEventListener('click', () => void runInkSearch());
  document.getElementById('input-ink-search')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void runInkSearch();
  });
  document.querySelectorAll<HTMLButtonElement>('[data-jump-ink-nb]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const nb = btn.dataset.jumpInkNb || state.activeNotebookId;
      const pg = Number(btn.dataset.jumpInkPg || '0');
      const lib = btn.dataset.jumpInkLib;
      if (lib && lib !== state.activeLibraryId) {
        state.activeLibraryId = lib;
        if (isTauriRuntime()) await shell.hydrateFromNativeDesktop(false, lib);
        setToast(`Switched to library "${state.libraries.find((l) => l.id === lib)?.title ?? lib}"`);
      }
      void loadInkNotebookPage(nb, pg);
    });
  });

  document.getElementById('ink-notebook-select')?.addEventListener('change', (e) => {
    void loadInkNotebookPage((e.target as HTMLSelectElement).value, 0);
  });
  document.getElementById('btn-new-notebook')?.addEventListener('click', async () => {
    const title = window.prompt('New Digital Paper Notebook Title:', `Lab Notes #${state.notebooks.length + 1}`);
    if (!title || !title.trim()) return;
    let nb: InkNotebookRecord = { id: `nb-${Date.now()}`, title: title.trim(), attached_doc_id: null };
    if (isTauriRuntime()) {
      const created = await desktopStep<InkNotebookRecord>(
        'create_ink_notebook_simple',
        { libraryId: state.activeLibraryId, title: title.trim(), attachedDocId: null },
        'create the notebook',
        setToast
      );
      if (!created.ok) return;
      nb = created.value;
    }
    state.notebooks.push(nb);
    await loadInkNotebookPage(nb.id, 0);
    setToast(`Created notebook "${nb.title}"`);
  });
  document.getElementById('btn-ink-prev-page')?.addEventListener('click', () => {
    if (state.activeInkPage > 0) void loadInkNotebookPage(state.activeNotebookId, state.activeInkPage - 1);
  });
  document.getElementById('btn-ink-next-page')?.addEventListener('click', () => {
    void loadInkNotebookPage(state.activeNotebookId, state.activeInkPage + 1);
  });

  document.getElementById('btn-ink-undo')?.addEventListener('click', () => {
    const prev = state.inkUndoStack.pop();
    if (!prev) return;
    state.inkRedoStack.push(structuredClone(state.inkStrokes));
    state.inkStrokes = prev;
    drawInkCanvas();
  });
  document.getElementById('btn-ink-redo')?.addEventListener('click', () => {
    const next = state.inkRedoStack.pop();
    if (!next) return;
    state.inkUndoStack.push(structuredClone(state.inkStrokes));
    state.inkStrokes = next;
    drawInkCanvas();
  });

  container.querySelectorAll<HTMLButtonElement>('[data-ink-tool]').forEach((b) => {
    b.addEventListener('click', () => {
      state.inkTool = b.dataset.inkTool as AppState['inkTool'];
      if (state.inkTool !== 'lasso') activeLassoPolygon = [];
      shell.renderWorkspace();
    });
  });
  document.getElementById('ink-color')?.addEventListener('input', (e) => {
    state.inkColor = (e.target as HTMLInputElement).value;
  });
  document.getElementById('ink-width-slider')?.addEventListener('input', (e) => {
    state.inkWidth = Number((e.target as HTMLInputElement).value);
  });
  document.getElementById('ink-template')?.addEventListener('change', (e) => {
    state.inkTemplate = (e.target as HTMLSelectElement).value as AppState['inkTemplate'];
    drawInkCanvas();
  });
  document.getElementById('ink-paper-mode')?.addEventListener('change', (e) => {
    state.paperMode = (e.target as HTMLSelectElement).value as PaperModeType;
    drawInkCanvas();
  });
  document.getElementById('btn-snap')?.addEventListener('click', () => {
    state.snapToShape = !state.snapToShape;
    setToast(state.snapToShape ? 'Deterministic Snap-to-Shape ON' : 'Freehand vector mode');
    shell.renderWorkspace();
  });
  document.getElementById('btn-smart-inv')?.addEventListener('click', () => {
    state.smartDarkInvert = !state.smartDarkInvert;
    drawInkCanvas();
    shell.renderWorkspace();
  });
  document.getElementById('btn-clear-ink')?.addEventListener('click', () => {
    pushInkUndoSnapshot();
    for (const s of state.inkStrokes) {
      void invokeDesktopReporting('delete_ink_stroke', { strokeId: s.id }, setToast);
    }
    state.inkStrokes = [];
    state.selectedStrokeIds.clear();
    drawInkCanvas();
  });
  document.getElementById('btn-export-svg')?.addEventListener('click', async () => {
    const svg = exportInkStrokesSvg(state.inkStrokes);
    await copyTextReporting(svg, `Copied ${state.inkStrokes.length} vector strokes as SVG (${svg.length} bytes)`, setToast);
  });
  document.getElementById('btn-export-ink-pdf')?.addEventListener('click', async () => {
    if (isTauriRuntime()) {
      const outPath = await pickNativeSavePath({
        title: 'Export Vector Ink Notebook as PDF',
        defaultPath: 'research-notebook.pdf',
        extensions: ['pdf'],
      });
      if (!outPath) return;
      const bytes = await desktopStep<number>(
        'export_ink_notebook_pdf_file',
        { notebookId: state.activeNotebookId, title: 'Folio Studio Digital Paper', outputPath: outPath },
        'export the ink PDF',
        setToast
      );
      if (!bytes.ok) return;
      setToast(`Exported the ink notebook as a PDF (${bytes.value} bytes) to ${outPath}`);
    } else {
      const svg = exportInkStrokesSvg(state.inkStrokes);
      triggerBrowserDownload('folio-ink-notebook.svg', new TextEncoder().encode(svg), 'image/svg+xml');
      setToast('Downloaded vector ink sheet (.svg in preview · native PDF in Tauri Desktop)');
    }
  });

  document.getElementById('btn-toggle-record')?.addEventListener('click', async () => {
    if (state.isRecordingAudio && mediaRecorder) {
      mediaRecorder.stop();
      state.isRecordingAudio = false;
      if (recordingTickTimer !== null) {
        window.clearInterval(recordingTickTimer);
        recordingTickTimer = null;
      }
      shell.renderWorkspace();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setToast('Microphone MediaRecorder unavailable in this WebView context');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunks = [];
      mediaRecorder = new MediaRecorder(stream);
      recordingStartPerf = performance.now();
      state.isRecordingAudio = true;
      state.audioPlayheadMs = 0;

      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunks.push(ev.data);
      };
      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunks, { type: 'audio/webm' });
        const durationMs = Math.max(1000, Math.round(performance.now() - recordingStartPerf));
        state.audioDurationMs = Math.max(state.audioDurationMs, durationMs);
        state.audioPlayheadMs = durationMs;

        if (isTauriRuntime()) {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const saved = await desktopStep<AudioRecordingItem>(
            'save_audio_recording_bytes',
            { libraryId: state.activeLibraryId, ext: 'webm', bytesBase64: bytesToBase64(bytes), durationMs },
            'save the recording to the library (it is still playable in this window)',
            setToast
          );
          if (saved.ok) {
            state.audioRecordings.unshift(saved.value);
            state.recordedAudioUrl = studioCasUrl(saved.value.blob_blake3, 'webm');
            setToast(`Saved a ${(durationMs / 1000).toFixed(1)} s recording to the library.`);
            shell.renderWorkspace();
            return;
          }
        }
        state.recordedAudioUrl = URL.createObjectURL(blob);
        setToast(`Captured ${(durationMs / 1000).toFixed(1)}s lecture audio synced with strokes`);
        shell.renderWorkspace();
      };

      mediaRecorder.start(250);
      recordingTickTimer = window.setInterval(() => {
        const elapsed = Math.round(performance.now() - recordingStartPerf);
        state.audioPlayheadMs = elapsed;
        state.audioDurationMs = Math.max(state.audioDurationMs, elapsed + 1000);
        const lbl = document.getElementById('audio-time-label');
        if (lbl) lbl.textContent = `${(elapsed / 1000).toFixed(1)}s REC`;
      }, 200);
      setToast('Recording microphone audio synced to handwritten stroke timestamps...');
      shell.renderWorkspace();
    } catch (err) {
      setToast(`Microphone permission denied or unavailable: ${String(err)}`);
    }
  });

  const lectureAudio = document.getElementById('ink-lecture-audio') as HTMLAudioElement | null;
  lectureAudio?.addEventListener('timeupdate', () => {
    state.audioPlayheadMs = Math.round(lectureAudio.currentTime * 1000);
    const scrubEl = document.getElementById('audio-scrub') as HTMLInputElement | null;
    if (scrubEl) scrubEl.value = String(state.audioPlayheadMs);
    const lbl = document.getElementById('audio-time-label');
    if (lbl) {
      lbl.textContent = `${(state.audioPlayheadMs / 1000).toFixed(1)}s / ${(state.audioDurationMs / 1000).toFixed(1)}s`;
    }
    drawInkCanvas();
  });

  document.getElementById('btn-add-layer')?.addEventListener('click', () => {
    const id = `layer-${Date.now()}`;
    state.inkLayers.push({
      id,
      name: `Layer ${state.inkLayers.length + 1}`,
      visible: true,
      locked: false,
    });
    state.activeLayerId = id;
    shell.renderWorkspace();
  });
  container.querySelectorAll<HTMLElement>('[data-select-layer]').forEach((row) => {
    row.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).dataset.toggleLayer) return;
      state.activeLayerId = row.dataset.selectLayer!;
      shell.renderWorkspace();
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-toggle-layer]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const layer = state.inkLayers.find((l) => l.id === btn.dataset.toggleLayer);
      if (layer) layer.visible = !layer.visible;
      shell.renderWorkspace();
    });
  });

  const selectedStrokes = () => state.inkStrokes.filter((st) => state.selectedStrokeIds.has(st.id));
  const lassoSource = () =>
    `${state.notebooks.find((n) => n.id === state.activeNotebookId)?.title ?? 'Ink notebook'} p.${state.activeInkPage + 1}`;
  document.getElementById('btn-lasso-copy')?.addEventListener('click', () => void copySelectionSvg(selectedStrokes(), setToast));
  document.getElementById('btn-lasso-ocr')?.addEventListener('click', async () => {
    const text = await recognizeSelection(selectedStrokes(), setToast);
    if (!text) return;
    const ta = document.getElementById('input-ink-transcript') as HTMLTextAreaElement | null;
    state.inkPageTranscript = [state.inkPageTranscript.trim(), text].filter(Boolean).join('\n');
    if (ta) {
      ta.value = state.inkPageTranscript;
      ta.focus();
    }
  });
  document.getElementById('btn-lasso-note')?.addEventListener('click', async () => {
    const strokes = selectedStrokes();
    if (strokes.length === 0) return setToast('Lasso some strokes first.');
    const text = await recognizeSelection(strokes, setToast);
    const md = selectionNoteMarkdown(strokes, lassoSource(), text);
    state.noteMarkdown += `\n\n${md}`;
    scheduleNoteSave();
    shell.appendQuickCaptureToVaultLazy(md, 'fleeting_note');
    setToast(`Sent ${strokes.length} stroke(s) to Notes${text ? ' with recognised text' : ''}`);
  });
  document.getElementById('btn-lasso-nudge')?.addEventListener('click', () => {
    if (state.selectedStrokeIds.size === 0) return;
    pushInkUndoSnapshot();
    for (const s of state.inkStrokes) {
      if (state.selectedStrokeIds.has(s.id)) {
        for (const p of s.points) {
          p.x += 24;
          p.y += 12;
        }
      }
    }
    setToast(`Translated ${state.selectedStrokeIds.size} selected strokes`);
    drawInkCanvas();
  });
  document.getElementById('btn-lasso-delete')?.addEventListener('click', () => {
    if (state.selectedStrokeIds.size === 0) return;
    pushInkUndoSnapshot();
    for (const sid of state.selectedStrokeIds) {
      void invokeDesktopReporting('delete_ink_stroke', { strokeId: sid }, setToast);
    }
    state.inkStrokes = state.inkStrokes.filter((s) => !state.selectedStrokeIds.has(s.id));
    state.selectedStrokeIds.clear();
    shell.renderWorkspace();
  });

  const scrub = document.getElementById('audio-scrub') as HTMLInputElement | null;
  scrub?.addEventListener('input', () => {
    state.audioPlayheadMs = Number(scrub.value);
    if (lectureAudio && Number.isFinite(lectureAudio.duration)) {
      lectureAudio.currentTime = Math.min(lectureAudio.duration, state.audioPlayheadMs / 1000);
    }
    const lbl = document.getElementById('audio-time-label');
    if (lbl) {
      lbl.textContent = `${(state.audioPlayheadMs / 1000).toFixed(1)}s / ${(state.audioDurationMs / 1000).toFixed(1)}s`;
    }
    drawInkCanvas();
  });

  setupInkPointerHandlers();
  drawInkCanvas();
}

function setupInkPointerHandlers() {
  const canvas = document.getElementById('ink-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;

  let activeStroke: InkStrokeItem | null = null;
  let draggingSelection = false;
  let lastDragPt: { x: number; y: number } | null = null;
  let startTime = 0;
  let palmCount = 0;

  const toLocal = (ev: PointerEvent): InkSample => {
    const r = canvas.getBoundingClientRect();
    return {
      x: ev.clientX - r.left,
      y: ev.clientY - r.top,
      pressure: ev.pressure > 0 ? ev.pressure : 0.55,
      tilt_x: ev.tiltX ?? 0,
      tilt_y: ev.tiltY ?? 0,
      dt_ms: Math.max(0, Math.round(performance.now() - startTime)),
    };
  };

  canvas.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'touch' && (state.inkPenOnly || ev.width > 34 || ev.height > 34)) {
      palmCount += 1;
      state.stylusTelemetry.palm_rejections += 1;
      return;
    }
    canvas.setPointerCapture(ev.pointerId);
    const pt = toLocal(ev);

    if (state.inkTool === 'eraser') {
      const removed = state.inkStrokes.filter((s) =>
        s.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) < 16)
      );
      if (removed.length > 0) {
        pushInkUndoSnapshot();
        for (const rem of removed) {
          void invokeDesktopReporting('delete_ink_stroke', { strokeId: rem.id }, setToast);
        }
        state.inkStrokes = state.inkStrokes.filter((s) => !removed.includes(s));
        drawInkCanvas();
      }
      return;
    }

    if (state.inkTool === 'lasso') {
      const hitSelected = state.inkStrokes.some(
        (s) =>
          state.selectedStrokeIds.has(s.id) &&
          s.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) < 22)
      );
      if (hitSelected) {
        draggingSelection = true;
        lastDragPt = { x: pt.x, y: pt.y };
        return;
      }
      state.selectedStrokeIds.clear();
      activeLassoPolygon = [{ x: pt.x, y: pt.y }];
      drawInkCanvas();
      return;
    }

    pushInkUndoSnapshot();
    startTime = performance.now();
    activeStroke = {
      id: `stk-${Date.now()}`,
      layerId: state.activeLayerId,
      tool: state.inkTool,
      color: state.inkTool === 'highlighter' ? '#eab308' : state.inkColor,
      width: state.inkTool === 'highlighter' ? Math.max(14, state.inkWidth * 3) : state.inkWidth,
      points: [pt],
      audioOffsetMs: state.audioPlayheadMs,
    };
    state.inkStrokes.push(activeStroke);
    drawInkCanvas();
  });

  canvas.addEventListener('pointermove', (ev) => {
    const pt = toLocal(ev);
    if (draggingSelection && lastDragPt) {
      const dx = pt.x - lastDragPt.x;
      const dy = pt.y - lastDragPt.y;
      lastDragPt = { x: pt.x, y: pt.y };
      for (const s of state.inkStrokes) {
        if (state.selectedStrokeIds.has(s.id)) {
          for (const p of s.points) {
            p.x += dx;
            p.y += dy;
          }
        }
      }
      drawInkCanvas();
      return;
    }
    if (state.inkTool === 'lasso' && activeLassoPolygon.length > 0) {
      activeLassoPolygon.push({ x: pt.x, y: pt.y });
      drawInkCanvas();
      return;
    }
    if (!activeStroke) return;
    const coalesced = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [ev];
    for (const c of coalesced) {
      activeStroke.points.push(toLocal(c));
    }
    drawInkCanvas();
  });

  canvas.addEventListener('pointerup', async () => {
    if (draggingSelection) {
      draggingSelection = false;
      lastDragPt = null;
      return;
    }
    if (state.inkTool === 'lasso' && activeLassoPolygon.length > 3) {
      const poly = activeLassoPolygon;
      activeLassoPolygon = [];
      state.selectedStrokeIds.clear();
      for (const s of state.inkStrokes) {
        if (s.points.some((p) => pointInPolygon(p, poly))) {
          state.selectedStrokeIds.add(s.id);
        }
      }
      setToast(`Lasso selected ${state.selectedStrokeIds.size} stroke(s) — drag inside selection to move`);
      shell.renderWorkspace();
      return;
    }
    if (!activeStroke) return;
    const finished = activeStroke;
    activeStroke = null;

    if (state.snapToShape && finished.points.length >= 6) {
      const snapped = snapFreehandStroke(finished.points);
      if (snapped) {
        finished.tool = 'shape';
        finished.points = snapped.points;
        finished.snappedLabel = snapped.label;
        setToast(`Snapped stroke to ${snapped.label}`);
      }
    }
    drawInkCanvas();

    const saved = await invokeDesktopReporting<{ id: string }>('save_ink_stroke_points', {
      libraryId: state.activeLibraryId,
      notebookId: state.activeNotebookId,
      pageIndex: state.activeInkPage,
      layerId: finished.layerId ?? 'layer-base',
      tool: finished.tool,
      colorArgb: hexToArgb(finished.color),
      baseWidth: finished.width,
      audioOffsetMs: finished.audioOffsetMs,
      points: finished.points,
    }, setToast);
    if (saved?.id) finished.id = saved.id;

    const baseUs = Math.round(performance.now() * 1000);
    const snap = await invokeDesktopReporting<StylusTelemetrySnapshot>('push_stylus_batch', {
      samples: finished.points.map((p) => ({
        x: p.x,
        y: p.y,
        pressure: p.pressure,
        tilt_x: p.tilt_x,
        tilt_y: p.tilt_y,
        timestamp_us: baseUs + p.dt_ms * 1000,
        is_predicted: false,
      })),
      palmRejections: palmCount,
    }, setToast);
    palmCount = 0;
    if (snap) {
      state.stylusTelemetry = snap;
      const box = document.getElementById('stylus-telemetry-box');
      if (box) {
        box.innerHTML = `Page: #${state.activeInkPage + 1}<br/>Cadence: ${Math.round(snap.estimated_hz)} Hz<br/>Avg Pressure: ${snap.avg_pressure.toFixed(2)}<br/>Max Tilt: ${Math.round(snap.max_tilt_deg)}°<br/>Palm Rejections: ${snap.palm_rejections}`;
      }
    }
  });
}

function drawInkCanvas() {
  const canvas = document.getElementById('ink-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;
  renderInkCanvasSurface(canvas, {
    strokes: state.inkStrokes,
    layers: state.inkLayers,
    selectedStrokeIds: state.selectedStrokeIds,
    lassoPolygon: activeLassoPolygon,
    template: state.inkTemplate,
    paperMode: state.paperMode,
    theme: state.theme === 'dark' ? 'dark' : 'light',
    smartDarkInvert: state.smartDarkInvert,
    audioPlayheadMs: state.audioPlayheadMs,
  });
}
