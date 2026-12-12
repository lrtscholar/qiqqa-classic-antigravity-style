// Command palette (Ctrl+K) actions for the app shell, including the v1.1 tools and saved layouts.
import { lookupDetailsForIncompleteRecords, openReferenceLookup } from './main_metadata_lookup';
import { getSelectedDoc, setToast, state } from './app_state';
import { shell } from './app_shell';
import { openResearchStudio } from './main_research';
import type { PaletteActionItem } from './command_palette';
import type { PopupMenuEntry } from './qiqqa_widgets';
import { openResearchSyncPanel } from './research_bus';
import {
  ALL_THEMES,
  loadAppearanceSettings,
  resetAllSidebarLayouts,
  saveAppearanceSettings,
  swapViewSidebars,
} from './theme_and_layout';
import {
  chordLabel,
  filterHiddenSuiteActions,
  loadNamedLayouts,
  loadUiCustomization,
} from './ui_customization';
import { TOOLBAR_MODES } from './ui_customization_core';
import { loadZoteroLayoutPrefs } from './zotero_layout_core';
import { openAdvancedSearchNow, setQuickSearchModeNow, toggleLibraryLayout } from './main_zotero_layout';
import { QUICK_SEARCH_MODES, loadQuickSearchPrefs } from './quick_search_core';
import { addSelectionToClipStackNow, openClipPickerNow, openClipStackPaneNow } from './main_clip_stack';

/** Every Ctrl+K action; also feeds the pinned toolbar, hidden-suite filter and keymap customizer. */
export function buildPaletteActions(): PaletteActionItem[] {
  const actions: PaletteActionItem[] = [
    {
      id: 'nav:home',
      category: 'Quick Navigation',
      title: 'Go to Home (quotes, to-dos and journal watch)',
      subtitle: 'Dashboard, Focus Sprint Timer, Smart Reading Queue & Top Journals',
      shortcut: 'F1',
      iconName: 'home',
      onExecute: () => shell.openToolMdiTab('start'),
    },
    {
      id: 'nav:library',
      category: 'Quick Navigation',
      title: 'Open Active Research Library Catalog & Facet Explorer',
      subtitle: `${state.docs.length} papers · Tags, Reading Stages, Authors, AutoTags`,
      iconName: 'library',
      onExecute: () => shell.openToolMdiTab('library'),
    },
    {
      id: 'research:studio', category: 'Research Suites',
      title: 'Research Studio', subtitle: 'Projects, reading queue, evidence, ideas, writing and practice',
      keywords: 'research dashboard project research home', iconName: 'expedition',
      onExecute: () => openResearchStudio(),
    },
    {
      id: 'research:guide', category: 'Research Suites',
      title: 'Research Studio · Project guide', subtitle: 'Pick a goal and see what you can do next with this project',
      keywords: 'get started help how to plan research walkthrough steps', iconName: 'expedition',
      onExecute: () => openResearchStudio('overview', { guide: true }),
    },
    {
      id: 'research:atlas', category: 'Research Suites',
      title: 'Research Studio · Library atlas', subtitle: 'Explore publication years, reading stages, ratings and evidence',
      keywords: 'charts visualizations sankey graph', iconName: 'chart',
      onExecute: () => openResearchStudio('atlas'),
    },
    {
      id: 'research:brief', category: 'Research Suites',
      title: 'Research Studio · Project brief', subtitle: 'Check evidence, assess alternatives and export a research or decision brief',
      keywords: 'research assessment synthesis gaps evidence memo report summary', iconName: 'review',
      onExecute: () => openResearchStudio('brief'),
    },
    {
      id: 'research:writing', category: 'Research Suites',
      title: 'Research Studio · Project draft', subtitle: 'Write with evidence and check your argument',
      keywords: 'writing outline manuscript references', iconName: 'ink',
      onExecute: () => openResearchStudio('writing'),
    },
    {
      id: 'research:focus', category: 'Research Suites',
      title: 'Research Studio · Focus session', subtitle: 'Set a goal, start a timer or play background music',
      keywords: 'pomodoro timer focus sprint music sounds', iconName: 'timer',
      onExecute: () => openResearchStudio('overview', { focus: true }),
    },
    {
      id: 'research:papers', category: 'Research Suites',
      title: 'Research Studio · Project papers', subtitle: 'Choose articles, track reading progress and inspect sources',
      keywords: 'library project reading list', iconName: 'library',
      onExecute: () => openResearchStudio('papers'),
    },
    {
      id: 'research:evidence', category: 'Research Suites',
      title: 'Research Studio · Evidence', subtitle: 'Compare passages from your papers and check the sources for a claim',
      keywords: 'annotations highlights quotes evidence comparison', iconName: 'quote',
      onExecute: () => openResearchStudio('evidence'),
    },
    {
      id: 'research:ideas', category: 'Research Suites',
      title: 'Research Studio · Ideas', subtitle: 'Record an idea, consider alternatives and plan a test',
      keywords: 'ideas hypotheses explanations', iconName: 'brainstorm',
      onExecute: () => openResearchStudio('ideas'),
    },
    {
      id: 'research:practice', category: 'Research Suites',
      title: 'Research Studio · Practice', subtitle: 'Recall evidence, check your answer and make flashcards',
      keywords: 'practice retrieval recall study', iconName: 'cards',
      onExecute: () => openResearchStudio('practice'),
    },
    {
      id: 'power:feature-atlas',
      category: 'Research Suites',
      title: 'Feature list: find a tool by name',
      subtitle: 'Open the feature guide to browse sections and search by task',
      keywords: 'atlas features catalog 300 347 guide help tour',
      iconName: 'sparkles',
      onExecute: () => shell.openFeatureAtlasNow(),
    },
    {
      id: 'power:clip-stack',
      category: 'Research Suites',
      title: 'Clipboard Stack: collect many passages, paste them all at once',
      subtitle: 'Multi-copy history with paper, page and citekey; batch paste as quotes, tables or APA/IEEE/Chicago',
      shortcut: 'Ctrl+Alt+V',
      keywords: 'clipboard stack multi copy paste history ditto excerpts collection queue batch',
      iconName: 'copy',
      onExecute: () => openClipStackPaneNow(),
    },
    {
      id: 'power:clip-picker',
      category: 'Research Suites',
      title: 'Paste from Clipboard Stack (quick picker)',
      subtitle: 'Filter clips, paste one or several at the caret',
      shortcut: 'Ctrl+Shift+V',
      keywords: 'clipboard paste picker clips history',
      iconName: 'copy',
      onExecute: () => openClipPickerNow(),
    },
    {
      id: 'power:clip-add',
      category: 'Research Suites',
      title: 'Add selection to Clipboard Stack',
      subtitle: 'Keeps the passage with its paper and page without replacing the clipboard',
      shortcut: 'Ctrl+Shift+C',
      keywords: 'clipboard add selection collect excerpt',
      iconName: 'copy',
      onExecute: () => addSelectionToClipStackNow(),
    },
    {
      id: 'power:quick-capture',
      category: 'Research Suites',
      title: 'Quick-Capture Global Research Scratchpad',
      subtitle: 'Jot fleeting notes with @citekey autocomplete -> Obsidian Vault or Home To-Dos',
      shortcut: 'Alt+N',
      keywords: 'quick capture scratchpad fleeting note inbox alt+n',
      iconName: 'plus',
      onExecute: () => shell.openQuickCaptureNow(),
    },
    {
      id: 'suite:shelf3d',
      category: 'Research Suites',
      title: '3D Paper Shelf, Cover-Flow & Tabletop Stacks',
      subtitle: '3D shelf with cover flow, card flip and piles',
      keywords: '3d shelf cover flow coverflow stacks tabletop books',
      iconName: 'library',
      onExecute: ({ shiftKey }) =>
        shell.openShelf3dSuiteNow('shelf3d', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:citation-galaxy',
      category: 'Research Suites',
      title: 'Citation Galaxy, Litmaps Timeline & VOSviewer Network',
      subtitle: 'PageRank, Brandes betweenness bridges, snowballing, Topic Islands & GEXF/SVG export',
      keywords: 'citation mapping litmaps researchrabbit vosviewer pagerank betweenness snowballing',
      iconName: 'citations',
      onExecute: ({ shiftKey }) =>
        shell.openShelf3dSuiteNow('citation_galaxy', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:cpu-ai',
      category: 'Research Suites',
      title: 'Local CPU Semantic Search & Copilot',
      subtitle: 'On-device semantic search, answers grounded in your PDFs, a heuristic claim checker, and an optional local Ollama/llama.cpp bridge',
      keywords: 'embeddinggemma matryoshka semantic search llm ollama llamacpp copilot reviewer2',
      iconName: 'sparkles',
      onExecute: ({ shiftKey }) => shell.openCpuAiLabNow(shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:obsidian',
      category: 'Research Suites',
      title: 'Obsidian Vault, Live Dataview Query Engine & JSONCanvas',
      subtitle: 'Zettelkasten folders, Daily Lab Log, [[WikiLinks]], ![[Transclusion]] & Force Graph',
      keywords: 'obsidian zettelkasten dataview jsoncanvas wikilinks transclusion backlinks',
      iconName: 'notes',
      onExecute: ({ shiftKey }) =>
        shell.openKnowledgeSuiteNow('obsidian', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:notion',
      category: 'Research Suites',
      title: 'Notion Relational Research Databases (Kanban, Gantt, Calendar)',
      subtitle: '5 pre-built R&R / Experiments / Grants DBs + custom schemas, formulas & @Paper relations',
      keywords: 'notion affine database kanban gantt calendar gallery roadmap tracker',
      iconName: 'matrix',
      onExecute: ({ shiftKey }) =>
        shell.openKnowledgeSuiteNow('notion', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:anki',
      category: 'Research Suites',
      title: 'Anki & FSRS-6 Mastery Studio (Cloze & Image Occlusion)',
      subtitle: 'Parent::Child decks, auto-cards from PDF highlights, leech radar, .apkg & AnkiConnect',
      keywords: 'anki fsrs flashcards cloze image occlusion spaced repetition ankiconnect',
      iconName: 'cards',
      onExecute: ({ shiftKey }) =>
        shell.openKnowledgeSuiteNow('anki', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:writer-pro',
      category: 'Research Suites',
      title: 'Academic Writer Pro & R&R Letter Studio (LibreOffice-Class)',
      subtitle: '7 journal templates (AMJ, AER, MISQ, Nature), Track Changes, Phrasebank & .fodt/.tex/.typ',
      keywords: 'libreoffice writer word track changes phrasebank reviewer response fodt latex typst',
      iconName: 'word',
      onExecute: ({ shiftKey }) =>
        shell.openOfficeStatsLabNow('writer', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:calc-stats',
      category: 'Research Suites',
      title: 'Calc Statistical Sheet & OLS Regression Chart Studio',
      subtitle: 'Welch =T.TEST, =CORREL, =SLOPE, Viridis heatmaps, pivot tables & 95% CI SVG charts',
      keywords: 'calc excel spreadsheet regression ols ttest viridis chart fods',
      iconName: 'sheet',
      onExecute: ({ shiftKey }) =>
        shell.openOfficeStatsLabNow('calc', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:slides-poster',
      category: 'Research Suites',
      title: 'Impress Academic Slide Deck & 3-Column Research Poster Studio',
      subtitle: 'Conference/JMP/Defense generators, KaTeX slides, rehearsal timer & HTML5/Poster export',
      keywords: 'slides presentation impress poster conference jmp defense timer',
      iconName: 'report',
      onExecute: ({ shiftKey }) =>
        shell.openOfficeStatsLabNow('slides', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:prisma-stats',
      category: 'Research Suites',
      title: 'PRISMA 2020, Meta-Analysis Forest/Funnel & StatCheck Lab',
      subtitle: 'DerSimonian–Laird random-effects, Egger test, Cochrane RoB 2, GRIM & exact StatCheck p-auditor',
      keywords: 'prisma meta-analysis forest plot funnel egger grim statcheck kappa power qualitative axial coding gioia data structure',
      iconName: 'chart',
      onExecute: ({ shiftKey }) =>
        shell.openOfficeStatsLabNow('prisma_stats', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'power:journals',
      category: 'Research Power Tools',
      title: 'ABDC (A* & A) + Nature & Science Downloaded Article Pool',
      subtitle: 'Offline filtering of saved articles from ABDC A*/A, Nature and Science journals (sync to download)',
      keywords: 'abdc a* nature science crossref journals local pool issn management finance economics',
      iconName: 'journal',
      onExecute: () => shell.openToolMdiTab('journals', 'ABDC & Nature/Science Pool', 'journal'),
    },
    {
      id: 'power:matrix',
      category: 'Research Power Tools',
      title: 'Build Literature Synthesis & Comparison Matrix',
      subtitle: 'Auto-extract Methods, Datasets & Findings · Export Excel, Word, LaTeX, Typst, Markdown',
      keywords: 'table comparison systematic review synthesis matrix excel word latex typst',
      iconName: 'matrix',
      onExecute: () => shell.openToolMdiTab('matrix', 'Synthesis Matrix', 'matrix'),
    },
    {
      id: 'power:discourse',
      category: 'Research Power Tools',
      title: 'Open Questions–Claims–Evidence (QCE) & CiTO Citation-Intent Ledger',
      subtitle: 'Map Supporting vs Contrasting evidence & send structured outline to Word (.docx)',
      keywords: 'discourse graph claims evidence cito supports contrasts critiques argument',
      iconName: 'discourse',
      onExecute: () => shell.openToolMdiTab('discourse', 'Discourse QCE Ledger', 'discourse'),
    },
    {
      id: 'power:linter',
      category: 'Research Power Tools',
      title: 'Audit & Auto-Fix Library in JabRef-Style BibTeX Integrity Linter',
      subtitle: 'Normalize DOI prefixes, page ranges (--), {Acronym} braces & duplicate keys',
      keywords: 'bibtex lint fix doi acronyms pages jabref quality',
      iconName: 'lint',
      onExecute: () => shell.openBibtexLinterNow(),
    },
    {
      id: 'nav:incite',
      category: 'Quick Navigation',
      title: 'Open Qiqqa InCite Citation Manager & CSL Editor',
      subtitle: 'APA, IEEE, Chicago, Nature citations for Word (.docx) & Typst',
      shortcut: 'Ctrl+Shift+Z',
      iconName: 'quote',
      onExecute: () => shell.openToolMdiTab('incite'),
    },
    {
      id: 'nav:sniffer',
      category: 'Quick Navigation',
      title: 'Open Qiqqa BibTeX Sniffer Wizard',
      subtitle: 'Live Crossref & DOI metadata verification with Goodness-of-Fit highlights',
      shortcut: 'Ctrl+B',
      iconName: 'sniffer',
      onExecute: () => shell.openSnifferForDoc(getSelectedDoc()),
    },
    {
      id: 'nav:expedition',
      category: 'Quick Navigation',
      title: 'Open Qiqqa Expedition Topic Map & AutoTags',
      subtitle: 'CPU-local thematic clustering across your library',
      iconName: 'expedition',
      onExecute: () => shell.openToolMdiTab('expedition'),
    },
    {
      id: 'nav:brainstorm',
      category: 'Quick Navigation',
      title: 'Open Infinite Brainstorm Canvas',
      subtitle: 'Visual concept mapping with live PDF & citation nodes',
      iconName: 'brainstorm',
      onExecute: () => shell.openToolMdiTab('canvas'),
    },
    {
      id: 'nav:split-studio',
      category: 'Quick Navigation',
      title: 'Open Split Studio (multi-pane workspace)',
      subtitle: 'Papers, Word, Excel, notes and ink side by side; save named layouts and link pages',
      iconName: 'split',
      onExecute: () => shell.openToolMdiTab('workspace'),
    },
    {
      id: 'nav:word',
      category: 'Quick Navigation',
      title: 'Open Built-In Word (.docx) Manuscript Editor',
      subtitle: 'Rich academic drafting with InCite citations & tables',
      iconName: 'word',
      onExecute: ({ shiftKey }) =>
        shell.openToolMdiTab('word', undefined, 'word', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'nav:sheet',
      category: 'Quick Navigation',
      title: 'Open the spreadsheet (.xlsx)',
      subtitle: 'Formula engine & evidence matrices',
      iconName: 'sheet',
      onExecute: ({ shiftKey }) =>
        shell.openToolMdiTab('sheet', undefined, 'sheet', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'nav:ink',
      category: 'Quick Navigation',
      title: 'Open Stylus Vector Ink & Digital Paper Notebook',
      subtitle: 'Pressure-sensitive pen, Cornell/Dot-Grid paper & SVG export',
      iconName: 'ink',
      onExecute: () => shell.openToolMdiTab('ink'),
    },
    {
      id: 'nav:notes',
      category: 'Quick Navigation',
      title: 'Open Markdown Research Notes & [[Wikilinks]]',
      subtitle: 'KaTeX equations + bidirectional backlinks',
      iconName: 'notes',
      onExecute: ({ shiftKey }) =>
        shell.openToolMdiTab('notes', undefined, 'notes', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'nav:srs',
      category: 'Quick Navigation',
      title: 'Open FSRS-6 flashcards',
      subtitle: `${state.srsCards.length} cards in deck · AnkiConnect compatible`,
      iconName: 'cards',
      onExecute: () => shell.openToolMdiTab('srs'),
    },
    {
      id: 'nav:review',
      category: 'Quick Navigation',
      title: 'Open Systematic Review (ELAS) & Citation Network Graph',
      subtitle: 'Active-learning abstract screening + interactive citation map',
      iconName: 'citations',
      onExecute: () => shell.openToolMdiTab('review'),
    },
    {
      id: 'nav:manual',
      category: 'Quick Navigation',
      title: 'Read Built-In Qiqqa Manual & Shortcut Guide',
      subtitle: 'Complete offline guide to every feature',
      iconName: 'book',
      onExecute: () => shell.openToolMdiTab('manual'),
    },
    {
      id: 'nav:settings',
      category: 'Quick Navigation',
      title: 'Open Full Qiqqa Configuration & CPU Model Packs',
      subtitle: 'All 10 system preference sections',
      shortcut: 'Shift+F1',
      iconName: 'settings',
      onExecute: () => shell.openToolMdiTab('settings'),
    },
    // Reader, Zoom, OCR & Split View Commands
    {
      id: 'reader:fit-width',
      category: 'Reader & Split Views',
      title: 'Fit PDF to Full Stage Width (Dynamic Reflow)',
      subtitle: 'Expands PDF dynamically to fill full available stage width across any monitor',
      keywords: 'fit full width zoom expand page w',
      shortcut: 'W',
      iconName: 'zoom_in',
      onExecute: () => {
        const btn = document.getElementById('pr-btn-fit-width') as HTMLButtonElement | null;
        if (btn) btn.click();
        else {
          for (const rs of Object.values(state.readerStateByTab)) rs.fitMode = 'width';
          shell.openDocInReader(state.selectedDocId || state.docs[0]?.id || '');
        }
      },
    },
    {
      id: 'reader:fit-page',
      category: 'Reader & Split Views',
      title: 'Fit Entire PDF Page Inside Viewport',
      subtitle: 'Scales full page height & width cleanly inside the stage',
      keywords: 'fit whole page height zoom f',
      shortcut: 'F',
      iconName: 'zoom_out',
      onExecute: () => {
        const btn = document.getElementById('pr-btn-fit-page') as HTMLButtonElement | null;
        if (btn) btn.click();
        else {
          for (const rs of Object.values(state.readerStateByTab)) rs.fitMode = 'page';
          shell.openDocInReader(state.selectedDocId || state.docs[0]?.id || '');
        }
      },
    },
    {
      id: 'reader:run-ocr',
      category: 'Reader & Split Views',
      title: 'Run Local CPU OCR on Active PDF (Scanned / Image Pages)',
      subtitle: 'Extracts word bounding boxes locally via Windows Native OCR or WASM Tesseract',
      keywords: 'ocr scanned pdf recognize text highlightable',
      iconName: 'search',
      onExecute: () => {
        const bannerBtn = document.getElementById('pr-banner-ocr-page') as HTMLButtonElement | null;
        const tbBtn = document.getElementById('pr-btn-ocr') as HTMLButtonElement | null;
        if (bannerBtn) bannerBtn.click();
        else if (tbBtn) tbBtn.click();
        else {
          shell.openDocInReader(state.selectedDocId || state.docs[0]?.id || '');
          setTimeout(() => {
            const b =
              (document.getElementById('pr-banner-ocr-page') as HTMLButtonElement | null) ||
              (document.getElementById('pr-btn-ocr') as HTMLButtonElement | null);
            b?.click();
          }, 400);
        }
      },
    },
    {
      id: 'split:unsplit',
      category: 'Reader & Split Views',
      title: 'Unsplit Workspace (Merge All Panes to Single Full-Width View)',
      subtitle: 'Returns all split panes back into one clean primary tab group',
      keywords: 'unsplit single pane merge close split',
      shortcut: 'Alt+1',
      iconName: 'dock_left',
      onExecute: () => shell.unsplitAllPanesNow(),
    },
    {
      id: 'split:same-refs',
      category: 'Reader & Split Views',
      title: 'Split Paper + References Section Side-by-Side',
      subtitle: 'Read body on left while scrolling References independently on right',
      keywords: 'split references dual view side by side',
      iconName: 'split',
      onExecute: () => {
        const doc = getSelectedDoc() ?? state.docs[0];
        if (doc) void shell.handleOpenDocRefsSplit(doc.id);
      },
    },
    {
      id: 'split:pdf-word',
      category: 'Reader & Split Views',
      title: 'Split PDF Reader + Word (.docx) Side-by-Side',
      subtitle: 'Read paper on left and write manuscript on right',
      shortcut: 'Alt+4',
      iconName: 'split',
      onExecute: () => shell.applyWorkspacePresetNow('drafting_split'),
    },
    {
      id: 'split:lib-matrix',
      category: 'Reader & Split Views',
      title: 'Split Library + Literature Synthesis Matrix Side-by-Side',
      subtitle: 'Compare papers and verify matrix slots side-by-side',
      shortcut: 'Alt+3',
      iconName: 'matrix',
      onExecute: () => shell.applyWorkspacePresetNow('synthesis_matrix'),
    },
    {
      id: 'split:zen',
      category: 'Reader & Split Views',
      title: 'Enter Deep Reading Zen Preset (Collapse Sidebars + Focus Ruler)',
      subtitle: 'Distraction-free full-bleed PDF reading with Sioyek line ruler',
      shortcut: 'Alt+2',
      iconName: 'ruler',
      onExecute: () => shell.applyWorkspacePresetNow('zen_reading'),
    },
    {
      id: 'reader:toggle-ruler',
      category: 'Reader & Split Views',
      title: 'Toggle Sioyek Visual Focus Reading Ruler',
      subtitle: 'Highlights active horizontal reading band across dense columns',
      keywords: 'ruler focus line sioyek',
      iconName: 'ruler',
      onExecute: () => {
        const cur = loadAppearanceSettings();
        cur.readingRulerEnabled = !cur.readingRulerEnabled;
        saveAppearanceSettings(cur);
        state.appearance = cur;
        setToast(`Sioyek Focus Reading Ruler: ${cur.readingRulerEnabled ? 'ON' : 'OFF'}`);
        shell.renderApp();
      },
    },
    // Sidebars & Layout Customization
    {
      id: 'sb:drawer',
      category: 'Themes & Appearance',
      title: 'Open Themes, Custom Palette & Sidebar Studio Drawer',
      subtitle: '16 themes, custom colors, fonts, UI scale, paper tints & sidebar controls',
      iconName: 'palette',
      onExecute: () => shell.openQuickAppearanceDrawerNow(),
    },
    {
      id: 'sb:swap-lib',
      category: 'Sidebars & Layout',
      title: 'Swap Library Left ↔ Right Sidebars',
      subtitle: 'Move Filter Explorer to right and Document Metadata to left (or back)',
      keywords: 'sidebar move swap reshape library left right',
      iconName: 'swap_h',
      onExecute: () => {
        swapViewSidebars('library');
        shell.openToolMdiTab('library');
        setToast('Swapped Library Left ↔ Right sidebars');
      },
    },
    {
      id: 'sb:swap-reader',
      category: 'Sidebars & Layout',
      title: 'Swap PDF Reader Left ↔ Right Sidebars',
      subtitle: 'Swap Discovery InfoBar and Document Metadata / Annotations panel',
      keywords: 'sidebar move swap reshape reader left right',
      iconName: 'swap_h',
      onExecute: () => {
        swapViewSidebars('reader');
        shell.renderApp();
        setToast('Swapped PDF Reader Left ↔ Right sidebars');
      },
    },
    {
      id: 'sb:reset-all',
      category: 'Sidebars & Layout',
      title: 'Reset All Sidebar Widths, Section Orders & Dock Positions',
      subtitle: 'Restore default Classic Qiqqa sidebar proportions across Home, Library & Reader',
      keywords: 'sidebar reset default width dock',
      iconName: 'sync',
      onExecute: () => {
        resetAllSidebarLayouts();
        shell.renderApp();
        setToast('Reset all sidebars to default widths and positions');
      },
    },
    // Paper Tints (all 7!)
    ...(
      [
        ['white', 'Crisp White Paper'],
        ['cream', 'Warm Cream Paper Tint'],
        ['sepia', 'Archival Sepia Paper Tint'],
        ['sage', 'Eye-Care Botanical Sage Paper Tint'],
        ['mist', 'Cool Daylight Mist Paper Tint'],
        ['dark_invert', 'Night Inverted PDF Contrast'],
        ['oled_dim', 'OLED Dimmed Low-Glare Paper'],
      ] as const
    ).map(([tintId, label]) => ({
      id: `tint:${tintId}`,
      category: 'Themes & Appearance' as const,
      title: `Set PDF Paper Comfort: ${label}`,
      subtitle: 'Reduces glare on PDF pages while preserving true highlight colors',
      keywords: `paper tint ${tintId} pdf comfort`,
      iconName: 'palette' as const,
      onExecute: () => {
        const cur = loadAppearanceSettings();
        cur.pdfPaperTint = tintId;
        saveAppearanceSettings(cur);
        state.appearance = cur;
        shell.renderApp();
        setToast(`Applied ${label}`);
      },
    })),
    // Every theme: Looseleaf, Classic and the Theme Gallery.
    ...ALL_THEMES.map((t) => ({
      id: `theme:${t.id}`,
      category: 'Themes & Appearance' as const,
      title: `Switch Theme: ${t.name}`,
      subtitle: `${t.category} · ${t.scheme === 'dark' ? 'Dark Low-Light' : 'Daylight / Warm'}`,
      keywords: `theme color appearance ${t.name.toLowerCase()} ${t.category.toLowerCase()} ${t.skin ?? ''} ${(t.blurb ?? '').toLowerCase()}`,
      iconName: 'palette' as const,
      onExecute: () => {
        const cur = loadAppearanceSettings();
        cur.themeId = t.id;
        saveAppearanceSettings(cur);
        state.appearance = cur;
        state.qConfig.darkMode = t.scheme === 'dark';
        state.theme = t.scheme === 'dark' ? 'dark' : 'qiqqa';
        shell.renderApp();
        setToast(`Activated Theme: ${t.name}`);
      },
    })),
    ...buildV11PaletteActions(),
  ];
  return filterHiddenSuiteActions(actions);
}

export function buildNamedLayoutMenuEntries(): PopupMenuEntry[] {
  const layouts = loadNamedLayouts();
  const out: PopupMenuEntry[] = [
    { kind: 'separator' },
    { kind: 'header', label: 'Saved layouts' },
    {
      label: 'Save current layout as…',
      iconName: 'bookmark',
      shortcut: chordLabel('saveNamedLayout'),
      onClick: () => shell.saveCurrentLayoutNow(),
    },
  ];
  for (const l of layouts) {
    out.push({ label: `Restore “${l.name}”`, iconName: 'split', onClick: () => shell.applyNamedLayoutNow(l.name) });
  }
  return out;
}

function buildV11PaletteActions(): PaletteActionItem[] {
  const cat = 'v1.1.0 Studio & Submission' as const;
  const actions: PaletteActionItem[] = [
    {
      id: 'v11:submission-desk',
      category: cat,
      title: 'Submission Desk: journal compliance, milestones & writing streaks',
      subtitle: 'Word/abstract limits, anonymization audit, citation cross-check, back-planned deadlines',
      keywords: 'journal compliance amr amj smj nature science anonymize word limit abstract deadline streak velocity review packet',
      shortcut: chordLabel('submissionDesk'),
      iconName: 'lint',
      onExecute: (ev) => shell.openSubmissionDeskNow(ev.shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'v11:unified-vault',
      category: cat,
      title: 'Unified Studio Vault: backup & restore everything',
      subtitle: 'One file with library, annotations and every suite (Obsidian, Notion, Anki, Writer, Galaxy…)',
      keywords: 'backup restore export import vault sqlite persistence bundle',
      shortcut: chordLabel('unifiedVault'),
      iconName: 'lock',
      onExecute: () => shell.openUnifiedVaultNow(),
    },
    {
      id: 'v11:open-discovery',
      category: cat,
      title: 'Open Discovery: OpenAlex, Crossref, Semantic Scholar, arXiv, PubMed, Unpaywall',
      subtitle: 'Search only on demand; results cached locally and filterable offline',
      keywords: 'openalex semantic scholar arxiv pubmed unpaywall doi enrich discovery open access',
      iconName: 'globe',
      onExecute: (ev) => shell.openOpenDiscoveryNow(ev.shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'v11:lookup-details',
      category: cat,
      title: 'Look up details of the selected record (Crossref + OpenAlex)',
      subtitle: 'By its DOI, a DOI printed in its PDF, or its title; review before applying',
      keywords: 'find metadata enrich doi crossref openalex bibtex details lookup',
      iconName: 'globe',
      onExecute: () => {
        const doc = getSelectedDoc();
        if (doc) openReferenceLookup(doc);
        else setToast('Select a record in the Library first.');
      },
    },
    {
      id: 'v11:lookup-incomplete',
      category: cat,
      title: 'Fill in missing details for incomplete records',
      subtitle: 'Fills only empty fields, only for exact DOI or near-certain title matches',
      keywords: 'bulk metadata missing doi year authors crossref openalex enrich all',
      iconName: 'globe',
      onExecute: () => void lookupDetailsForIncompleteRecords(),
    },
    {
      id: 'v11:research-sync',
      category: cat,
      title: 'Research Sync: how highlights, tags & citekeys propagate',
      subtitle: 'Rules + journal for Obsidian notes, Synthesis Matrix, Anki, Notion and Writer',
      keywords: 'event bus propagate sync provenance highlight citekey rename literature note',
      iconName: 'sync',
      onExecute: () => openResearchSyncPanel(),
    },
    {
      id: 'v11:customize-workspace',
      category: cat,
      title: 'Customize Workspace: toolbar, pinned tools, hidden suites',
      subtitle: 'Streamlined / Standard / Full Expert toolbars and a pinned tools bar',
      keywords: 'customize toolbar pin hide suites density streamlined expert',
      shortcut: chordLabel('customizeWorkspace'),
      iconName: 'settings',
      onExecute: () => shell.openCustomizeWorkspaceNow('toolbar'),
    },
    {
      id: 'v11:library-layout',
      category: cat,
      title: loadZoteroLayoutPrefs().layout === 'zotero' ? 'Library layout: switch to Folio (default)' : 'Library layout: switch to Zotero-familiar',
      subtitle: 'Collections tree with tag selector, items with child rows, and an item pane with sections',
      keywords: 'zotero layout three pane collections tag selector item pane familiar switch folio',
      iconName: 'settings',
      onExecute: () => void toggleLibraryLayout(),
    },
    {
      id: 'v11:advanced-search',
      category: cat,
      title: 'Advanced search…',
      subtitle: 'Build a library search from conditions (any field, tags, collections, full text) and save it as a smart collection',
      keywords: 'advanced search conditions saved search smart collection zotero query builder',
      iconName: 'search',
      onExecute: () => openAdvancedSearchNow(),
    },
    ...QUICK_SEARCH_MODES.map((m): PaletteActionItem => ({
      id: `v11:search-mode-${m.id}`,
      category: cat,
      title: `Library search mode: ${m.label}${loadQuickSearchPrefs().mode === m.id ? ' (in use)' : ''}`,
      subtitle: m.hint,
      keywords: 'search mode quick search everything full text all fields title creator year zotero',
      iconName: 'search',
      onExecute: () => setQuickSearchModeNow(m.id),
    })),
    {
      id: 'v11:keyboard-shortcuts',
      category: cat,
      title: 'Keyboard Shortcuts: presets & conflict check',
      subtitle: 'Classic Qiqqa, Vim/Sioyek, Obsidian/VS Code or Zotero, plus your own chords',
      keywords: 'keyboard shortcuts keymap vim obsidian zotero hotkeys rebind',
      iconName: 'command',
      onExecute: () => shell.openCustomizeWorkspaceNow('shortcuts'),
    },
    {
      id: 'v11:toolbar-mode',
      category: cat,
      title: `Cycle toolbar density (now: ${TOOLBAR_MODES.find((m) => m.id === loadUiCustomization().toolbarMode)?.label ?? 'Standard'})`,
      subtitle: 'Streamlined → Standard → Full Expert',
      keywords: 'toolbar density mode streamlined standard expert compact',
      shortcut: chordLabel('cycleToolbarMode'),
      iconName: 'ruler',
      onExecute: () => shell.cycleToolbarModeNow(),
    },
    {
      id: 'v11:save-layout',
      category: cat,
      title: 'Save current split layout…',
      subtitle: 'Name the tabs and splitter positions to restore later',
      keywords: 'layout save split pane workspace named',
      shortcut: chordLabel('saveNamedLayout'),
      iconName: 'bookmark',
      onExecute: () => shell.saveCurrentLayoutNow(),
    },
  ];
  for (const l of loadNamedLayouts()) {
    actions.push({
      id: `v11:layout:${l.name}`,
      category: cat,
      title: `Restore layout: ${l.name}`,
      subtitle: `${l.layout.tabs.length} tab(s) · ${l.savedAt > 0 ? `saved ${new Date(l.savedAt).toLocaleDateString()}` : 'save date unknown'}`,
      keywords: `layout restore ${l.name.toLowerCase()}`,
      iconName: 'split',
      onExecute: () => shell.applyNamedLayoutNow(l.name),
    });
  }
  return actions;
}
