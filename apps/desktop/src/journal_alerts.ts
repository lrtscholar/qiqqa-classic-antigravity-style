// A mounted Journal Radar pane. Search and pagination only update the results region.
import type { DocRecord } from './bridge';
import { type JournalAlertsPersistedState, type JournalWorkItemDto, RESEARCH_FIELDS } from './journal_catalog';
import { journalStateForEditing, onJournalUpdate } from './journal_pool_state';
import { filterDownloadedPoolSync } from './journal_pool_filter';
import { warmPoolIndex } from './journal_pool_index';
import { presetNewCounter } from './journal_preset_counts';
import {
  captureJournalFocus, focusArticle, type JournalFocus, PAGE_SIZE, restoreJournalFocus, survivingIndex,
  visitBoundary, wireJournalTriage,
} from './journal_triage';
import { wireJournalAlerts } from './journal_alerts_wiring';
import { renderJournalAlertsView } from './journal_alerts_view';
import { updateJournalResults } from './journal_results';
import { mountFeedsPanel } from './feeds_panel';

export interface JournalWatchCallbacks {
  docs: DocRecord[];
  ezProxyPrefix?: string;
  onAddWorkToLibrary: (work: JournalWorkItemDto) => Promise<boolean>;
  onAddWorksToLibrary?: (works: JournalWorkItemDto[]) => Promise<Array<{ added: boolean }>>;
  onOpenExistingDoc: (docId: string) => void;
  onAddByIdentifier?: (identifier: string) => Promise<{ ok: boolean; message: string }>;
  onToast: (msg: string) => void;
  onBadgeChanged?: () => void;
}

export interface JournalPanel {
  root: HTMLElement;
  cb: JournalWatchCallbacks;
  st: JournalAlertsPersistedState;
  syncingNow: boolean;
  draftAlertInput: string;
  draftAuthorWatch: string;
  dirSearch: string;
  selected: Set<string>;
  filtered: JournalWorkItemDto[];
  page: number;
  rows: JournalWorkItemDto[];
  rowOffset: number;
  refresh: () => void;
  search: () => void;
  showPage: (page: number, focus?: number) => void;
}

const fieldIds = RESEARCH_FIELDS.map((f) => f.id);

function filterSignature(st: JournalAlertsPersistedState): string {
  return JSON.stringify([st.activeFieldId === 'saved_alerts' ? st.activeAlertId : '', st.activeFieldId,
    st.selectedJournalIssn, st.rankFilter, st.statusFilter, st.sortBy, st.yearMinFilter,
    st.minCitationsFilter, st.subView, st.searchQuery, st.withinQuery, st.withinIssns]);
}

export function renderJournalAlertsTab(container: HTMLElement, cb: JournalWatchCallbacks) {
  const root = document.createElement('div');
  root.className = 'jw-radar';
  container.replaceChildren(root);

  const countPresets = presetNewCounter(fieldIds);
  const panel: JournalPanel = {
    root, cb, st: journalStateForEditing(), syncingNow: false, draftAlertInput: '', draftAuthorWatch: '',
    dirSearch: '', selected: new Set(), filtered: [], page: 0, rows: [], rowOffset: 0,
    refresh: () => draw(),
    search: () => {
      panel.page = 0;
      lastFilters = filterSignature(panel.st);
      panel.filtered = filterDownloadedPoolSync(panel.st, cb.docs);
      updateJournalResults(panel, false);
    },
    showPage: (page, focus) => {
      panel.page = Math.max(0, Math.min(page, Math.ceil(panel.filtered.length / PAGE_SIZE) - 1));
      updateJournalResults(panel, false);
      if (focus != null) focusArticle(root, focus);
    },
  };

  let lastFilters = '';
  function draw(bookmark = captureJournalFocus(root)) {
    const { st } = panel;
    warmPoolIndex(st.localPool);
    const filters = filterSignature(st);
    const reset = filters !== lastFilters;
    lastFilters = filters;
    panel.filtered = filterDownloadedPoolSync(st, cb.docs);
    const index = survivingIndex(bookmark, panel.filtered);
    if (index >= 0) panel.page = Math.floor(index / PAGE_SIZE);
    else if (reset) panel.page = 0;
    panel.page = Math.max(0, Math.min(panel.page, Math.ceil(panel.filtered.length / PAGE_SIZE) - 1));

    if (panel.selected.size) {
      const present = new Set(st.localPool.map((it) => it.doi));
      for (const doi of panel.selected) if (!present.has(doi)) panel.selected.delete(doi);
    }
    const counts = st.subView === 'stream' ? countPresets(st, cb.docs, visitBoundary()) : {};
    renderJournalAlertsView(panel, counts);
    if (st.subView === 'stream') updateJournalResults(panel, true);
    const feedsHost = root.querySelector<HTMLElement>('#jw-feeds-host');
    if (st.subView === 'feeds' && feedsHost) mountFeedsPanel(feedsHost, cb);
    restoreJournalFocus(root, bookmark, index, reset);
  }

  const unsubscribe = onJournalUpdate((kind) => {
    if (!root.isConnected) return unmount();
    const latest = journalStateForEditing();
    if (kind === 'query') {
      // Don't steal a local caret. When a peer narrows the list around a
      // focused article, use the same handoff as a star, hide or bulk edit.
      const search = root.querySelector<HTMLInputElement>('#jw-instant-search');
      if (!search || search === document.activeElement || latest.searchQuery === panel.st.searchQuery) return;
    }
    panel.st = latest;
    draw();
  });
  function unmount() {
    unsubscribe();
    lifetime.disconnect();
  }
  // Release the mounted pane, its library and filtered results on dock or shell replacement.
  // Observe only direct children of the ancestors, never the frequently changing card subtree.
  const lifetime = new MutationObserver(() => { if (!root.isConnected) unmount(); });
  for (let parent: HTMLElement | null = container; parent; parent = parent.parentElement) {
    lifetime.observe(parent, { childList: true });
  }
  root.addEventListener('jw-restore-focus', (e) => draw((e as CustomEvent<JournalFocus>).detail));
  wireJournalTriage(root, (index) => {
    if (index < 0 || index >= panel.filtered.length) return;
    const page = Math.floor(index / PAGE_SIZE);
    if (page === panel.page) focusArticle(root, index);
    else panel.showPage(page, index);
  });
  wireJournalAlerts(panel);
  draw();
}

export * from './journal_catalog';
export * from './journal_pool_state';
export * from './journal_pool_filter';
export * from './journal_pool_sync';
export * from './journal_pool_export';
