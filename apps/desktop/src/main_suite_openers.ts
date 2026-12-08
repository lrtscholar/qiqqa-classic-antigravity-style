// Shell openers for the lazy suites (3D shelf, CPU AI lab, knowledge, office/stats), the v1.1 studio tabs and named workspace layouts.

import { openToolMdiTab } from './main_shell_actions';
import { setToast, state } from './app_state';
import { buildPaletteActions } from './main_palette';
import { type IconName } from './icons';
import { type DockLayoutState, type DockLocation } from './qiqqa_dock_layout';
import { recordResearchActivityPulse } from './home_library_reader_pro';
import type { MainStudioSubTab } from './shelf3d_and_galaxy';
import type { KnowledgeSubSuite } from './knowledge_productivity_suites';
import type { OfficeStatsSubSuite } from './academic_office_and_stats_lab';
import { openStudioVaultDialog } from './studio_vault';
import {
  loadNamedLayouts,
  loadUiCustomization,
  openCustomizeWorkspaceDialog,
  promptLayoutName,
  saveNamedLayout,
  saveUiCustomization,
} from './ui_customization';
import { nextToolbarMode, sanitizeNamedLayout, TOOLBAR_MODES } from './ui_customization_core';
import { shell } from './app_shell';

// ============================================================================
// Classic Qiqqa MainWindow Shell (`MainWindow.xaml`: DualTabbedLayout + StatusBar)
// ============================================================================

let pendingShelf3dSub: MainStudioSubTab | undefined;
let pendingKnowledgeSub: KnowledgeSubSuite | undefined;
let pendingOfficeSub: OfficeStatsSubSuite | undefined;

/** Sub-suite requested by the last open*Now call, consumed once when its pane renders. */
export function takePendingShelf3dSub(): MainStudioSubTab | undefined {
  const sub = pendingShelf3dSub;
  pendingShelf3dSub = undefined;
  return sub;
}
export function takePendingKnowledgeSub(): KnowledgeSubSuite | undefined {
  const sub = pendingKnowledgeSub;
  pendingKnowledgeSub = undefined;
  return sub;
}
export function takePendingOfficeSub(): OfficeStatsSubSuite | undefined {
  const sub = pendingOfficeSub;
  pendingOfficeSub = undefined;
  return sub;
}

export function openShelf3dSuiteNow(sub?: MainStudioSubTab, targetLocation?: DockLocation) {
  pendingShelf3dSub = sub;
  recordResearchActivityPulse(1);
  const title =
    sub === 'citation_galaxy'
      ? 'Citation Galaxy & Litmaps'
      : sub === 'topo_islands'
        ? 'Topic Islands 2.5D'
        : '3D Shelf & Cover-Flow';
  openToolMdiTab('shelf3d', title, 'citations', targetLocation);
}

export function openCpuAiLabNow(targetLocation?: DockLocation) {
  recordResearchActivityPulse(1);
  openToolMdiTab('cpu_ai', 'CPU Embedding & Copilot', 'sparkles', targetLocation);
}

export function openKnowledgeSuiteNow(
  sub: KnowledgeSubSuite = 'obsidian',
  targetLocation?: DockLocation
) {
  pendingKnowledgeSub = sub;
  recordResearchActivityPulse(1);
  const title =
    sub === 'obsidian'
      ? 'Obsidian Vault & Dataview'
      : sub === 'notion'
        ? 'Notion Research DBs'
        : 'Anki & FSRS-6 Studio';
  openToolMdiTab(
    'knowledge_suite',
    title,
    sub === 'anki' ? 'cards' : 'notes',
    targetLocation
  );
}

export function openOfficeStatsLabNow(
  sub: OfficeStatsSubSuite = 'writer',
  targetLocation?: DockLocation
) {
  pendingOfficeSub = sub;
  recordResearchActivityPulse(1);
  const title =
    sub === 'writer'
      ? 'Academic Writer Pro'
      : sub === 'calc'
        ? 'Calc Statistical Sheet'
        : sub === 'slides'
          ? 'Impress Slides & Poster'
          : 'PRISMA 2020 & StatCheck';
  const ic: IconName =
    sub === 'calc' ? 'sheet' : sub === 'prisma_stats' ? 'chart' : 'word';
  openToolMdiTab('office_stats', title, ic, targetLocation);
}

// ============================================================================
// v1.1.0 Studio unification: vault, open discovery, submission desk, workspace customization
// ============================================================================

export function openUnifiedVaultNow() {
  openStudioVaultDialog({
    buildLibraryPayload: () => {
      const activeLib = state.libraries.find((l) => l.id === state.activeLibraryId);
      return {
        format: 'qiqqa-bundle-v6',
        exportedAt: new Date().toISOString(),
        library: activeLib ?? { id: state.activeLibraryId, title: 'Bundle Library', description: '' },
        docs: state.docs.map((d) => ({ ...d, localPdfBytes: undefined })),
        docExtras: state.docExtras,
        brainstorm: { nodes: state.canvasNodes, edges: state.canvasEdges },
      };
    },
    librarySummary: () => ({
      papers: state.docs.length,
      annotatedPapers: state.docs.filter((d) => {
        const ex = state.docExtras[d.id] as { highlights?: unknown[]; boxAnnotations?: unknown[]; notes?: string } | undefined;
        // Highlights stored in the record's excerpt (as the sample papers have) count too.
        const excerptHighlights = /class="[^"]*\bhl-span\b/.test(d.excerpt_html ?? '');
        return excerptHighlights || Boolean(ex && ((ex.highlights?.length ?? 0) > 0 || (ex.boxAnnotations?.length ?? 0) > 0 || (ex.notes ?? '').trim()));
      }).length,
    }),
    onToast: setToast,
  });
}

export function openOpenDiscoveryNow(targetLocation?: DockLocation) {
  recordResearchActivityPulse(1);
  openToolMdiTab('open_discovery', 'Open Discovery', 'globe', targetLocation);
}

export function openSubmissionDeskNow(targetLocation?: DockLocation) {
  recordResearchActivityPulse(1);
  openToolMdiTab('submission_desk', 'Submission Desk', 'lint', targetLocation);
}

export function openCustomizeWorkspaceNow(tab: 'toolbar' | 'suites' | 'shortcuts' = 'toolbar') {
  openCustomizeWorkspaceDialog(
    { actions: buildPaletteActions(), onChanged: () => shell.renderApp(), onToast: setToast },
    tab
  );
}

export function applyNamedLayoutNow(name: string) {
  const entry = loadNamedLayouts().find((l) => l.name === name);
  if (!entry) return;
  const clean = sanitizeNamedLayout(entry.layout, new Set(state.docs.map((d) => d.id)));
  state.dockLayout = clean as unknown as DockLayoutState;
  for (const t of state.dockLayout.tabs) {
    if (t.docId && !state.openTabDocIds.includes(t.docId)) state.openTabDocIds.push(t.docId);
  }
  const focusedId = state.dockLayout.activeTabByGroup[state.dockLayout.focusedGroup];
  state.tab = state.dockLayout.tabs.find((t) => t.id === focusedId)?.kind ?? 'start';
  shell.renderApp();
  setToast(`Restored layout "${entry.name}"`);
}

export function saveCurrentLayoutNow() {
  promptLayoutName((name) => {
    saveNamedLayout(name, state.dockLayout);
    setToast(`Saved layout "${name}" · restore it from Split ▾ or the command palette`);
    shell.renderApp();
  });
}

export function cycleToolbarModeNow() {
  const c = loadUiCustomization();
  c.toolbarMode = nextToolbarMode(c.toolbarMode);
  saveUiCustomization(c);
  shell.renderApp();
  setToast(`Toolbar: ${TOOLBAR_MODES.find((m) => m.id === c.toolbarMode)?.label}`);
}
