// Notes view (CodeMirror editor, backlinks, preview) and the Brainstorm canvas tab.
import { escapeHtml, getSelectedDoc, setToast, state } from './app_state';
import { shell } from './app_shell';
import {
  desktopStep,
  invokeDesktop,
  invokeDesktopReporting,
  isTauriRuntime,
  pickNativeFiles,
  pickNativeSavePath,
  triggerBrowserDownload,
} from './bridge';
import type { GraphEdgeDto, NoteRecord } from './bridge';
import { mountNoteEditor, renderMarkdownWithKatex } from './editor';
import type { NoteEditorHandle } from './editor';
import { renderQiqqaBrainstormView } from './qiqqa_discovery_modules';
import { openAnnotationReportOptionsModal } from './qiqqa_incite_sniffer_config';

let activeNoteEditor: NoteEditorHandle | null = null;
let noteSaveTimer: number | null = null;
// ============================================================================
// Multi-Note Zettelkasten & Bidirectional Knowledge Graph
// ============================================================================

export async function refreshNoteBacklinks() {
  if (!isTauriRuntime()) return;
  const target = state.activeNoteTitle || state.activeNoteId || '';
  if (!target) return;
  const edges = await invokeDesktop<GraphEdgeDto[]>('list_entity_backlinks', {
    entityId: target,
  });
  state.incomingBacklinks = edges ?? [];
  if (state.tab === 'notes') {
    const strip = document.getElementById('incoming-backlinks-strip');
    if (strip) {
      strip.innerHTML =
        state.incomingBacklinks.length === 0
          ? '<span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);">No incoming graph backlinks to this note title yet.</span>'
          : state.incomingBacklinks
              .map(
                (e) =>
                  `<span class="tag-pill">${escapeHtml(e.src_kind)}:${escapeHtml(e.src_id.slice(0, 12))} (${escapeHtml(e.relation)})</span>`
              )
              .join('');
    }
  }
}

export function scheduleNoteSave() {
  const current = state.notesList.find((n) => n.id === state.activeNoteId);
  if (current) {
    current.title = state.activeNoteTitle;
    current.markdown_cache = state.noteMarkdown;
  }
  if (!isTauriRuntime()) return;
  if (noteSaveTimer !== null) window.clearTimeout(noteSaveTimer);
  noteSaveTimer = window.setTimeout(async () => {
    const saved = await invokeDesktopReporting<NoteRecord>('save_note_markdown', {
      noteId: state.activeNoteId?.startsWith('seed-') ? null : state.activeNoteId,
      libraryId: state.activeLibraryId,
      title: state.activeNoteTitle || 'Untitled Note',
      markdown: state.noteMarkdown,
    }, setToast);
    if (saved?.id) {
      if (current) current.id = saved.id;
      state.activeNoteId = saved.id;
    }
  }, 600);
}

export function renderNotesView(container: HTMLElement) {
  const selDoc = getSelectedDoc();
  container.innerHTML = `
    <div class="workspace-header">
      <div style="display:flex;align-items:center;gap:10px;flex:1;">
        <input id="note-title-input" class="enrich-input" style="max-width:340px;font-family:var(--font-serif);font-size:15px;font-weight:600;" value="${escapeHtml(state.activeNoteTitle)}" placeholder="Note title..." />
        <span class="workspace-subtitle">CodeMirror 6 · [[Wikilinks]] · KaTeX · SQLite Backlinks</span>
      </div>
      <div class="toolbar">
        <button class="btn" id="btn-new-note">+ New Note</button>
        ${selDoc ? `<button class="btn" id="btn-insert-cite">Insert [[${escapeHtml(selDoc.citekey)}]]</button>` : ''}
        <button class="btn" id="btn-insert-math">Insert $$LaTeX$$</button>
        <button class="btn btn-primary" id="btn-note-to-typst">Send to Manuscript</button>
      </div>
    </div>

    <div class="notes-studio-grid">
      <aside class="notes-list-pane">
        <div class="inspector-section" style="padding:10px;">
          <h4 style="margin:0;">Vault Notes (${state.notesList.length})</h4>
        </div>
        ${state.notesList
          .map(
            (n) => `
          <div class="note-list-item ${n.id === state.activeNoteId ? 'active' : ''}" data-select-note="${escapeHtml(n.id)}">
            <div>${escapeHtml(n.title || 'Untitled Note')}</div>
            <div style="font-family:var(--font-mono);font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--ink-muted);margin-top:2px;">
              ${n.markdown_cache.split(/\s+/).filter(Boolean).length} words
            </div>
          </div>`
          )
          .join('')}
      </aside>
      <div class="pane">
        <div id="cm-note-mount" class="cm-mount"></div>
      </div>
      <div class="pane" style="background:var(--paper-bg);">
        <div class="note-preview" id="note-katex-preview"></div>
        <div class="inspector-section" style="background:var(--bg-surface);margin-top:auto;">
          <h4 id="backlink-heading">Outgoing [[Wikilinks]]</h4>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;" id="note-backlinks-strip"></div>
          <h4>Incoming SQLite Graph Backlinks</h4>
          <div style="display:flex;flex-wrap:wrap;gap:6px;" id="incoming-backlinks-strip">
            <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);">Querying bidirectional graph_edges...</span>
          </div>
        </div>
      </div>
    </div>
  `;

  const updatePreview = (md: string) => {
    const previewEl = document.getElementById('note-katex-preview');
    if (previewEl) {
      previewEl.innerHTML = renderMarkdownWithKatex(md);
      previewEl.querySelectorAll<HTMLElement>('[data-wikilink]').forEach((chip) => {
        chip.addEventListener('click', () => {
          const key = chip.dataset.wikilink!;
          const doc = state.docs.find((d) => d.citekey === key);
          if (doc) shell.openDocInReader(doc.id);
          else {
            const linkedNote = state.notesList.find(
              (n) => n.title.toLowerCase() === key.toLowerCase()
            );
            if (linkedNote) {
              state.activeNoteId = linkedNote.id;
              state.activeNoteTitle = linkedNote.title;
              state.noteMarkdown = linkedNote.markdown_cache;
              shell.renderWorkspace();
            } else {
              setToast(`Linked concept node: [[${key}]]`);
            }
          }
        });
      });
    }

    const uniqueLinks = Array.from(
      new Set(Array.from(md.matchAll(/\[\[([^\]]+)\]\]/g)).map((m) => m[1]))
    );
    const heading = document.getElementById('backlink-heading');
    if (heading) {
      heading.textContent = `Outgoing [[Wikilinks]] (${uniqueLinks.length} linked entities)`;
    }
    const strip = document.getElementById('note-backlinks-strip');
    if (strip) {
      strip.innerHTML = uniqueLinks
        .map((l) => {
          const match = state.docs.find((d) => d.citekey === l);
          return `<span class="tag-pill" style="cursor:pointer;" data-jump-cite="${escapeHtml(l)}">${escapeHtml(l)}${match ? ` · ${escapeHtml(match.venue)}` : ''}</span>`;
        })
        .join('');
      strip.querySelectorAll<HTMLElement>('[data-jump-cite]').forEach((el) => {
        el.addEventListener('click', () => {
          const doc = state.docs.find((d) => d.citekey === el.dataset.jumpCite);
          if (doc) shell.openDocInReader(doc.id);
        });
      });
    }
  };

  const cmHost = document.getElementById('cm-note-mount');
  if (cmHost) {
    activeNoteEditor = mountNoteEditor(cmHost, state.noteMarkdown, state.docs, (nextMd) => {
      state.noteMarkdown = nextMd;
      updatePreview(nextMd);
      scheduleNoteSave();
    });
  }
  updatePreview(state.noteMarkdown);
  void refreshNoteBacklinks();

  document.getElementById('note-title-input')?.addEventListener('input', (e) => {
    state.activeNoteTitle = (e.target as HTMLInputElement).value;
    scheduleNoteSave();
  });

  document.getElementById('btn-new-note')?.addEventListener('click', () => {
    const title = window.prompt('New Note Title:', `Reading Note #${state.notesList.length + 1}`);
    if (!title || !title.trim()) return;
    const id = `note-${Date.now()}`;
    const md = `# ${title.trim()}\n\n- Linked to [[${selDoc?.citekey ?? 'research'}]]\n`;
    state.notesList.unshift({ id, title: title.trim(), markdown_cache: md });
    state.activeNoteId = id;
    state.activeNoteTitle = title.trim();
    state.noteMarkdown = md;
    scheduleNoteSave();
    shell.renderApp();
  });

  container.querySelectorAll<HTMLElement>('[data-select-note]').forEach((item) => {
    item.addEventListener('click', () => {
      const n = state.notesList.find((x) => x.id === item.dataset.selectNote);
      if (!n) return;
      state.activeNoteId = n.id;
      state.activeNoteTitle = n.title;
      state.noteMarkdown = n.markdown_cache;
      shell.renderWorkspace();
    });
  });

  document.getElementById('btn-insert-cite')?.addEventListener('click', () => {
    if (!selDoc) return;
    const snippet = `\n- Reference linked to [[${selDoc.citekey}]]`;
    if (activeNoteEditor) activeNoteEditor.insertText(snippet);
  });

  document.getElementById('btn-insert-math')?.addEventListener('click', () => {
    const snippet = `\n$$\nR(t, S) = \\left(1 + \\frac{t}{9S}\\right)^{-1}\n$$\n`;
    if (activeNoteEditor) activeNoteEditor.insertText(snippet);
  });

  document.getElementById('btn-note-to-typst')?.addEventListener('click', () => {
    state.manuscriptBody += `\n\n= ${state.activeNoteTitle}\n${state.noteMarkdown.replace(/\[\[([^\]]+)\]\]/g, '@$1')}`;
    setToast('Appended note citations into manuscript');
    shell.openToolMdiTab('publish');
  });
}

// ============================================================================
// Classic Qiqqa Brainstorm (`Qiqqa/Brainstorm/SceneRenderingControl.xaml`)
// ============================================================================

export async function persistCanvasToVault() {
  if (!isTauriRuntime()) return;
  const saved = await invokeDesktopReporting<{ id: string }>('save_canvas_json', {
    canvasId: state.activeCanvasId,
    libraryId: state.activeLibraryId,
    title: 'Research Brainstorm Board',
    jsoncanvasStr: JSON.stringify({ nodes: state.canvasNodes, edges: state.canvasEdges }),
  }, setToast);
  if (saved?.id) state.activeCanvasId = saved.id;
}

export function renderBrainstormTabView(container: HTMLElement) {
  renderQiqqaBrainstormView(container, {
    bState: state.brainstormState,
    nodes: state.canvasNodes,
    edges: state.canvasEdges,
    selectedNodeId: state.canvasSelectedNodeId,
    zoom: state.canvasZoom,
    panX: state.canvasPanX,
    panY: state.canvasPanY,
    docs: state.docs,
    themes: state.liveExpedition?.themes ?? [],
    citationNet: state.liveCitationNet,
    marginNotes: state.marginNotes,
    getExtra: shell.getDocExtra,

    onRerender: () => shell.renderWorkspace(),
    onSelectNode: (id) => {
      state.canvasSelectedNodeId = id;
    },
    onViewportChange: (zoom, panX, panY) => {
      state.canvasZoom = zoom;
      state.canvasPanX = panX;
      state.canvasPanY = panY;
    },
    onMutateGraph: () => {
      void persistCanvasToVault();
    },
    onImportCanvasFile: async () => {
      if (!isTauriRuntime()) {
        setToast('Native .canvas JSON file import runs inside Tauri Desktop');
        return;
      }
      const files = await pickNativeFiles({
        title: 'Import obsidianmd/jsoncanvas (.canvas)',
        multiple: false,
        extensions: ['canvas', 'json'],
      });
      if (!files || files.length === 0) return;
      const raw = await invokeDesktopReporting<string>('read_text_file', { inputPath: files[0] }, setToast);
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.nodes)) state.canvasNodes = parsed.nodes;
        if (Array.isArray(parsed.edges)) state.canvasEdges = parsed.edges;
        void persistCanvasToVault();
        setToast(
          `Imported ${state.canvasNodes.length} nodes & ${state.canvasEdges.length} edges from ${files[0]}`
        );
        shell.renderWorkspace();
      } catch {
        setToast('Invalid .canvas JSON file');
      }
    },
    onSaveCanvasFile: async () => {
      const payload = JSON.stringify(
        { nodes: state.canvasNodes, edges: state.canvasEdges },
        null,
        2
      );
      if (isTauriRuntime()) {
        const outPath = await pickNativeSavePath({
          title: 'Save Brainstorm JSONCanvas 1.0 (.canvas)',
          defaultPath: 'research-brainstorm.canvas',
          extensions: ['canvas'],
        });
        if (!outPath) return;
        const wrote = await desktopStep<number>(
          'write_text_file',
          { outputPath: outPath, content: payload },
          'save the file',
          setToast
        );
        if (!wrote.ok) return;
        setToast(`Saved JSONCanvas 1.0 board -> ${outPath}`);
      } else {
        navigator.clipboard?.writeText(payload).catch(() => {});
        triggerBrowserDownload(
          'brainstorm.canvas',
          new TextEncoder().encode(payload),
          'application/json'
        );
        setToast(`Exported obsidianmd/jsoncanvas 1.0 (${state.canvasNodes.length} nodes)`);
      }
    },
    onOpenDocTab: (docId, page) => shell.openDocInReader(docId, page),
    onMutateDoc: (doc, addTags) => void shell.persistDocMutation(doc, addTags),
    onOpenSniffer: (doc) => shell.openSnifferForDoc(doc),
    onAutoFindBibtex: (doc) => void shell.handleEnrichDoi(doc),
    onOpenAnnotationReport: (doc) =>
      openAnnotationReportOptionsModal([doc], (filtered, cfg) => {
        state.annReportDocs = filtered;
        state.annReportCfg = cfg;
        shell.openToolMdiTab('annreport', 'Annotation Report', 'report');
      }),
    onToast: setToast,
  });
}

/** Called before the workspace re-renders, so the old CodeMirror instance is torn down. */
export function destroyActiveNoteEditor(): void {
  if (activeNoteEditor) {
    activeNoteEditor.destroy();
    activeNoteEditor = null;
  }
}
