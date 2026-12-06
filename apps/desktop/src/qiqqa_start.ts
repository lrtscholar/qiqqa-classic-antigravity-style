// Authentic Classic Qiqqa Start Page — modernized for 2026 desktop density & clarity.
// Gives Classic Qiqqa users instant muscle-memory navigation (My Libraries, Classic Qiqqa Tools,
// Recently Read, Unread Queue) while surfacing all new Split Studio, Office, Stylus Ink & FSRS tools.

import type { DocRecord, LibraryRecord } from './bridge';
import { icon, type IconName } from './icons';

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export interface StartPageCtx {
  libraries: LibraryRecord[];
  activeLibraryId: string;
  docs: DocRecord[];
  dueCardsCount: number;
  unscreenedCount: number;
  watchFoldersCount: number;
  onOpenLibrary: (libraryId: string) => void;
  onCreateLibrary: () => void;
  onImportQiqqa: () => void;
  onImportZotero: () => void;
  onAddFiles: () => void;
  onOpenTool: (
    tool:
      | 'library'
      | 'split'
      | 'word'
      | 'sheet'
      | 'publish'
      | 'expedition'
      | 'brainstorm'
      | 'citations'
      | 'elas'
      | 'ink'
      | 'notes'
      | 'srs'
      | 'report'
      | 'settings'
  ) => void;
  onOpenDocTab: (docId: string) => void;
  onOpenDocSplit: (docId: string) => void;
}

interface StartTile {
  id:
    | 'library'
    | 'split'
    | 'word'
    | 'sheet'
    | 'publish'
    | 'expedition'
    | 'brainstorm'
    | 'citations'
    | 'elas'
    | 'ink'
    | 'notes'
    | 'srs'
    | 'report'
    | 'settings';
  ic: IconName;
  title: string;
  subtitle: string;
  badge?: string;
}

export function renderQiqqaStartPage(container: HTMLElement, ctx: StartPageCtx) {
  const unreadDocs = ctx.docs.filter(
    (d) => d.reading_stage === 'Unread' || d.reading_stage === 'Top Priority'
  );
  const recentDocs = ctx.docs.slice(0, 7);

  const classicTiles: StartTile[] = [
    {
      id: 'library',
      ic: 'library',
      title: 'My Library',
      subtitle: 'Filter by tags, authors, venues, years & Pivot',
      badge: `${ctx.docs.length}`,
    },
    {
      id: 'publish',
      ic: 'quote',
      title: 'Qiqqa InCite & Publish',
      subtitle: 'Word .docx citations, CSL styles, Typst & LaTeX',
    },
    {
      id: 'expedition',
      ic: 'expedition',
      title: 'Expedition & AutoTags',
      subtitle: 'Discover themes & automated keyword tags',
    },
    {
      id: 'brainstorm',
      ic: 'brainstorm',
      title: 'Brainstorm',
      subtitle: 'Infinite visual concept canvas (JSONCanvas 1.0)',
    },
    {
      id: 'citations',
      ic: 'citations',
      title: 'Explore & Citation Map',
      subtitle: 'Track citation relationships & bibliographic links',
    },
    {
      id: 'report',
      ic: 'report',
      title: 'Annotation Report',
      subtitle: 'Compile highlights & notes across your library',
    },
    {
      id: 'settings',
      ic: 'settings',
      title: 'Configuration & Models',
      subtitle: 'Watch folders, LAN sync, Zotero/Qiqqa import & CPU packs',
      badge: ctx.watchFoldersCount > 0 ? `${ctx.watchFoldersCount}w` : undefined,
    },
  ];

  const studioTiles: StartTile[] = [
    {
      id: 'split',
      ic: 'split',
      title: 'Split Studio (Half / 2×2)',
      subtitle: 'Side-by-side PDFs, Refs, Notes, Word, Excel & Pop-Outs',
      badge: 'NEW',
    },
    {
      id: 'word',
      ic: 'word',
      title: 'Word (.docx) Editor',
      subtitle: 'Draft & edit .docx right next to your papers + CSL cite',
    },
    {
      id: 'sheet',
      ic: 'sheet',
      title: 'Excel (.xlsx) Matrix',
      subtitle: 'Pure-Rust IronCalc spreadsheet (300+ Excel formulas)',
    },
    {
      id: 'ink',
      ic: 'ink',
      title: 'Stylus Ink Paper',
      subtitle: 'Touchscreen & pen handwriting + searchable ink retrieval',
    },
    {
      id: 'notes',
      ic: 'notes',
      title: 'Notes & Backlinks',
      subtitle: 'Bidirectional [[wikilinks]] & live KaTeX math notes',
    },
    {
      id: 'srs',
      ic: 'cards',
      title: 'Active Recall (FSRS)',
      subtitle: 'Spaced repetition flashcards & Anki .apkg sync',
      badge: `${ctx.dueCardsCount}`,
    },
    {
      id: 'elas',
      ic: 'review',
      title: 'Systematic Review',
      subtitle: 'ASReview ELAS-Ultra active-learning abstract screening',
      badge: `${ctx.unscreenedCount}`,
    },
  ];

  const renderTile = (t: StartTile) => `
    <button class="q-start-tile" data-start-tool="${t.id}">
      <div class="q-tile-icon">${icon(t.ic, 20)}</div>
      <div class="q-tile-body">
        <div class="q-tile-title">
          <span>${escapeHtml(t.title)}</span>
          ${t.badge ? `<span class="q-tile-badge">${escapeHtml(t.badge)}</span>` : ''}
        </div>
        <div class="q-tile-sub">${escapeHtml(t.subtitle)}</div>
      </div>
    </button>
  `;

  container.innerHTML = `
    <div class="q-start-page">
      <div class="q-start-main">
        <div class="q-start-hero">
          <div class="q-start-hero-left">
            <div class="q-start-eyebrow">CLASSIC QIQQA WORKFLOW · CLEAN-SHEET RUST STUDIO · 100% LOCAL CPU</div>
            <h1 class="q-start-heading">Welcome back to your Research Studio</h1>
            <p class="q-start-desc">
              Open a library below, launch Classic Qiqqa tools, or split your screen into Halves or Quarters with PDFs, EPUBs, Word documents, IronCalc spreadsheets, stylus notes, and citation maps.
            </p>
          </div>
          <div class="q-start-hero-actions">
            <button class="btn btn-primary" id="start-btn-add-files">${icon('plus', 15)} Add PDFs / EPUBs</button>
            <button class="btn" id="start-btn-import-qiqqa">${icon('import', 15)} Import Classic Qiqqa</button>
            <button class="btn" id="start-btn-import-zotero">${icon('folder', 15)} Import Zotero</button>
          </div>
        </div>

        <section class="q-start-section">
          <div class="q-section-header">
            <h2>${icon('library', 16)} My Libraries</h2>
            <button class="btn" id="start-btn-new-lib">${icon('plus', 14)} Create New Library</button>
          </div>
          <div class="q-lib-cards-grid">
            ${ctx.libraries
              .map((lib) => {
                const isActive = lib.id === ctx.activeLibraryId;
                return `
                  <div class="q-lib-card ${isActive ? 'active' : ''}" data-open-lib="${escapeHtml(lib.id)}">
                    <div class="q-lib-card-top">
                      <span class="q-lib-icon">${icon('library', 20)}</span>
                      <div style="min-width:0;flex:1;">
                        <div class="q-lib-name">${escapeHtml(lib.title)}</div>
                        <div class="q-lib-meta">${escapeHtml(lib.description || 'Local Portable SQLite Library')}</div>
                      </div>
                      ${isActive ? `<span class="q-active-pill">Active</span>` : ''}
                    </div>
                    <div class="q-lib-card-stats">
                      <span>${isActive ? `${ctx.docs.length} documents` : 'Click to open library'}</span>
                      <span>${isActive ? `${unreadDocs.length} unread` : `${lib.watch_folders.length} watch folder(s)`}</span>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </section>

        <section class="q-start-section">
          <div class="q-section-header">
            <h2>${icon('expedition', 16)} Classic Qiqqa Tools</h2>
            <span class="q-section-hint">Familiar Qiqqa workflows — opens as tabs in the top bar</span>
          </div>
          <div class="q-tiles-grid">
            ${classicTiles.map(renderTile).join('')}
          </div>
        </section>

        <section class="q-start-section">
          <div class="q-section-header">
            <h2>${icon('split', 16)} Modern Research &amp; Office Power Tools</h2>
            <span class="q-section-hint">Split-screen reading, Word/Excel editing, touchscreen stylus ink &amp; FSRS</span>
          </div>
          <div class="q-tiles-grid">
            ${studioTiles.map(renderTile).join('')}
          </div>
        </section>
      </div>

      <aside class="q-start-sidebar">
        <div class="q-side-panel">
          <div class="q-side-title">${icon('book', 15)} Recently Opened &amp; Top Papers</div>
          <div class="q-recent-list">
            ${
              recentDocs.length === 0
                ? `<div class="q-empty-hint">No documents yet. Drag &amp; drop PDFs or EPUBs anywhere, or click <strong>Add PDFs / EPUBs</strong>.</div>`
                : recentDocs
                    .map(
                      (d) => `
                  <div class="q-recent-item">
                    <div class="q-recent-main" data-start-open-doc="${escapeHtml(d.id)}">
                      <span class="q-kind-badge ${d.doc_kind.startsWith('epub') ? 'epub' : d.doc_kind === 'vanilla' ? 'vanilla' : 'pdf'}">${d.doc_kind.startsWith('epub') ? 'EPUB' : d.doc_kind === 'vanilla' ? 'REF' : 'PDF'}</span>
                      <div style="min-width:0;flex:1;">
                        <div class="q-recent-title">${escapeHtml(d.title)}</div>
                        <div class="q-recent-meta">${escapeHtml(d.authors_display || 'Unknown')} · ${d.year ?? 'n.d.'} · ${escapeHtml(d.reading_stage)}</div>
                      </div>
                    </div>
                    <button class="btn q-mini-action" data-start-split-doc="${escapeHtml(d.id)}" title="Open in Split Studio">Split</button>
                  </div>`
                    )
                    .join('')
            }
          </div>
        </div>

        <div class="q-side-panel">
          <div class="q-side-title">${icon('sparkles', 15)} Quick Reading Queue (${unreadDocs.length} Unread)</div>
          <div class="q-recent-list">
            ${
              unreadDocs.length === 0
                ? `<div class="q-empty-hint">All caught up! Add new PDFs/EPUBs or configure a Watch Folder in Configuration.</div>`
                : unreadDocs
                    .slice(0, 5)
                    .map(
                      (d) => `
                  <button class="q-queue-row" data-start-open-doc="${escapeHtml(d.id)}">
                    <span class="q-queue-stage">${escapeHtml(d.reading_stage)}</span>
                    <span class="q-queue-title">${escapeHtml(d.title)}</span>
                  </button>`
                    )
                    .join('')
            }
          </div>
        </div>
      </aside>
    </div>
  `;

  container.querySelector('#start-btn-add-files')?.addEventListener('click', ctx.onAddFiles);
  container.querySelector('#start-btn-import-qiqqa')?.addEventListener('click', ctx.onImportQiqqa);
  container.querySelector('#start-btn-import-zotero')?.addEventListener('click', ctx.onImportZotero);
  container.querySelector('#start-btn-new-lib')?.addEventListener('click', ctx.onCreateLibrary);

  container.querySelectorAll<HTMLElement>('[data-open-lib]').forEach((card) => {
    card.addEventListener('click', () => {
      const id = card.dataset.openLib;
      if (id) ctx.onOpenLibrary(id);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-start-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tool = btn.dataset.startTool as StartTile['id'];
      if (tool) ctx.onOpenTool(tool);
    });
  });

  container.querySelectorAll<HTMLElement>('[data-start-open-doc]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.startOpenDoc;
      if (id) ctx.onOpenDocTab(id);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-start-split-doc]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.startSplitDoc;
      if (id) ctx.onOpenDocSplit(id);
    });
  });
}
