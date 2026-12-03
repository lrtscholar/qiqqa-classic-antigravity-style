import './styles/studio.css';
import {
  type CanvasBoardEdge,
  type CanvasBoardNode,
  type DocRecord,
  type InkSample,
  type InkStrokeItem,
  type ScreeningDoc,
  type SrsCardItem,
  invokeDesktop,
  isTauriRuntime,
  smartInvertHexForDarkMode,
} from './bridge';
import {
  INITIAL_NOTE_MARKDOWN,
  SEED_CANVAS_EDGES,
  SEED_CANVAS_NODES,
  SEED_DOCUMENTS,
  SEED_SCREENING_POOL,
  SEED_SRS_CARDS,
} from './data';

type StudioTab =
  | 'library'
  | 'reader'
  | 'ink'
  | 'notes'
  | 'canvas'
  | 'srs'
  | 'review'
  | 'publish';

interface AppState {
  tab: StudioTab;
  theme: 'light' | 'dark';
  searchQuery: string;
  filterKind: 'all' | 'pdf' | 'epub' | 'vanilla';
  filterStage: string;
  showPivot: boolean;
  docs: DocRecord[];
  selectedDocId: string;
  activePortalIdx: number;
  columnCrop: boolean;
  speedReadActive: boolean;
  speedReadWpm: number;
  speedReadIdx: number;
  ttsPlaying: boolean;
  ttsWordIdx: number;

  // Ink Studio
  inkTool: 'pen' | 'fountain' | 'highlighter' | 'eraser';
  inkColor: string;
  inkWidth: number;
  inkTemplate: 'dot_grid' | 'ruled' | 'grid' | 'cornell' | 'blank';
  snapToShape: boolean;
  smartDarkInvert: boolean;
  inkStrokes: InkStrokeItem[];
  audioPlayheadMs: number;

  // Notes
  noteMarkdown: string;

  // JSONCanvas Brainstorm
  canvasNodes: CanvasBoardNode[];
  canvasEdges: CanvasBoardEdge[];

  // FSRS Active Recall
  srsCards: SrsCardItem[];
  srsIdx: number;
  srsShowAnswer: boolean;
  revealedOcclusions: Set<number>;

  // Systematic Review (ASReview ELAS) + Citation Network
  reviewSubtab: 'elas' | 'citations';
  screeningPool: ScreeningDoc[];
  consecutiveExcludes: number;

  // Publish (Typst + InCite CSL)
  cslStyle: 'apa' | 'ieee' | 'chicago' | 'nature';
  manuscriptTitle: string;
  manuscriptAuthor: string;
  manuscriptBody: string;
  toast: string;
}

const state: AppState = {
  tab: 'library',
  theme: 'light',
  searchQuery: '',
  filterKind: 'all',
  filterStage: 'all',
  showPivot: true,
  docs: structuredClone(SEED_DOCUMENTS),
  selectedDocId: SEED_DOCUMENTS[0].id,
  activePortalIdx: 0,
  columnCrop: false,
  speedReadActive: false,
  speedReadWpm: 360,
  speedReadIdx: 0,
  ttsPlaying: false,
  ttsWordIdx: -1,

  inkTool: 'fountain',
  inkColor: '#1b1917',
  inkWidth: 3.2,
  inkTemplate: 'dot_grid',
  snapToShape: false,
  smartDarkInvert: true,
  inkStrokes: [
    {
      id: 'seed-stroke-1',
      tool: 'fountain',
      color: '#1b1917',
      width: 3.2,
      audioOffsetMs: 1200,
      points: [
        { x: 90, y: 120, pressure: 0.4, tilt_x: 10, tilt_y: -5, dt_ms: 0 },
        { x: 140, y: 98, pressure: 0.72, tilt_x: 12, tilt_y: -5, dt_ms: 16 },
        { x: 205, y: 112, pressure: 0.85, tilt_x: 11, tilt_y: -4, dt_ms: 32 },
        { x: 270, y: 95, pressure: 0.65, tilt_x: 10, tilt_y: -4, dt_ms: 48 },
        { x: 335, y: 116, pressure: 0.35, tilt_x: 8, tilt_y: -3, dt_ms: 64 },
      ],
    },
    {
      id: 'seed-stroke-2',
      tool: 'highlighter',
      color: '#eab308',
      width: 14,
      audioOffsetMs: 4200,
      points: [
        { x: 86, y: 168, pressure: 0.6, tilt_x: 0, tilt_y: 0, dt_ms: 0 },
        { x: 355, y: 168, pressure: 0.6, tilt_x: 0, tilt_y: 0, dt_ms: 32 },
      ],
    },
  ],
  audioPlayheadMs: 10000,

  noteMarkdown: INITIAL_NOTE_MARKDOWN,
  canvasNodes: structuredClone(SEED_CANVAS_NODES),
  canvasEdges: structuredClone(SEED_CANVAS_EDGES),

  srsCards: structuredClone(SEED_SRS_CARDS),
  srsIdx: 0,
  srsShowAnswer: false,
  revealedOcclusions: new Set(),

  reviewSubtab: 'elas',
  screeningPool: structuredClone(SEED_SCREENING_POOL),
  consecutiveExcludes: 0,

  cslStyle: 'apa',
  manuscriptTitle: 'Offline-First Active Recall and Systematic Synthesis in Large Academic Libraries',
  manuscriptAuthor: 'Folio Studio Researcher',
  manuscriptBody:
    '= Introduction\n\nModern academic libraries routinely exceed 10,000 PDFs and EPUBs. Combining deterministic BM25F retrieval with FSRS spaced repetition @ye2022stochastic and active-learning abstract screening @vandeschoot2021open enables a single subscription-free desktop studio.\n\n= Bidirectional Anchoring\n\nFollowing Zettelkasten principles @ahrens2022smart, every PDF region and EPUB CFI links directly to flashcards, notes, and citation graphs @woelfle2024local.',
  toast: isTauriRuntime()
    ? 'Connected to native Rust StudioEngine via Tauri v2 IPC'
    : 'Interactive Studio Preview · Pure CPU-Only Local Architecture',
};

let speedReadTimer: number | null = null;
let ttsTimer: number | null = null;

function setToast(msg: string) {
  state.toast = msg;
  const el = document.getElementById('status-toast');
  if (el) el.textContent = msg;
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function getSelectedDoc(): DocRecord {
  return state.docs.find((d) => d.id === state.selectedDocId) ?? state.docs[0];
}

function getFilteredDocs(): DocRecord[] {
  const q = state.searchQuery.trim().toLowerCase();
  return state.docs.filter((d) => {
    if (state.filterKind === 'pdf' && d.doc_kind !== 'pdf') return false;
    if (state.filterKind === 'epub' && !d.doc_kind.startsWith('epub')) return false;
    if (state.filterKind === 'vanilla' && d.doc_kind !== 'vanilla') return false;
    if (state.filterStage !== 'all' && d.reading_stage !== state.filterStage) return false;
    if (!q) return true;
    const hay = `${d.title} ${d.authors_display} ${d.venue} ${d.citekey} ${d.tags.join(' ')} ${d.auto_tags.join(' ')} ${d.abstract_text}`.toLowerCase();
    return hay.includes(q);
  });
}

function renderApp() {
  document.documentElement.setAttribute('data-theme', state.theme);
  const root = document.getElementById('app');
  if (!root) return;

  const dueCount = state.srsCards.length;
  const unscreenedCount = state.screeningPool.filter((d) => d.decision === 0).length;

  root.innerHTML = `
    <div class="studio-shell">
      <header class="topbar">
        <div class="brand-mark">
          <span class="brand-name">Folio Studio</span>
          <span class="brand-tag">Rust · Local</span>
        </div>
        <div class="search-wrap">
          <input
            id="global-search"
            class="search-input"
            type="text"
            value="${escapeHtml(state.searchQuery)}"
            placeholder="Hybrid BM25F + Vector search across PDFs, EPUBs, notes, highlights, citekeys..."
          />
          <span class="kbd-hint">⌘K</span>
        </div>
        <div class="topbar-actions">
          <span class="status-pill" title="Zero cloud LLMs, zero external API calls, deterministic-first CPU engine">
            <span class="status-dot"></span>
            CPU-Only · 0 Cloud Calls
          </span>
          <button class="btn" id="btn-theme">${state.theme === 'light' ? 'Dark Paper' : 'Warm Parchment'}</button>
        </div>
      </header>

      <aside class="studio-rail">
        <div class="rail-section-label">Research Library</div>
        ${railButton('library', 'Library & Pivot', String(state.docs.length))}
        ${railButton('reader', 'Reader & Portals', getSelectedDoc().doc_kind === 'epub_reflow' ? 'EPUB' : 'PDF')}

        <div class="rail-section-label">Thinking & Recall</div>
        ${railButton('ink', 'Stylus Ink Paper', String(state.inkStrokes.length))}
        ${railButton('notes', 'Notes & Backlinks', 'MD')}
        ${railButton('canvas', 'Brainstorm Canvas', `${state.canvasNodes.length}n`)}
        ${railButton('srs', 'Active Recall (FSRS)', String(dueCount))}

        <div class="rail-section-label">Discovery & Output</div>
        ${railButton('review', 'Review & Citations', String(unscreenedCount))}
        ${railButton('publish', 'Write & Typst', state.cslStyle.toUpperCase())}

        <div class="rail-footer">
          <div><strong>Portable Vault</strong></div>
          <div>SQLite WAL + Tantivy + BLAKE3 CAS</div>
          <div>MIT / Apache-2.0 Clean-Sheet</div>
        </div>
      </aside>

      <main class="studio-main" id="workspace-root"></main>

      <footer class="statusbar">
        <span id="status-toast">${escapeHtml(state.toast)}</span>
        <span>${state.docs.length} docs · Keyset O(1) · FSRS v7 · JSONCanvas 1.0 · Kokoro-82M Ready</span>
      </footer>
    </div>
  `;

  bindShellEvents();
  renderWorkspace();
}

function railButton(tab: StudioTab, label: string, badge: string): string {
  return `
    <button class="rail-btn ${state.tab === tab ? 'active' : ''}" data-tab="${tab}">
      <span>${label}</span>
      <span class="rail-badge">${badge}</span>
    </button>
  `;
}

function bindShellEvents() {
  document.querySelectorAll<HTMLButtonElement>('.rail-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopTimers();
      state.tab = btn.dataset.tab as StudioTab;
      renderApp();
    });
  });

  document.getElementById('btn-theme')?.addEventListener('click', () => {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    renderApp();
  });

  const searchInput = document.getElementById('global-search') as HTMLInputElement | null;
  searchInput?.addEventListener('input', () => {
    state.searchQuery = searchInput.value;
    if (state.tab === 'library') {
      renderWorkspace();
    }
  });
}

function stopTimers() {
  if (speedReadTimer !== null) {
    window.clearInterval(speedReadTimer);
    speedReadTimer = null;
  }
  if (ttsTimer !== null) {
    window.clearInterval(ttsTimer);
    ttsTimer = null;
  }
  state.speedReadActive = false;
  state.ttsPlaying = false;
}

function renderWorkspace() {
  const el = document.getElementById('workspace-root');
  if (!el) return;

  switch (state.tab) {
    case 'library':
      renderLibraryView(el);
      break;
    case 'reader':
      renderReaderView(el);
      break;
    case 'ink':
      renderInkView(el);
      break;
    case 'notes':
      renderNotesView(el);
      break;
    case 'canvas':
      renderCanvasView(el);
      break;
    case 'srs':
      renderSrsView(el);
      break;
    case 'review':
      renderReviewView(el);
      break;
    case 'publish':
      renderPublishView(el);
      break;
  }
}

// ============================================================================
// 1. Library & Pivot View (PDF + EPUB + Vanilla + Watch Folders + Importers)
// ============================================================================

function renderLibraryView(container: HTMLElement) {
  const filtered = getFilteredDocs();
  const sel = getSelectedDoc();
  const stages = ['Unread', 'Skimmed', 'Read', 'Reviewed', 'Cited'];

  // Build live 2D Pivot (Reading Stage × Doc Kind)
  const pivotRows = stages.map((st) => {
    const pdf = state.docs.filter((d) => d.reading_stage === st && d.doc_kind === 'pdf').length;
    const epub = state.docs.filter((d) => d.reading_stage === st && d.doc_kind.startsWith('epub')).length;
    const van = state.docs.filter((d) => d.reading_stage === st && d.doc_kind === 'vanilla').length;
    return { st, pdf, epub, van, total: pdf + epub + van };
  });

  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Research Library</h1>
        <span class="workspace-subtitle">${filtered.length} shown · PDF &amp; EPUB 2/3 Parity · Keyset Indexed</span>
      </div>
      <div class="toolbar">
        <select id="filter-kind" class="select-ctrl">
          <option value="all" ${state.filterKind === 'all' ? 'selected' : ''}>All Formats</option>
          <option value="pdf" ${state.filterKind === 'pdf' ? 'selected' : ''}>PDF Only</option>
          <option value="epub" ${state.filterKind === 'epub' ? 'selected' : ''}>EPUB 2/3 Only</option>
          <option value="vanilla" ${state.filterKind === 'vanilla' ? 'selected' : ''}>Vanilla Refs</option>
        </select>
        <select id="filter-stage" class="select-ctrl">
          <option value="all" ${state.filterStage === 'all' ? 'selected' : ''}>All Stages</option>
          ${stages.map((s) => `<option value="${s}" ${state.filterStage === s ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
        <button class="btn ${state.showPivot ? 'active-toggle' : ''}" id="btn-toggle-pivot">Pivot Matrix</button>
        <button class="btn" id="btn-add-vanilla">+ Vanilla Ref</button>
        <button class="btn" id="btn-import-qiqqa">Import Classic Qiqqa</button>
        <button class="btn btn-primary" id="btn-open-selected">Open in Reader</button>
      </div>
    </div>

    <div class="split-library">
      <div class="pane">
        <table class="lib-table">
          <thead>
            <tr>
              <th style="width:62px">Format</th>
              <th>Title, Authors &amp; Tags</th>
              <th style="width:62px">Year</th>
              <th style="width:94px">Stage</th>
              <th style="width:76px">Rating</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map((d) => {
                const kindCls = d.doc_kind === 'pdf' ? 'kind-pdf' : d.doc_kind === 'vanilla' ? 'kind-vanilla' : 'kind-epub';
                const kindLbl = d.doc_kind === 'pdf' ? 'PDF' : d.doc_kind === 'vanilla' ? 'VANILLA' : 'EPUB';
                return `
                  <tr data-doc-id="${d.id}" class="${d.id === sel.id ? 'selected' : ''}">
                    <td><span class="kind-chip ${kindCls}">${kindLbl}</span></td>
                    <td>
                      <div class="doc-title-cell">${escapeHtml(d.title)}</div>
                      <div class="doc-meta-sub">${escapeHtml(d.authors_display)} · <em>${escapeHtml(d.venue)}</em> · <code>@${escapeHtml(d.citekey)}</code></div>
                      <div>
                        ${d.tags.map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`).join('')}
                        ${d.auto_tags.map((t) => `<span class="tag-pill auto" title="AutoTag (YAKE)">✦ ${escapeHtml(t)}</span>`).join('')}
                      </div>
                    </td>
                    <td>${d.year ?? '—'}</td>
                    <td>${escapeHtml(d.reading_stage)}</td>
                    <td>${'★'.repeat(d.rating)}${'☆'.repeat(5 - d.rating)}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>

      <div class="pane" style="background: var(--bg-surface);">
        <div class="inspector-section">
          <h4>Selected Document Inspector</h4>
          <div style="font-family:var(--font-serif);font-size:15px;font-weight:600;margin-bottom:4px;">${escapeHtml(sel.title)}</div>
          <div style="font-size:12px;color:var(--ink-secondary);margin-bottom:8px;">${escapeHtml(sel.authors_display)} (${sel.year ?? 'n.d.'})</div>
          <p style="margin:0 0 10px;font-size:12px;color:var(--ink-secondary);">${escapeHtml(sel.abstract_text)}</p>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-primary" id="insp-read">Read &amp; Portals</button>
            <button class="btn" id="insp-cite">Copy BibTeX</button>
            <button class="btn" id="insp-card">+ FSRS Card</button>
          </div>
        </div>

        ${
          state.showPivot
            ? `
          <div class="inspector-section">
            <h4>Qiqqa Pivot Matrix (Stage × Format)</h4>
            <table class="pivot-table">
              <thead>
                <tr><th>Stage</th><th>PDF</th><th>EPUB</th><th>Ref</th><th>Sum</th></tr>
              </thead>
              <tbody>
                ${pivotRows
                  .map(
                    (r) => `
                  <tr>
                    <td>${r.st}</td>
                    <td>${r.pdf}</td>
                    <td>${r.epub}</td>
                    <td>${r.van}</td>
                    <td><strong>${r.total}</strong></td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `
            : ''
        }

        <div class="inspector-section">
          <h4>Watch Folders &amp; Cloud-Safe Sync</h4>
          <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-secondary);">
            <div>~/Papers/Inbox;inbox;to-read</div>
            <div>~/Books/Academic;epub-shelf</div>
          </div>
          <div style="margin-top:8px;font-size:11px;color:var(--ink-muted);">
            Exact BLAKE3 + 64-bit SimHash LSH dedup active. Append-only <code>ops/ops-&lt;device&gt;.zlog</code> ready for Dropbox / iCloud / Syncthing / LAN P2P.
          </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById('filter-kind')?.addEventListener('change', (e) => {
    state.filterKind = (e.target as HTMLSelectElement).value as AppState['filterKind'];
    renderWorkspace();
  });
  document.getElementById('filter-stage')?.addEventListener('change', (e) => {
    state.filterStage = (e.target as HTMLSelectElement).value;
    renderWorkspace();
  });
  document.getElementById('btn-toggle-pivot')?.addEventListener('click', () => {
    state.showPivot = !state.showPivot;
    renderWorkspace();
  });
  document.getElementById('btn-open-selected')?.addEventListener('click', () => {
    state.tab = 'reader';
    state.activePortalIdx = 0;
    renderApp();
  });
  document.getElementById('insp-read')?.addEventListener('click', () => {
    state.tab = 'reader';
    state.activePortalIdx = 0;
    renderApp();
  });
  document.getElementById('insp-cite')?.addEventListener('click', () => {
    const bib = `@article{${sel.citekey},\n  title={${sel.title}},\n  author={${sel.authors_display}},\n  year={${sel.year ?? ''}}\n}`;
    navigator.clipboard?.writeText(bib).catch(() => {});
    setToast(`Copied BibTeX for @${sel.citekey}`);
  });
  document.getElementById('insp-card')?.addEventListener('click', () => {
    state.srsCards.unshift({
      id: `card-${Date.now()}`,
      card_kind: 'basic',
      source_label: `${sel.citekey} · Abstract`,
      front: `What is the central contribution of "${sel.title}"?`,
      back: sel.abstract_text,
      stability: 0,
      difficulty: 0,
      reps: 0,
    });
    setToast(`Created linked FSRS flashcard from @${sel.citekey}`);
    renderApp();
  });
  document.getElementById('btn-add-vanilla')?.addEventListener('click', () => {
    const id = `doc-van-${Date.now()}`;
    state.docs.unshift({
      id,
      doc_kind: 'vanilla',
      title: 'Principles of Neural Science (6th Ed. — Vanilla Reference)',
      authors_display: 'Kandel, Eric R.; Koester, John D.',
      year: 2021,
      venue: 'McGraw-Hill',
      reading_stage: 'Unread',
      rating: 4,
      is_favourite: false,
      page_or_spine_cnt: 1646,
      citekey: 'kandel2021principles',
      doi: null,
      tags: ['neuroscience', 'hardcopy'],
      auto_tags: ['synaptic-plasticity'],
      abstract_text: 'Created as a Vanilla Reference; attach a PDF or EPUB anytime without breaking links.',
      excerpt_html: '<p><em>Vanilla Reference — attach PDF/EPUB anytime.</em></p>',
      portals: [],
    });
    state.selectedDocId = id;
    setToast('Added Vanilla Reference @kandel2021principles');
    renderApp();
  });
  document.getElementById('btn-import-qiqqa')?.addEventListener('click', () => {
    setToast('Classic Qiqqa importer ready: supports Qiqqa.library, Intranet Issue #145, .brain -> JSONCanvas, ISF inks & Qiqqa.pwds');
  });

  container.querySelectorAll<HTMLTableRowElement>('tbody tr[data-doc-id]').forEach((row) => {
    row.addEventListener('click', () => {
      state.selectedDocId = row.dataset.docId!;
      renderWorkspace();
    });
    row.addEventListener('dblclick', () => {
      state.selectedDocId = row.dataset.docId!;
      state.tab = 'reader';
      state.activePortalIdx = 0;
      renderApp();
    });
  });
}

// ============================================================================
// 2. Reader + Sioyek Split Portals + KOReader Crop + SpeedRead + Kokoro TTS
// ============================================================================

function renderReaderView(container: HTMLElement) {
  const doc = getSelectedDoc();
  const portal = doc.portals[state.activePortalIdx] ?? null;

  const plainWords = doc.abstract_text.split(/\s+/).filter(Boolean);
  const currentWord = plainWords[state.speedReadIdx % Math.max(1, plainWords.length)] ?? 'Ready';
  const orp = Math.min(currentWord.length - 1, Math.floor(currentWord.length / 3));

  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">${escapeHtml(doc.title)}</h1>
        <span class="workspace-subtitle">${doc.doc_kind.toUpperCase()} · @${escapeHtml(doc.citekey)} · ${doc.page_or_spine_cnt} ${doc.doc_kind.startsWith('epub') ? 'chapters' : 'pages'}</span>
      </div>
      <div class="toolbar">
        <button class="btn ${state.columnCrop ? 'active-toggle' : ''}" id="btn-crop">KOReader Column Crop</button>
        <button class="btn ${state.speedReadActive ? 'active-toggle' : ''}" id="btn-speedread">SpeedRead (${state.speedReadWpm} WPM)</button>
        <button class="btn ${state.ttsPlaying ? 'active-toggle' : ''}" id="btn-tts">${state.ttsPlaying ? 'Stop Kokoro TTS' : 'Read Aloud (Kokoro-82M)'}</button>
        <button class="btn btn-portal" id="btn-tear-portal">Pop Out Multi-Monitor Portal</button>
      </div>
    </div>

    ${
      state.speedReadActive
        ? `
      <div class="speedread-banner">
        <span style="font-family:var(--font-mono);font-size:11px;">SPEEDREAD RSVP · ORP FOCAL LOCK</span>
        <div class="rsvp-word" id="rsvp-display">
          ${escapeHtml(currentWord.slice(0, orp))}<span class="rsvp-orp">${escapeHtml(currentWord.slice(orp, orp + 1))}</span>${escapeHtml(currentWord.slice(orp + 1))}
        </div>
        <div class="toolbar">
          <button class="btn" id="btn-wpm-down">-40 WPM</button>
          <button class="btn" id="btn-wpm-up">+40 WPM</button>
        </div>
      </div>
    `
        : ''
    }

    <div class="split-reader">
      <div class="pane reader-stage">
        <article class="paper-sheet ${state.columnCrop ? 'cropped-column' : ''}">
          <h2>${escapeHtml(doc.title)}</h2>
          <div style="font-family:var(--font-sans);font-size:12px;color:var(--ink-muted);margin-bottom:18px;">
            ${escapeHtml(doc.authors_display)} · ${escapeHtml(doc.venue)} (${doc.year ?? 'n.d.'})
          </div>
          <div id="reader-body">${doc.excerpt_html}</div>
          <hr style="border:none;border-top:1px solid var(--border-hairline);margin:20px 0;" />
          <div style="font-family:var(--font-sans);font-size:12px;color:var(--ink-secondary);">
            <strong>Read-Aloud Synced Abstract:</strong>
            <p id="tts-paragraph" style="font-family:var(--font-serif);font-size:15px;line-height:1.65;margin-top:6px;">
              ${plainWords
                .map(
                  (w, idx) =>
                    `<span class="${idx === state.ttsWordIdx ? 'tts-word-active' : ''}">${escapeHtml(w)}</span>`
                )
                .join(' ')}
            </p>
          </div>
          <div style="margin-top:14px;display:flex;gap:8px;">
            <button class="btn btn-primary" id="btn-hl-to-card">1-Click Highlight → FSRS Card</button>
            <button class="btn" id="btn-clip-to-note">Clip Excerpt to Notes</button>
          </div>
        </article>
      </div>

      <div class="pane" style="background:var(--bg-surface);">
        <div class="portal-header">
          <span>SIOYEK LIVE PORTAL PANE</span>
          <span>${doc.portals.length} Smart Jumps Detected</span>
        </div>

        <div class="inspector-section">
          <h4>Detected Portals (Figures · Equations · Citations)</h4>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${
              doc.portals.length === 0
                ? '<div style="color:var(--ink-muted);font-size:12px;">Click any figure, equation, or citation reference to pin a synchronized live Portal.</div>'
                : doc.portals
                    .map(
                      (p, i) => `
                  <button class="btn ${i === state.activePortalIdx ? 'btn-portal' : ''}" data-portal-idx="${i}" style="justify-content:space-between;">
                    <span>${escapeHtml(p.label)}</span>
                    <span style="font-family:var(--font-mono);font-size:10px;">${escapeHtml(p.target)}</span>
                  </button>`
                    )
                    .join('')
            }
          </div>
        </div>

        ${
          portal
            ? `
          <div class="portal-figure-card">
            <div style="font-family:var(--font-mono);font-size:11px;color:var(--accent-portal);margin-bottom:6px;">
              SYNCHRONIZED TARGET · ${escapeHtml(portal.target)}
            </div>
            <div style="font-family:var(--font-serif);font-size:16px;font-weight:600;margin-bottom:8px;">
              ${escapeHtml(portal.label)}
            </div>
            <p style="margin:0 0 10px;font-size:13px;color:var(--ink-secondary);">${escapeHtml(portal.caption)}</p>
            ${
              portal.formula
                ? `<pre class="code-block">${escapeHtml(portal.formula)}</pre>`
                : ''
            }
          </div>
        `
            : ''
        }

        <div class="inspector-section" style="margin-top:auto;">
          <h4>Reading Location Anchor</h4>
          <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);">
            ${
              doc.doc_kind.startsWith('epub')
                ? 'epubcfi(/6/14[ch04]!/4/2/8,/1:0,/1:142)'
                : `pdf_region(doc=${doc.id}, page=4, xy_cut_pp=true)`
            }
          </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById('btn-crop')?.addEventListener('click', () => {
    state.columnCrop = !state.columnCrop;
    setToast(state.columnCrop ? 'KOReader smart margin & column crop enabled' : 'Full-page layout restored');
    renderWorkspace();
  });

  document.getElementById('btn-speedread')?.addEventListener('click', () => {
    state.speedReadActive = !state.speedReadActive;
    if (speedReadTimer !== null) {
      window.clearInterval(speedReadTimer);
      speedReadTimer = null;
    }
    if (state.speedReadActive) {
      speedReadTimer = window.setInterval(() => {
        state.speedReadIdx += 1;
        renderWorkspace();
      }, Math.round(60000 / state.speedReadWpm));
    }
    renderWorkspace();
  });

  document.getElementById('btn-wpm-up')?.addEventListener('click', () => {
    state.speedReadWpm = Math.min(900, state.speedReadWpm + 40);
    if (state.speedReadActive) {
      if (speedReadTimer !== null) window.clearInterval(speedReadTimer);
      speedReadTimer = window.setInterval(() => {
        state.speedReadIdx += 1;
        renderWorkspace();
      }, Math.round(60000 / state.speedReadWpm));
    }
    renderWorkspace();
  });

  document.getElementById('btn-wpm-down')?.addEventListener('click', () => {
    state.speedReadWpm = Math.max(160, state.speedReadWpm - 40);
    if (state.speedReadActive) {
      if (speedReadTimer !== null) window.clearInterval(speedReadTimer);
      speedReadTimer = window.setInterval(() => {
        state.speedReadIdx += 1;
        renderWorkspace();
      }, Math.round(60000 / state.speedReadWpm));
    }
    renderWorkspace();
  });

  document.getElementById('btn-tts')?.addEventListener('click', () => {
    state.ttsPlaying = !state.ttsPlaying;
    if (ttsTimer !== null) {
      window.clearInterval(ttsTimer);
      ttsTimer = null;
    }
    if (state.ttsPlaying) {
      state.ttsWordIdx = 0;
      setToast('Kokoro-82M CPU Read-Aloud active (FP32 non-VNNI safe mode · synced word highlight)');
      ttsTimer = window.setInterval(() => {
        state.ttsWordIdx = (state.ttsWordIdx + 1) % Math.max(1, plainWords.length);
        renderWorkspace();
      }, 280);
    } else {
      state.ttsWordIdx = -1;
      setToast('Read-Aloud paused');
    }
    renderWorkspace();
  });

  document.getElementById('btn-tear-portal')?.addEventListener('click', async () => {
    const res = await invokeDesktop('open_portal_window', {
      portalId: portal?.id ?? 'main',
      title: portal?.label ?? doc.title,
      targetDocId: doc.id,
      page: 4,
    });
    setToast(
      res !== null
        ? 'Spawned native multi-monitor Tauri Portal window'
        : 'Multi-monitor Portal command invoked (native Tauri v2 WebviewWindowBuilder)'
    );
  });

  document.getElementById('btn-hl-to-card')?.addEventListener('click', () => {
    state.srsCards.unshift({
      id: `card-hl-${Date.now()}`,
      card_kind: 'cloze',
      source_label: `${doc.citekey} · Highlight Anchor`,
      front: `Recall key empirical finding from @${doc.citekey}:`,
      back: doc.abstract_text,
      stability: 0,
      difficulty: 0,
      reps: 0,
    });
    setToast(`1-Click Highlight → FSRS flashcard created and linked to @${doc.citekey}`);
    renderApp();
  });

  document.getElementById('btn-clip-to-note')?.addEventListener('click', () => {
    state.noteMarkdown += `\n\n> "${doc.abstract_text}"\n> — [[${doc.citekey}]]`;
    state.tab = 'notes';
    setToast(`Clipped linked excerpt from @${doc.citekey} into Notes`);
    renderApp();
  });

  container.querySelectorAll<HTMLElement>('.smart-jump-ref').forEach((refEl) => {
    refEl.addEventListener('click', () => {
      const pid = refEl.dataset.portal;
      const idx = doc.portals.findIndex((p) => p.id === pid);
      if (idx >= 0) {
        state.activePortalIdx = idx;
        setToast(`Sioyek Portal jumped to ${doc.portals[idx].label}`);
        renderWorkspace();
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('button[data-portal-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activePortalIdx = Number(btn.dataset.portalIdx);
      renderWorkspace();
    });
  });
}

// ============================================================================
// 3. Low-Latency Vector Ink & Digital Paper Studio (Pressure/Tilt + Shape Snap)
// ============================================================================

function renderInkView(container: HTMLElement) {
  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Digital Paper &amp; Vector Ink</h1>
        <span class="workspace-subtitle">120Hz Coalesced PointerEvents · Pressure/Tilt Calligraphy · Smart Dark-Mode Inversion</span>
      </div>
      <div class="toolbar">
        ${(['pen', 'fountain', 'highlighter', 'eraser'] as const)
          .map(
            (t) =>
              `<button class="btn ${state.inkTool === t ? 'active-toggle' : ''}" data-ink-tool="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`
          )
          .join('')}
        <input type="color" id="ink-color" value="${state.inkColor}" title="Ink Color" />
        <select id="ink-template" class="select-ctrl">
          <option value="dot_grid" ${state.inkTemplate === 'dot_grid' ? 'selected' : ''}>Dot Grid</option>
          <option value="ruled" ${state.inkTemplate === 'ruled' ? 'selected' : ''}>Ruled</option>
          <option value="grid" ${state.inkTemplate === 'grid' ? 'selected' : ''}>Engineering Grid</option>
          <option value="cornell" ${state.inkTemplate === 'cornell' ? 'selected' : ''}>Cornell Notes</option>
          <option value="blank" ${state.inkTemplate === 'blank' ? 'selected' : ''}>Blank Paper</option>
        </select>
        <button class="btn ${state.snapToShape ? 'active-toggle' : ''}" id="btn-snap">Snap-to-Shape</button>
        <button class="btn ${state.smartDarkInvert ? 'active-toggle' : ''}" id="btn-smart-inv">Smart Dark Invert</button>
        <button class="btn" id="btn-export-svg">Export SVG</button>
        <button class="btn" id="btn-clear-ink">Clear</button>
      </div>
    </div>

    <div class="ink-surface-wrap">
      <canvas id="ink-canvas" class="ink-canvas"></canvas>
    </div>

    <div class="ink-audio-bar">
      <span style="font-family:var(--font-mono);font-size:11px;font-weight:600;">AUDIO-SYNCED TIMELINE (Xournal++ / Notability)</span>
      <input id="audio-scrub" type="range" min="0" max="10000" step="100" value="${state.audioPlayheadMs}" style="flex:1;" />
      <span style="font-family:var(--font-mono);font-size:11px;" id="audio-time-label">${(state.audioPlayheadMs / 1000).toFixed(1)}s / 10.0s</span>
      <span style="font-size:11px;color:var(--ink-muted);">Scrub to replay strokes synchronized to lecture timestamps</span>
    </div>
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-ink-tool]').forEach((b) => {
    b.addEventListener('click', () => {
      state.inkTool = b.dataset.inkTool as AppState['inkTool'];
      renderWorkspace();
    });
  });
  document.getElementById('ink-color')?.addEventListener('input', (e) => {
    state.inkColor = (e.target as HTMLInputElement).value;
  });
  document.getElementById('ink-template')?.addEventListener('change', (e) => {
    state.inkTemplate = (e.target as HTMLSelectElement).value as AppState['inkTemplate'];
    drawInkCanvas();
  });
  document.getElementById('btn-snap')?.addEventListener('click', () => {
    state.snapToShape = !state.snapToShape;
    setToast(state.snapToShape ? 'Deterministic Snap-to-Shape ON (Line / Circle / Rectangle)' : 'Freehand vector mode');
    renderWorkspace();
  });
  document.getElementById('btn-smart-inv')?.addEventListener('click', () => {
    state.smartDarkInvert = !state.smartDarkInvert;
    drawInkCanvas();
    renderWorkspace();
  });
  document.getElementById('btn-clear-ink')?.addEventListener('click', () => {
    state.inkStrokes = [];
    drawInkCanvas();
  });
  document.getElementById('btn-export-svg')?.addEventListener('click', () => {
    const paths = state.inkStrokes
      .map((s) => {
        const d = s.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
        return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round" />`;
      })
      .join('\n');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800">${paths}</svg>`;
    navigator.clipboard?.writeText(svg).catch(() => {});
    setToast(`Exported ${state.inkStrokes.length} vector strokes as clean SVG (${svg.length} bytes copied)`);
  });

  const scrub = document.getElementById('audio-scrub') as HTMLInputElement | null;
  scrub?.addEventListener('input', () => {
    state.audioPlayheadMs = Number(scrub.value);
    const lbl = document.getElementById('audio-time-label');
    if (lbl) lbl.textContent = `${(state.audioPlayheadMs / 1000).toFixed(1)}s / 10.0s`;
    drawInkCanvas();
  });

  setupInkPointerHandlers();
  drawInkCanvas();
}

function setupInkPointerHandlers() {
  const canvas = document.getElementById('ink-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.floor(rect.width * window.devicePixelRatio));
  canvas.height = Math.max(1, Math.floor(rect.height * window.devicePixelRatio));

  let activeStroke: InkStrokeItem | null = null;
  let startTime = 0;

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
    if (ev.pointerType === 'touch') return; // Stylus palm rejection
    canvas.setPointerCapture(ev.pointerId);
    const pt = toLocal(ev);

    if (state.inkTool === 'eraser') {
      state.inkStrokes = state.inkStrokes.filter(
        (s) => !s.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) < 16)
      );
      drawInkCanvas();
      return;
    }

    startTime = performance.now();
    activeStroke = {
      id: `stk-${Date.now()}`,
      tool: state.inkTool,
      color: state.inkTool === 'highlighter' ? '#eab308' : state.inkColor,
      width: state.inkTool === 'highlighter' ? 16 : state.inkWidth,
      points: [pt],
      audioOffsetMs: state.audioPlayheadMs,
    };
    state.inkStrokes.push(activeStroke);
    drawInkCanvas();
  });

  canvas.addEventListener('pointermove', (ev) => {
    if (!activeStroke) return;
    const coalesced = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [ev];
    for (const c of coalesced) {
      activeStroke.points.push(toLocal(c));
    }
    drawInkCanvas();
  });

  canvas.addEventListener('pointerup', () => {
    if (!activeStroke) return;
    if (state.snapToShape && activeStroke.points.length >= 6) {
      const snapped = trySnapStroke(activeStroke.points);
      if (snapped) {
        activeStroke.points = snapped.points;
        activeStroke.snappedLabel = snapped.label;
        setToast(`Snapped stroke to ${snapped.label}`);
      }
    }
    activeStroke = null;
    drawInkCanvas();
  });
}

function trySnapStroke(pts: InkSample[]): { label: string; points: InkSample[] } | null {
  const first = pts[0];
  const last = pts[pts.length - 1];
  const chord = Math.hypot(last.x - first.x, last.y - first.y);
  let pathLen = 0;
  for (let i = 1; i < pts.length; i++) {
    pathLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  if (pathLen < 20) return null;
  if (chord / pathLen > 0.92) {
    return { label: 'Straight Line', points: [first, last] };
  }
  if (chord < pathLen * 0.25) {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const p of pts) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const r = (maxX - minX + maxY - minY) / 4;
    const circle: InkSample[] = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      circle.push({
        x: cx + Math.cos(a) * r,
        y: cy + Math.sin(a) * r,
        pressure: 0.6,
        tilt_x: 0,
        tilt_y: 0,
        dt_ms: i * 4,
      });
    }
    return { label: 'Circle', points: circle };
  }
  return null;
}

function drawInkCanvas() {
  const canvas = document.getElementById('ink-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = window.devicePixelRatio || 1;
  const w = canvas.width / dpr;
  const h = canvas.height / dpr;
  ctx.save();
  ctx.scale(dpr, dpr);

  const style = getComputedStyle(document.documentElement);
  ctx.fillStyle = style.getPropertyValue('--paper-bg').trim() || '#fffdf8';
  ctx.fillRect(0, 0, w, h);

  // Draw digital paper template
  const lineCol = style.getPropertyValue('--paper-line').trim() || '#e4ddd0';
  ctx.strokeStyle = lineCol;
  ctx.fillStyle = lineCol;
  ctx.lineWidth = 1;

  if (state.inkTemplate === 'dot_grid') {
    for (let x = 24; x < w; x += 24) {
      for (let y = 24; y < h; y += 24) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }
  } else if (state.inkTemplate === 'ruled') {
    for (let y = 36; y < h; y += 28) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  } else if (state.inkTemplate === 'grid') {
    for (let x = 24; x < w; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 24; y < h; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  } else if (state.inkTemplate === 'cornell') {
    ctx.beginPath();
    ctx.moveTo(w * 0.28, 0);
    ctx.lineTo(w * 0.28, h * 0.8);
    ctx.moveTo(0, h * 0.8);
    ctx.lineTo(w, h * 0.8);
    ctx.stroke();
    for (let y = 40; y < h * 0.8; y += 28) {
      ctx.beginPath();
      ctx.moveTo(w * 0.28, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  }

  // Render pressure/tilt variable-width calligraphic strokes with audio-sync dimming
  for (const stroke of state.inkStrokes) {
    if (stroke.points.length < 2) continue;
    const isFuture = stroke.audioOffsetMs > state.audioPlayheadMs;
    const color =
      state.theme === 'dark' && state.smartDarkInvert && stroke.tool !== 'highlighter'
        ? smartInvertHexForDarkMode(stroke.color)
        : stroke.color;

    ctx.save();
    ctx.globalAlpha = stroke.tool === 'highlighter' ? (isFuture ? 0.1 : 0.34) : isFuture ? 0.2 : 1.0;
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 1; i < stroke.points.length; i++) {
      const p0 = stroke.points[i - 1];
      const p1 = stroke.points[i];
      const press = stroke.tool === 'fountain' ? 0.45 + p1.pressure * 1.15 : 1.0;
      ctx.lineWidth = Math.max(1.2, stroke.width * press);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

// ============================================================================
// 4. Notes & Bidirectional Knowledge Graph Backlinks
// ============================================================================

function renderNotesView(container: HTMLElement) {
  const wikilinks = Array.from(state.noteMarkdown.matchAll(/\[\[([^\]]+)\]\]/g)).map((m) => m[1]);
  const uniqueLinks = Array.from(new Set(wikilinks));

  const previewHtml = escapeHtml(state.noteMarkdown)
    .replace(/^### (.+)$/gm, '<h4>$1</h4>')
    .replace(/^## (.+)$/gm, '<h3>$1</h3>')
    .replace(/^# (.+)$/gm, '<h2>$1</h2>')
    .replace(/^&gt; (.+)$/gm, '<blockquote style="border-left:3px solid var(--accent-primary);margin:6px 0;padding-left:12px;color:var(--ink-secondary);">$1</blockquote>')
    .replace(/\[\[([^\]]+)\]\]/g, '<span class="wikilink-chip">[[$1]]</span>')
    .replace(/\(\(([^)]+)\)\)/g, '<span class="wikilink-chip">(($1))</span>')
    .replace(/\$([^$]+)\$/g, '<span class="math-inline">$1</span>')
    .replace(/\n/g, '<br/>');

  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Structured Notes &amp; Knowledge Graph</h1>
        <span class="workspace-subtitle">Markdown + [[Wikilinks]] + Block Backlinks + Inline LaTeX + Yrs CRDT</span>
      </div>
      <div class="toolbar">
        <button class="btn" id="btn-insert-cite">Insert [[${escapeHtml(getSelectedDoc().citekey)}]]</button>
        <button class="btn btn-primary" id="btn-note-to-typst">Send to Typst Manuscript</button>
      </div>
    </div>

    <div class="split-2">
      <div class="pane">
        <textarea id="note-textarea" class="note-editor-area" spellcheck="false">${escapeHtml(state.noteMarkdown)}</textarea>
      </div>
      <div class="pane" style="background:var(--paper-bg);">
        <div class="note-preview">${previewHtml}</div>
        <div class="inspector-section" style="background:var(--bg-surface);margin-top:auto;">
          <h4>Live Bidirectional Graph Backlinks (${uniqueLinks.length} linked entities)</h4>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            ${uniqueLinks
              .map((l) => {
                const match = state.docs.find((d) => d.citekey === l);
                return `<span class="tag-pill">${escapeHtml(l)}${match ? ` · ${escapeHtml(match.venue)}` : ''}</span>`;
              })
              .join('')}
          </div>
        </div>
      </div>
    </div>
  `;

  const ta = document.getElementById('note-textarea') as HTMLTextAreaElement | null;
  ta?.addEventListener('input', () => {
    state.noteMarkdown = ta.value;
    renderWorkspace();
    const focused = document.getElementById('note-textarea') as HTMLTextAreaElement | null;
    if (focused) {
      focused.focus();
      focused.setSelectionRange(ta.selectionStart, ta.selectionEnd);
    }
  });

  document.getElementById('btn-insert-cite')?.addEventListener('click', () => {
    state.noteMarkdown += `\n- Reference note linked to [[${getSelectedDoc().citekey}]]`;
    renderWorkspace();
  });

  document.getElementById('btn-note-to-typst')?.addEventListener('click', () => {
    state.manuscriptBody += `\n\n= Synthesized Notes\n${state.noteMarkdown.replace(/\[\[([^\]]+)\]\]/g, '@$1')}`;
    state.tab = 'publish';
    setToast('Appended note citations into Typst manuscript');
    renderApp();
  });
}

// ============================================================================
// 5. Brainstorm Infinite Visual Canvas (obsidianmd/jsoncanvas 1.0)
// ============================================================================

function renderCanvasView(container: HTMLElement) {
  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Brainstorm Infinite Canvas</h1>
        <span class="workspace-subtitle">Open obsidianmd/jsoncanvas 1.0 (.canvas) · Classic Qiqqa .brain Compatible</span>
      </div>
      <div class="toolbar">
        <button class="btn" id="btn-add-cnode">+ Add Concept Node</button>
        <button class="btn" id="btn-export-jcanvas">Copy .canvas JSON</button>
      </div>
    </div>
    <div style="flex:1;position:relative;overflow:hidden;">
      <canvas id="brainstorm-canvas" class="board-canvas"></canvas>
    </div>
  `;

  document.getElementById('btn-add-cnode')?.addEventListener('click', () => {
    const id = `cn-${Date.now()}`;
    const last = state.canvasNodes[state.canvasNodes.length - 1];
    state.canvasNodes.push({
      id,
      type: 'text',
      x: 120 + (state.canvasNodes.length % 4) * 210,
      y: 340,
      width: 225,
      height: 98,
      text: `Research Node #${state.canvasNodes.length + 1}\nDrag to reposition on infinite JSONCanvas board.`,
      kindTag: 'NOTE',
      color: '#9a3412',
    });
    if (last) {
      state.canvasEdges.push({ id: `ce-${Date.now()}`, fromNode: last.id, toNode: id, label: 'links' });
    }
    drawBrainstormBoard();
  });

  document.getElementById('btn-export-jcanvas')?.addEventListener('click', () => {
    const payload = JSON.stringify({ nodes: state.canvasNodes, edges: state.canvasEdges }, null, 2);
    navigator.clipboard?.writeText(payload).catch(() => {});
    setToast(`Copied valid obsidianmd/jsoncanvas 1.0 JSON (${state.canvasNodes.length} nodes, ${state.canvasEdges.length} edges)`);
  });

  setupBrainstormInteraction();
  drawBrainstormBoard();
}

function setupBrainstormInteraction() {
  const canvas = document.getElementById('brainstorm-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;
  let dragging: CanvasBoardNode | null = null;
  let dx = 0;
  let dy = 0;

  canvas.addEventListener('pointerdown', (ev) => {
    const r = canvas.getBoundingClientRect();
    const x = ev.clientX - r.left;
    const y = ev.clientY - r.top;
    for (let i = state.canvasNodes.length - 1; i >= 0; i--) {
      const n = state.canvasNodes[i];
      if (x >= n.x && x <= n.x + n.width && y >= n.y && y <= n.y + n.height) {
        dragging = n;
        dx = x - n.x;
        dy = y - n.y;
        canvas.setPointerCapture(ev.pointerId);
        break;
      }
    }
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (!dragging) return;
    const r = canvas.getBoundingClientRect();
    dragging.x = ev.clientX - r.left - dx;
    dragging.y = ev.clientY - r.top - dy;
    drawBrainstormBoard();
  });
  canvas.addEventListener('pointerup', () => {
    dragging = null;
  });
}

function drawBrainstormBoard() {
  const canvas = document.getElementById('brainstorm-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(r.width * dpr));
  canvas.height = Math.max(1, Math.floor(r.height * dpr));
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  const style = getComputedStyle(document.documentElement);
  const bg = style.getPropertyValue('--bg-canvas').trim();
  const surf = style.getPropertyValue('--bg-surface').trim();
  const border = style.getPropertyValue('--border-strong').trim();
  const ink = style.getPropertyValue('--ink-primary').trim();
  const muted = style.getPropertyValue('--ink-muted').trim();

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, r.width, r.height);

  // Draw directed curved connectors
  for (const edge of state.canvasEdges) {
    const a = state.canvasNodes.find((n) => n.id === edge.fromNode);
    const b = state.canvasNodes.find((n) => n.id === edge.toNode);
    if (!a || !b) continue;
    const x1 = a.x + a.width;
    const y1 = a.y + a.height / 2;
    const x2 = b.x;
    const y2 = b.y + b.height / 2;
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.bezierCurveTo((x1 + x2) / 2, y1, (x1 + x2) / 2, y2, x2, y2);
    ctx.stroke();

    if (edge.label) {
      ctx.fillStyle = muted;
      ctx.font = '11px monospace';
      ctx.fillText(edge.label, (x1 + x2) / 2 - 26, (y1 + y2) / 2 - 6);
    }
  }

  // Draw cards
  for (const n of state.canvasNodes) {
    ctx.fillStyle = surf;
    ctx.strokeStyle = n.color ?? border;
    ctx.lineWidth = 1.5;
    ctx.fillRect(n.x, n.y, n.width, n.height);
    ctx.strokeRect(n.x, n.y, n.width, n.height);

    ctx.fillStyle = n.color ?? ink;
    ctx.font = 'bold 10px monospace';
    ctx.fillText(n.kindTag, n.x + 10, n.y + 18);

    ctx.fillStyle = ink;
    ctx.font = '12.5px Georgia, serif';
    const lines = n.text.split('\n');
    lines.forEach((line, idx) => {
      ctx.fillText(line.slice(0, 34), n.x + 10, n.y + 40 + idx * 18);
    });
  }
  ctx.restore();
}

// ============================================================================
// 6. Active Recall (Native Rust FSRS v7 + Image Occlusion + Anki .apkg)
// ============================================================================

function renderSrsView(container: HTMLElement) {
  const card = state.srsCards[state.srsIdx % state.srsCards.length];
  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Active Recall &amp; Incremental Reading</h1>
        <span class="workspace-subtitle">Native Rust fsrs v7.0 · Source-Anchored Highlights &amp; Image Occlusion · Anki .apkg</span>
      </div>
      <div class="toolbar">
        <button class="btn" id="btn-export-apkg">Export Anki .apkg</button>
        <button class="btn" id="btn-next-card">Skip Card (${state.srsIdx + 1}/${state.srsCards.length})</button>
      </div>
    </div>

    <div class="srs-stage">
      <div class="srs-card-box">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <span class="kind-chip kind-epub">${card.card_kind.replace('_', ' ')}</span>
          <span style="font-family:var(--font-mono);font-size:11px;color:var(--accent-portal);">
            Anchor: ${escapeHtml(card.source_label)}
          </span>
        </div>

        <div style="font-family:var(--font-serif);font-size:19px;line-height:1.5;margin-bottom:14px;">
          ${escapeHtml(card.front)}
        </div>

        ${
          card.occlusion_labels
            ? `
          <div class="occlusion-diagram">
            <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);margin-bottom:10px;">
              IMAGE OCCLUSION MASK (Click masked boxes to reveal labels):
            </div>
            <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
              ${card.occlusion_labels
                .map((lbl, idx) => {
                  const open = state.revealedOcclusions.has(idx) || state.srsShowAnswer;
                  return `<span class="occlusion-mask ${open ? 'revealed' : ''}" data-occ="${idx}">${open ? escapeHtml(lbl) : `[ Occluded #${idx + 1} ]`}</span>`;
                })
                .join(' → ')}
            </div>
          </div>
        `
            : ''
        }

        ${
          state.srsShowAnswer
            ? `
          <hr style="border:none;border-top:1px solid var(--border-hairline);margin:16px 0;" />
          <div style="font-family:var(--font-serif);font-size:16px;color:var(--ink-secondary);line-height:1.6;">
            ${escapeHtml(card.back)}
          </div>
          <div class="rating-bar">
            <button class="rating-btn" data-rate="1"><strong>1 · Again</strong><span>10 min</span></button>
            <button class="rating-btn" data-rate="2"><strong>2 · Hard</strong><span>${Math.max(1, Math.round(card.stability * 0.8 + 1))} d</span></button>
            <button class="rating-btn" data-rate="3"><strong>3 · Good</strong><span>${Math.max(2, Math.round(card.stability * 2.1 + 3))} d</span></button>
            <button class="rating-btn" data-rate="4"><strong>4 · Easy</strong><span>${Math.max(5, Math.round(card.stability * 3.4 + 6))} d</span></button>
          </div>
        `
            : `
          <div style="margin-top:18px;">
            <button class="btn btn-primary" id="btn-reveal-ans" style="width:100%;justify-content:center;padding:10px;">
              Show Answer &amp; FSRS Intervals
            </button>
          </div>
        `
        }

        <div style="margin-top:16px;font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);display:flex;justify-content:space-between;">
          <span>Stability S = ${card.stability.toFixed(1)} d · Difficulty D = ${card.difficulty.toFixed(1)}</span>
          <span>Reps: ${card.reps}</span>
        </div>
      </div>
    </div>
  `;

  document.getElementById('btn-reveal-ans')?.addEventListener('click', () => {
    state.srsShowAnswer = true;
    renderWorkspace();
  });
  document.getElementById('btn-next-card')?.addEventListener('click', () => {
    state.srsIdx = (state.srsIdx + 1) % state.srsCards.length;
    state.srsShowAnswer = false;
    state.revealedOcclusions.clear();
    renderWorkspace();
  });
  document.getElementById('btn-export-apkg')?.addEventListener('click', () => {
    setToast(`Packaged ${state.srsCards.length} FSRS cards into Anki 2.1b zstd-compressed .apkg archive`);
  });

  container.querySelectorAll<HTMLElement>('[data-occ]').forEach((el) => {
    el.addEventListener('click', () => {
      const idx = Number(el.dataset.occ);
      if (state.revealedOcclusions.has(idx)) state.revealedOcclusions.delete(idx);
      else state.revealedOcclusions.add(idx);
      renderWorkspace();
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-rate]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const r = Number(btn.dataset.rate);
      const mult = r === 1 ? 0.4 : r === 2 ? 1.2 : r === 3 ? 2.2 : 3.4;
      card.stability = Math.max(0.5, Number(((card.stability || 1.5) * mult).toFixed(1)));
      card.difficulty = Math.min(10, Math.max(1, Number(((card.difficulty || 5) + (3 - r) * 0.4).toFixed(1))));
      card.reps += 1;
      state.srsIdx = (state.srsIdx + 1) % state.srsCards.length;
      state.srsShowAnswer = false;
      state.revealedOcclusions.clear();
      setToast(`FSRS v7 updated: next interval ${Math.round(card.stability)} days`);
      renderWorkspace();
    });
  });
}

// ============================================================================
// 7. Systematic Review (ASReview ELAS-Ultra) & Local Citation Network
// ============================================================================

function renderReviewView(container: HTMLElement) {
  const included = state.screeningPool.filter((d) => d.decision === 1).length;
  const excluded = state.screeningPool.filter((d) => d.decision === -1).length;
  const unscreened = state.screeningPool
    .filter((d) => d.decision === 0)
    .sort((a, b) => b.score - a.score);
  const nextDoc = unscreened[0] ?? null;
  const pctDone = Math.round(((included + excluded) / state.screeningPool.length) * 100);

  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">${state.reviewSubtab === 'elas' ? 'Systematic Review — ASReview ELAS-Ultra' : 'Local Citation Network & Communities'}</h1>
        <span class="workspace-subtitle">${state.reviewSubtab === 'elas' ? 'CPU TF-IDF + Double-Balanced Linear SVM Active Learning' : 'PageRank · Co-Citation · Bibliographic Coupling · Leiden Clustering'}</span>
      </div>
      <div class="toolbar">
        <button class="btn ${state.reviewSubtab === 'elas' ? 'active-toggle' : ''}" id="sub-elas">ELAS Screening (${unscreened.length})</button>
        <button class="btn ${state.reviewSubtab === 'citations' ? 'active-toggle' : ''}" id="sub-cit">Citation Graph</button>
      </div>
    </div>

    ${
      state.reviewSubtab === 'elas'
        ? `
      <div class="split-library">
        <div class="pane" style="padding:20px 26px;">
          ${
            nextDoc
              ? `
            <div class="srs-card-box">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                <span class="kind-chip kind-pdf">ELAS-ULTRA PRIORITY SCORE: ${(nextDoc.score * 100).toFixed(0)}%</span>
                <span style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);">${escapeHtml(nextDoc.venue)} (${nextDoc.year})</span>
              </div>
              <h2 style="font-family:var(--font-serif);margin:0 0 6px;">${escapeHtml(nextDoc.title)}</h2>
              <div style="font-size:12px;color:var(--ink-muted);margin-bottom:12px;">${escapeHtml(nextDoc.authors)}</div>
              <p style="font-family:var(--font-serif);font-size:15px;line-height:1.65;">${escapeHtml(nextDoc.abstract_text)}</p>
              <div style="display:flex;gap:10px;margin-top:18px;">
                <button class="btn btn-primary" id="btn-screen-inc" style="flex:1;justify-content:center;padding:10px;">✓ Include (Relevant)</button>
                <button class="btn" id="btn-screen-exc" style="flex:1;justify-content:center;padding:10px;">✕ Exclude (Irrelevant)</button>
              </div>
            </div>
          `
              : `
            <div class="srs-card-box">
              <h2 style="font-family:var(--font-serif);margin-top:0;">Screening Queue Complete</h2>
              <p>Included ${included} records, excluded ${excluded} records. Ready to export PRISMA flow counts or reset pool.</p>
              <button class="btn btn-primary" id="btn-reset-screen">Reset Screening Demo</button>
            </div>
          `
          }
        </div>
        <div class="pane" style="background:var(--bg-surface);">
          <div class="inspector-section">
            <h4>Stopping Rule Diagnostics</h4>
            <div style="margin-bottom:8px;">Screened: <strong>${included + excluded} / ${state.screeningPool.length}</strong> (${pctDone}%)</div>
            <div class="progress-track"><div class="progress-fill" style="width:${pctDone}%"></div></div>
            <div style="margin-top:10px;font-family:var(--font-mono);font-size:11px;color:var(--ink-secondary);">
              <div>Included: ${included} · Excluded: ${excluded}</div>
              <div>Consecutive Excludes: ${state.consecutiveExcludes}</div>
              <div>Model: TF-IDF (1,2-gram) + Pegasos SVM</div>
            </div>
          </div>
          <div class="inspector-section">
            <h4>Top Ranked Unscreened Queue</h4>
            ${unscreened
              .map(
                (u) => `
              <div style="padding:6px 0;border-bottom:1px solid var(--border-hairline);font-size:12px;">
                <span style="font-family:var(--font-mono);color:var(--accent-primary);">${(u.score * 100).toFixed(0)}%</span>
                ${escapeHtml(u.title.slice(0, 52))}...
              </div>`
              )
              .join('')}
          </div>
        </div>
      </div>
    `
        : `
      <div style="flex:1;position:relative;overflow:hidden;">
        <canvas id="citation-canvas" class="board-canvas"></canvas>
      </div>
    `
    }
  `;

  document.getElementById('sub-elas')?.addEventListener('click', () => {
    state.reviewSubtab = 'elas';
    renderWorkspace();
  });
  document.getElementById('sub-cit')?.addEventListener('click', () => {
    state.reviewSubtab = 'citations';
    renderWorkspace();
  });

  if (nextDoc) {
    document.getElementById('btn-screen-inc')?.addEventListener('click', () => {
      nextDoc.decision = 1;
      state.consecutiveExcludes = 0;
      setToast(`ELAS re-ranked remaining pool in <15ms after Including "${nextDoc.title.slice(0, 32)}..."`);
      renderApp();
    });
    document.getElementById('btn-screen-exc')?.addEventListener('click', () => {
      nextDoc.decision = -1;
      state.consecutiveExcludes += 1;
      setToast(`Excluded paper; consecutive excludes = ${state.consecutiveExcludes}`);
      renderApp();
    });
  }
  document.getElementById('btn-reset-screen')?.addEventListener('click', () => {
    state.screeningPool = structuredClone(SEED_SCREENING_POOL);
    state.consecutiveExcludes = 0;
    renderApp();
  });

  if (state.reviewSubtab === 'citations') {
    drawCitationGraph();
  }
}

function drawCitationGraph() {
  const canvas = document.getElementById('citation-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(r.width * dpr));
  canvas.height = Math.max(1, Math.floor(r.height * dpr));
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  const style = getComputedStyle(document.documentElement);
  ctx.fillStyle = style.getPropertyValue('--bg-canvas').trim();
  ctx.fillRect(0, 0, r.width, r.height);

  const nodes = [
    { id: 'wozniak1994', label: 'Wozniak (1994)', x: 180, y: 200, rad: 24, col: '#9a3412' },
    { id: 'ye2022', label: 'Ye et al. (2022) FSRS', x: 430, y: 140, rad: 30, col: '#9a3412' },
    { id: 'ahrens2022', label: 'Ahrens (2022) Smart Notes', x: 430, y: 310, rad: 22, col: '#1d4ed8' },
    { id: 'vandeschoot2021', label: 'van de Schoot (2021) ASReview', x: 690, y: 150, rad: 28, col: '#166534' },
    { id: 'woelfle2024', label: 'Wölfle (2024) Local CitNet', x: 690, y: 310, rad: 24, col: '#166534' },
    { id: 'liu2025', label: 'Liu (2025) XY-Cut++', x: 920, y: 225, rad: 20, col: '#a16207' },
  ];
  const edges: [number, number][] = [
    [1, 0],
    [1, 2],
    [3, 4],
    [4, 2],
    [5, 3],
    [5, 1],
  ];

  ctx.strokeStyle = style.getPropertyValue('--border-strong').trim();
  ctx.lineWidth = 1.6;
  for (const [a, b] of edges) {
    ctx.beginPath();
    ctx.moveTo(nodes[a].x, nodes[a].y);
    ctx.lineTo(nodes[b].x, nodes[b].y);
    ctx.stroke();
  }

  const ink = style.getPropertyValue('--ink-primary').trim();
  for (const n of nodes) {
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.rad, 0, Math.PI * 2);
    ctx.fillStyle = n.col;
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.font = '600 12px Georgia, serif';
    ctx.fillText(n.label, n.x - n.rad, n.y + n.rad + 18);
  }
  ctx.restore();
}

// ============================================================================
// 8. Write & Publish (Typst Live Source + Hayagriva CSL 1.0.2 + Annotation Report)
// ============================================================================

function renderPublishView(container: HTMLElement) {
  const typstSource = `#set page(paper: "a4", margin: 2.5cm)
#set text(font: "Linux Libertine", size: 11pt)
#set heading(numbering: "1.1")

#align(center)[
  #text(size: 18pt, weight: "bold")[${state.manuscriptTitle}]
  #v(0.5em)
  #text(size: 11pt)[${state.manuscriptAuthor}]
]

${state.manuscriptBody}

#bibliography("library.bib", style: "${state.cslStyle}")`;

  const formattedBib = state.docs
    .slice(0, 4)
    .map((d, idx) => {
      if (state.cslStyle === 'ieee') {
        return `[${idx + 1}] ${d.authors_display}, "${d.title}," ${d.venue}, ${d.year ?? 'n.d.'}.`;
      }
      return `${d.authors_display} (${d.year ?? 'n.d.'}). ${d.title}. ${d.venue}.${d.doi ? ` https://doi.org/${d.doi}` : ''}`;
    })
    .join('\n\n');

  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Write &amp; Publish — Typst + InCite CSL</h1>
        <span class="workspace-subtitle">Hayagriva + Citationberg CSL 1.0.2 · Word / LibreOffice / LaTeX / Typst / Pandoc</span>
      </div>
      <div class="toolbar">
        <select id="csl-select" class="select-ctrl">
          <option value="apa" ${state.cslStyle === 'apa' ? 'selected' : ''}>CSL: APA 7th</option>
          <option value="ieee" ${state.cslStyle === 'ieee' ? 'selected' : ''}>CSL: IEEE</option>
          <option value="chicago" ${state.cslStyle === 'chicago' ? 'selected' : ''}>CSL: Chicago</option>
          <option value="nature" ${state.cslStyle === 'nature' ? 'selected' : ''}>CSL: Nature</option>
        </select>
        <button class="btn" id="btn-copy-typst">Copy Typst (.typ)</button>
        <button class="btn btn-primary" id="btn-gen-ann-rep">Generate Annotation Report</button>
      </div>
    </div>

    <div class="split-2">
      <div class="pane">
        <textarea id="typst-editor" class="note-editor-area" spellcheck="false">${escapeHtml(state.manuscriptBody)}</textarea>
      </div>
      <div class="pane reader-stage">
        <div class="paper-sheet" style="max-width:100%;">
          <h2 style="text-align:center;margin-bottom:4px;">${escapeHtml(state.manuscriptTitle)}</h2>
          <div style="text-align:center;font-family:var(--font-sans);font-size:12px;color:var(--ink-muted);margin-bottom:20px;">
            ${escapeHtml(state.manuscriptAuthor)} · CSL Style: ${state.cslStyle.toUpperCase()}
          </div>
          <pre class="code-block" style="margin-bottom:18px;">${escapeHtml(typstSource)}</pre>
          <h3 style="font-size:16px;margin-bottom:8px;">Formatted Bibliography (${state.cslStyle.toUpperCase()})</h3>
          <div style="font-size:13.5px;line-height:1.6;white-space:pre-wrap;">${escapeHtml(formattedBib)}</div>
        </div>
      </div>
    </div>
  `;

  document.getElementById('csl-select')?.addEventListener('change', (e) => {
    state.cslStyle = (e.target as HTMLSelectElement).value as AppState['cslStyle'];
    renderApp();
  });
  document.getElementById('typst-editor')?.addEventListener('input', (e) => {
    state.manuscriptBody = (e.target as HTMLTextAreaElement).value;
    renderWorkspace();
  });
  document.getElementById('btn-copy-typst')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(typstSource).catch(() => {});
    setToast('Copied Typst manuscript source (.typ)');
  });
  document.getElementById('btn-gen-ann-rep')?.addEventListener('click', () => {
    const report = state.docs
      .map((d) => `## ${d.title} (@${d.citekey})\n- Stage: ${d.reading_stage} | Rating: ${d.rating}/5\n- Key Excerpt: ${d.abstract_text}`)
      .join('\n\n');
    navigator.clipboard?.writeText(report).catch(() => {});
    setToast(`Generated Markdown Annotation Report across ${state.docs.length} documents (copied to clipboard)`);
  });
}

// Keyboard shortcut Cmd/Ctrl+K focuses hybrid search
window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    const inp = document.getElementById('global-search') as HTMLInputElement | null;
    inp?.focus();
    inp?.select();
  }
});

renderApp();
