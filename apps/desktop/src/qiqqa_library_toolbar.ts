// Qiqqa Library toolbar popups: Add PDFs, Sync, Explore and Export menus.

import type { DocRecord } from './bridge';
import { openPopupBelowButton } from './qiqqa_widgets';
import type { QiqqaLibraryCtx } from './qiqqa_library';

export function wireLibraryAddAndSyncMenus({
  container,
  ctx,
  openBibExchangeNow,
}: {
  container: HTMLElement;
  ctx: QiqqaLibraryCtx;
  openBibExchangeNow: () => void;
}) {
  // Toolbar popups (1-for-1 with LibraryControl.xaml + v80-v89 Manual + v1.0.0 Suites)
  const btnAdd = container.querySelector<HTMLElement>('#lc-btn-add');
  btnAdd?.addEventListener('click', () => {
    openPopupBelowButton(btnAdd, [
      { label: 'Add non-PDF Reference', iconName: 'vanilla', onClick: ctx.onAddVanilla },
      { label: 'Add PDF / EPUB Documents...', iconName: 'plus', onClick: ctx.onAddFiles },
      { label: 'Add Folder...', iconName: 'folder', onClick: ctx.onAddFolder },
      { label: 'Watch Folder...', iconName: 'folder', onClick: ctx.onAddWatchFolder },
      { kind: 'separator' },
      {
        label: 'Add by Identifier (DOI, ISBN, PubMed ID, arXiv ID)...',
        iconName: 'search',
        onClick: () => ctx.onLookupIdentifier(null),
      },
      {
        label: 'Import BibTeX / RIS / CSL-JSON / PubMed / EndNote XML File...',
        iconName: 'import',
        onClick: ctx.onImportBibliographyFile,
      },
      {
        label: 'Paste Raw BibTeX / BibLaTeX / RIS / CSL-JSON...',
        iconName: 'import',
        onClick: openBibExchangeNow,
      },
      {
        label: 'Import from another Reference Manager (Qiqqa / Zotero)...',
        iconName: 'import',
        onClick: ctx.onImportThirdParty,
      },
      {
        label: 'Copy Another Library...',
        iconName: 'copy',
        onClick: () =>
          ctx.onCopyAnotherLibrary
            ? ctx.onCopyAnotherLibrary()
            : ctx.onToast('Select documents in source library and choose Copy to Library'),
      },
      {
        label: 'Scan watch folders for new PDFs',
        iconName: 'sync',
        onClick: () => ctx.onScanWatchFolders(),
      },
    ]);
  });

  const btnSync = container.querySelector<HTMLElement>('#lc-btn-sync');
  btnSync?.addEventListener('click', () => {
    openPopupBelowButton(btnSync, [
      { label: 'Sync now (apply changes from your other devices)', iconName: 'sync', onClick: () => ctx.onSyncLibrary() },
      { label: 'Create/Join Intranet Sync-Point & LAN P2P', iconName: 'settings', onClick: ctx.onOpenSyncDetails },
      { kind: 'separator' },
      { label: 'Edit Library Details', iconName: 'notes', onClick: ctx.onEditLibrary },
      { label: 'Delete Library', iconName: 'trash', onClick: ctx.onDeleteLibrary },
    ]);
  });
}

export function wireLibraryExploreAndExportMenus({
  checkedDocs,
  container,
  ctx,
  filteredDocs,
  openBibExchangeNow,
  openCitekeyFormatterNow,
  openRenamedExport,
}: {
  openRenamedExport: () => void;
  checkedDocs: DocRecord[];
  container: HTMLElement;
  ctx: QiqqaLibraryCtx;
  filteredDocs: DocRecord[];
  openBibExchangeNow: () => void;
  openCitekeyFormatterNow: () => void;
}) {
  const btnExplore = container.querySelector<HTMLElement>('#lc-btn-explore');
  btnExplore?.addEventListener('click', () => {
    openPopupBelowButton(btnExplore, [
      {
        label: checkedDocs.length ? 'Add checked papers to a Research Studio project' : 'Inspect papers in Research Studio',
        iconName: 'expedition',
        onClick: () => ctx.onOpenResearchStudio?.(checkedDocs),
      },
      {
        label: '📚 Classic Qiqqa 3D Paper Shelf, Stacks & Citation Galaxy',
        iconName: 'book',
        onClick: () => ctx.onOpenShelf3dTab?.(),
      },
      {
        label: '🧠 Local CPU Semantic Search & Copilot',
        iconName: 'sparkles',
        onClick: () => ctx.onOpenCpuAiTab?.(),
      },
      {
        label: '💎 Open in Obsidian Knowledge Vault, Dataview & Canvas',
        iconName: 'notes',
        onClick: () => ctx.onOpenKnowledgeSuiteTab?.('obsidian'),
      },
      {
        label: '🗂 Open in Notion Relational Research Databases',
        iconName: 'matrix',
        onClick: () => ctx.onOpenKnowledgeSuiteTab?.('notion'),
      },
      {
        label: '🃏 Open in Anki & FSRS-6 Mastery Studio',
        iconName: 'cards',
        onClick: () => ctx.onOpenKnowledgeSuiteTab?.('anki'),
      },
      { kind: 'separator' },
      {
        label: 'Explore this library using Qiqqa Expedition',
        iconName: 'expedition',
        onClick: () => ctx.onOpenExpedition(),
      },
      {
        label: 'Explore this library in a Brainstorm',
        iconName: 'brainstorm',
        onClick: () => ctx.onOpenBrainstorm(checkedDocs.length > 0 ? checkedDocs : filteredDocs),
      },
      {
        label: 'Explore this library in a Pivot',
        iconName: 'pivot',
        onClick: ctx.onOpenPivot,
      },
      { kind: 'separator' },
      {
        label: 'Build Literature Synthesis & Comparison Matrix',
        iconName: 'matrix',
        onClick: () => ctx.onOpenSynthesisMatrix?.(),
      },
      {
        label: 'Open Questions–Claims–Evidence (QCE) Discourse Ledger',
        iconName: 'discourse',
        onClick: () => ctx.onOpenDiscourseLedger?.(),
      },
      {
        label: 'ABDC (A* & A) + Nature & Science Local Article Pool',
        iconName: 'journal',
        onClick: () => ctx.onOpenJournalsTab?.(),
      },
      {
        label: 'Audit & Fix Records in BibTeX Integrity Linter',
        iconName: 'lint',
        onClick: () => ctx.onOpenBibLinter?.(),
      },
      {
        label: '🔑 Batch Format BibTeX Citekeys...',
        iconName: 'quote',
        onClick: openCitekeyFormatterNow,
      },
      { kind: 'separator' },
      {
        label: 'Explore Interactive Citation Network',
        iconName: 'citations',
        onClick: ctx.onOpenCitationGraph,
      },
      {
        label: 'Screen Abstracts in Systematic Review (ELAS)',
        iconName: 'review',
        onClick: ctx.onOpenSystematicReview,
      },
    ]);
  });

  container.querySelector('#lc-btn-refs')?.addEventListener('click', ctx.onFindReferences);
  container.querySelector('#lc-btn-dups')?.addEventListener('click', ctx.onOpenDuplicateChecker);

  const btnExport = container.querySelector<HTMLElement>('#lc-btn-export');
  btnExport?.addEventListener('click', () => {
    if (ctx.filters.scope?.kind === 'trash') return;
    openPopupBelowButton(btnExport, [
      {
        label: '🌐 Export Interactive Static HTML Research Portfolio (.html)',
        iconName: 'globe',
        onClick: openBibExchangeNow,
      },
      {
        label: '⇄ Export CSL-JSON / CSV Catalog or Paste Import...',
        iconName: 'import',
        onClick: openBibExchangeNow,
      },
      {
        label: '🔑 Batch Format BibTeX Citekey Patterns...',
        iconName: 'quote',
        onClick: openCitekeyFormatterNow,
      },
      ...(ctx.onCreateBibliography
        ? [
            {
              label:
                checkedDocs.length > 0
                  ? `Create bibliography from ${checkedDocs.length} checked paper${checkedDocs.length === 1 ? '' : 's'}…`
                  : `Create bibliography from the ${filteredDocs.length} paper${filteredDocs.length === 1 ? '' : 's'} in this view…`,
              iconName: 'quote' as const,
              onClick: () =>
                ctx.onCreateBibliography?.(
                  checkedDocs.length > 0 ? checkedDocs : filteredDocs,
                  checkedDocs.length > 0 ? `${checkedDocs.length} checked paper${checkedDocs.length === 1 ? '' : 's'}` : `${filteredDocs.length} paper${filteredDocs.length === 1 ? '' : 's'} in this view`
                ),
            },
          ]
        : []),
      ...(ctx.onScanManuscript
        ? [{ label: 'Scan a manuscript (.aux, .tex, Markdown) for citations…', iconName: 'quote' as const, onClick: () => ctx.onScanManuscript?.() }]
        : []),
      {
        label: 'Export PDFs / EPUBs Renamed by Pattern ([auth] - [year] - [title])...',
        iconName: 'export',
        onClick: openRenamedExport,
      },
      { kind: 'separator' },
      { label: 'Export BibTeX records (.bib)', iconName: 'export', onClick: ctx.onExportBibtex },
      { label: 'Export RIS records (.ris)', iconName: 'export', onClick: ctx.onExportRis },
      { label: 'Export Refs to Word (.docx)', iconName: 'word', onClick: ctx.onExportWordDocx },
      {
        label: 'Export Citation / Evidence Matrix (IronCalc .xlsx)',
        iconName: 'sheet',
        onClick: ctx.onExportCitationMatrixExcel,
      },
      {
        label: 'Export Code Annotations (.json)',
        iconName: 'report',
        onClick: () => ctx.onExportAnnotationsJson(checkedDocs.length ? checkedDocs : filteredDocs),
      },
      { kind: 'separator' },
      {
        label: 'Build Bundle Library (.qiqqa-bundle)',
        iconName: 'book',
        onClick: () =>
          ctx.onExportBundleLibrary
            ? ctx.onExportBundleLibrary()
            : ctx.onToast('Library bundles are unavailable in this window.'),
      },
    ]);
  });
}
