// Feature Atlas (every suite and tool in one searchable list) and global Quick Capture.

import { setToast, state } from './app_state';
import { requirePaper } from './main_paper_selection';
import { captureHomeTask, keepTaskOnHome } from './focus_tasks';
import {
  openGlobalQuickCaptureModal,
  recordResearchActivityPulse,
} from './home_library_reader_pro';
import { LEAD_CORE_FEATURE_CATALOG, openFeatureAtlasModal, type AtlasFeatureItem } from './feature_atlas';
import { shell } from './app_shell';
import { buildPaletteActions } from './main_palette';
import type { PaletteActionItem } from './command_palette';
import { HOME_HUB_STORAGE_KEY, pendingTaskActivity, retryTaskActivity, type ResearchTodoItem } from './qiqqa_start_hub_state';
import { openResearchSyncPanel } from './research_bus';
import {
  CPU_AI_LAB_FEATURE_CATALOG,
  KNOWLEDGE_SUITE_FEATURE_CATALOG,
  OFFICE_STATS_FEATURE_CATALOG,
  SHELF3D_GALAXY_FEATURE_CATALOG,
  V11_STUDIO_FEATURE_CATALOG,
} from './suite_catalogs';
import { withSuite } from './suite_loader';

// Share the command palette's launch behavior and suite preferences. Only include
// navigation actions here. Editing, import and sync commands stay in the palette.
const tools = new Set([
  'power:clip-stack', 'power:matrix', 'power:discourse', 'nav:incite', 'nav:brainstorm',
  'nav:split-studio', 'nav:word', 'nav:sheet', 'nav:ink', 'nav:review', 'nav:settings',
]);

function buildCombinedFeatureAtlasItems(actions: PaletteActionItem[]): AtlasFeatureItem[] {
  const out: AtlasFeatureItem[] = actions.map((action) => ({
    id: action.id,
    suite: action.id.startsWith('research:') ? 'Research Studio' : 'Workspace tools',
    title: action.title.replace(/^Research Studio · /, '').replace(/^Open /, ''),
    detail: action.subtitle,
    keywords: action.keywords,
    targetTab: action.id,
  }));
  out.push(...LEAD_CORE_FEATURE_CATALOG);
  for (const item of V11_STUDIO_FEATURE_CATALOG) {
    out.push({ ...item, suite: 'Submission and sync' });
  }
  for (const item of SHELF3D_GALAXY_FEATURE_CATALOG) {
    const targetTab = item.category.includes('Citation')
      ? 'citation_galaxy'
      : item.category.includes('Topographic')
        ? 'topo_islands'
        : 'shelf3d';
    out.push({
      id: item.id.toUpperCase(),
      suite: `3D Shelf and Galaxy · ${item.category}`,
      title: item.title,
      detail: 'Explore your papers locally.',
      targetTab,
    });
  }
  for (const item of CPU_AI_LAB_FEATURE_CATALOG) {
    out.push({
      id: item.id.toUpperCase(),
      suite: `Local AI and Copilot · ${item.category}`,
      title: item.title,
      detail: 'Runs on your CPU with optional local model support.',
      targetTab: 'cpu_ai',
    });
  }
  for (const item of KNOWLEDGE_SUITE_FEATURE_CATALOG) {
    const targetTab = item.id.startsWith('not-')
      ? 'notion'
      : item.id.startsWith('ank-')
        ? 'anki'
        : 'obsidian';
    out.push({
      id: item.id.toUpperCase(),
      suite: `Knowledge Suites · ${item.category}`,
      title: item.title,
      detail: targetTab === 'notion' ? 'Open database and board tools.' : targetTab === 'anki' ? 'Open study decks.' : 'Open Markdown notes.',
      targetTab,
    });
  }
  for (const item of OFFICE_STATS_FEATURE_CATALOG) {
    const targetTab = item.id.startsWith('c-')
      ? 'calc'
      : item.id.startsWith('s-')
        ? 'slides'
        : item.id.startsWith('p-')
          ? 'prisma_stats'
          : 'writer';
    out.push({
      id: item.id.toUpperCase(),
      suite: `Academic Office & Stats · ${item.category}`,
      title: item.title,
      detail: `Open ${({ calc: 'Calc', writer: 'Writer Pro', slides: 'Slides', prisma_stats: 'PRISMA and statistics' })[targetTab]}.`,
      targetTab,
    });
  }
  return out;
}

export function openFeatureAtlasNow() {
  const actions = buildPaletteActions().filter((a) => a.id.startsWith('research:') || tools.has(a.id));
  openFeatureAtlasModal({
    allFeatures: buildCombinedFeatureAtlasItems(actions),
    onLaunchTarget: (target) => {
      const command = actions.find((a) => a.id === target);
      if (command) return command.onExecute({ shiftKey: false, altKey: false });
      switch (target) {
        case 'appearance_drawer':
          shell.openQuickAppearanceDrawerNow();
          break;
        case 'quick_capture':
          openQuickCaptureNow();
          break;
        case 'start':
          shell.openToolMdiTab('start');
          break;
        case 'library':
          shell.openToolMdiTab('library');
          break;
        case 'reader': {
          const paper = requirePaper();
          if (paper) shell.openDocInReader(paper.id);
          else if (!state.docs.length && state.tab !== 'library') {
            shell.openToolMdiTab('library');
            setToast('Add a paper to your library to start reading.');
          }
          break;
        }
        case 'journals':
          shell.openToolMdiTab('journals', 'ABDC & Nature/Science Pool', 'journal');
          break;
        case 'shelf3d':
        case 'topo_islands':
        case 'citation_galaxy':
          shell.openShelf3dSuiteNow(target);
          break;
        case 'cpu_ai':
          shell.openCpuAiLabNow();
          break;
        case 'submission_desk':
          shell.openSubmissionDeskNow();
          break;
        case 'open_discovery':
          shell.openOpenDiscoveryNow();
          break;
        case 'vault':
          shell.openUnifiedVaultNow();
          break;
        case 'research_sync':
          openResearchSyncPanel();
          break;
        case 'customize':
          shell.openCustomizeWorkspaceNow('toolbar');
          break;
        case 'shortcuts':
          shell.openCustomizeWorkspaceNow('shortcuts');
          break;
        case 'obsidian':
        case 'notion':
        case 'anki':
          shell.openKnowledgeSuiteNow(target);
          break;
        case 'writer':
        case 'calc':
        case 'slides':
        case 'prisma_stats':
          shell.openOfficeStatsLabNow(target);
          break;
        default:
          shell.openToolMdiTab('start');
      }
    },
  });
}

export async function appendQuickCaptureToVaultLazy(
  text: string,
  kind: Parameters<typeof import('./knowledge_productivity_suites').appendQuickCaptureToVault>[1],
  homeTask?: ResearchTodoItem,
  onBlocked?: (message: string) => void,
): Promise<boolean> {
  try {
    const saved = await withSuite('knowledge', (k) => k.appendQuickCaptureToVault(text, kind, homeTask, undefined, onBlocked));
    if (!saved) setToast('Quick Capture could not save to the knowledge suite.');
    return saved;
  } catch (error) {
    setToast(`Quick Capture could not open the knowledge suite. ${String(error)}`);
    return false;
  }
}

export function openQuickCaptureNow() {
  openGlobalQuickCaptureModal({
    docs: state.docs,
    onSendToObsidian: (md) => appendQuickCaptureToVaultLazy(md, 'fleeting_note'),
    onRecordActivity: recordResearchActivityPulse,
    taskStorageKey: HOME_HUB_STORAGE_KEY,
    pendingTaskActivity,
    retryTaskActivity,
    onKeepHomeOnly: async (id, text) => {
      const result = await keepTaskOnHome(id, text);
      if (state.tab === 'start') shell.renderWorkspace();
      return result;
    },
    onAddTodo: async (taskText, retryId, confirmationOnly, boardId) => {
      let reason = '';
      const result = await captureHomeTask(taskText, (task) =>
        appendQuickCaptureToVaultLazy(task.text, 'kanban_task', task, (message) => { reason = message; }),
        retryId, confirmationOnly, boardId);
      if (result.status !== 'home-failed' && state.tab === 'start') shell.renderWorkspace();
      return reason && result.status === 'board-failed' ? { ...result, reason } : result;
    },
    onToast: setToast,
  });
}
