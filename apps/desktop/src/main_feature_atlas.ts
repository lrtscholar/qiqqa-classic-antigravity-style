// Feature Atlas (every suite and tool in one searchable list) and global Quick Capture.

import { setToast, state } from './app_state';
import { localYmd } from './date_local';
import {
  LEAD_CORE_FEATURE_CATALOG,
  openFeatureAtlasModal,
  openGlobalQuickCaptureModal,
  recordResearchActivityPulse,
} from './home_library_reader_pro';
import type { AtlasFeatureItem } from './home_library_reader_pro';
import { shell } from './app_shell';
import { loadHomeHubState, saveHomeHubState } from './qiqqa_start';
import { openResearchSyncPanel } from './research_bus';
import {
  CPU_AI_LAB_FEATURE_CATALOG,
  KNOWLEDGE_SUITE_FEATURE_CATALOG,
  OFFICE_STATS_FEATURE_CATALOG,
  SHELF3D_GALAXY_FEATURE_CATALOG,
  V11_STUDIO_FEATURE_CATALOG,
} from './suite_catalogs';
import { withSuite } from './suite_loader';

function buildCombinedFeatureAtlasItems(): AtlasFeatureItem[] {
  const out: AtlasFeatureItem[] = [...LEAD_CORE_FEATURE_CATALOG];
  for (const item of V11_STUDIO_FEATURE_CATALOG) {
    out.push({ ...item, suite: 'v1.1.0 Studio & Submission' });
  }
  for (const item of SHELF3D_GALAXY_FEATURE_CATALOG) {
    const targetTab = item.category.includes('Citation')
      ? 'citation_galaxy'
      : item.category.includes('Topographic')
        ? 'topo_islands'
        : 'shelf3d';
    out.push({
      id: item.id.toUpperCase(),
      suite: `3D Shelf & Citation Galaxy · ${item.category}`,
      title: item.title,
      detail: `${item.category} — runs locally`,
      targetTab,
    });
  }
  for (const item of CPU_AI_LAB_FEATURE_CATALOG) {
    out.push({
      id: item.id.toUpperCase(),
      suite: `Local CPU Semantic AI & Copilot · ${item.category}`,
      title: item.title,
      detail: `${item.category} — runs on your CPU; optional local Ollama/llama.cpp`,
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
      detail: `${item.category} — Integrated local-first Obsidian / Notion / Anki FSRS-6 workflow`,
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
      detail: `${item.category} — writing, statistics, slides and meta-analysis`,
      targetTab,
    });
  }
  return out;
}

export function openFeatureAtlasNow() {
  openFeatureAtlasModal({
    allFeatures: buildCombinedFeatureAtlasItems(),
    onLaunchTarget: (target) => {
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
        case 'reader':
          shell.openDocInReader(state.selectedDocId || state.docs[0]?.id || '');
          break;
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

export function appendQuickCaptureToVaultLazy(
  text: string,
  kind: Parameters<typeof import('./knowledge_productivity_suites').appendQuickCaptureToVault>[1]
) {
  void withSuite('knowledge', (k) => k.appendQuickCaptureToVault(text, kind));
}

export function openQuickCaptureNow() {
  openGlobalQuickCaptureModal({
    docs: state.docs,
    onSendToObsidian: (md) => {
      appendQuickCaptureToVaultLazy(md, 'fleeting_note');
      recordResearchActivityPulse(2);
      setToast('Sent Quick-Capture note into Obsidian Vault (00 Inbox / Fleeting).');
    },
    onAddTodo: (taskText) => {
      const hh = loadHomeHubState();
      const linkedCitekeys = Array.from(taskText.matchAll(/@([a-zA-Z0-9_-]+)/g)).map(
        (m) => m[1]
      );
      hh.todos.unshift({
        id: `td-${Date.now()}`,
        text: taskText,
        done: false,
        priority: 'medium',
        milestone: 'Quick Capture',
        dueDate: '',
        linkedCitekeys,
        createdAt: localYmd(),
      });
      saveHomeHubState(hh);
      appendQuickCaptureToVaultLazy(taskText, 'kanban_task');
      recordResearchActivityPulse(1);
      if (state.tab === 'start') shell.renderWorkspace();
    },
    onToast: setToast,
  });
}
