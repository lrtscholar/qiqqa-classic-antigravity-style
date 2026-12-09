// Journal Alerts event wiring: filters, read/star state, watched authors and topics, directory search, batch import and Crossref sync.

import { openExternal } from './open_external';
import { copyTextReporting } from './copy_text';
import {
  FLAGSHIP_JOURNALS,
  type JournalWorkItemDto,
  type PoolRankFilter,
  type PoolSortMode,
  type PoolStatusFilter,
  type ResearchFieldId,
  type SavedJournalAlert,
} from './journal_catalog';
import {
  downloadTextFile,
  formatPoolAsBibtex,
  formatPoolAsCsv,
  formatPoolAsRis,
} from './journal_pool_export';
import { saveJournalAlertsState, saveJournalQuerySoon } from './journal_pool_state';
import { formatWeeklyDigestMarkdown, weeklyDigest } from './journal_radar';
import {
  describePoolSyncFailure,
  describePoolSyncSuccess,
  searchCrossrefJournalByTitle,
  syncAbdcAndNaturePoolInBackground,
} from './journal_pool_sync';
import { doiUrl } from './doi_url';
import type { JournalAlertsUiState, JournalWatchCallbacks } from './journal_alerts';
import { RESEARCH_FIELDS, type JournalAlertsPersistedState } from './journal_catalog';
import { applyView, describeView, newViewPreset } from './journal_saved_views';

/** Wires the Journal Alerts tab rendered by renderJournalAlertsView. */
export function wireJournalAlerts({
  cb,
  container,
  filtered,
  renderInstant,
  selectedBatchDois,
  st,
  ui,
}: {
  cb: JournalWatchCallbacks;
  container: HTMLElement;
  filtered: JournalWorkItemDto[];
  renderInstant: () => void;
  selectedBatchDois: Set<string>;
  st: JournalAlertsPersistedState;
  ui: JournalAlertsUiState;
}) {
  // Subviews
  container.querySelectorAll<HTMLButtonElement>('[data-jw-subview]').forEach((b) =>
    b.addEventListener('click', () => {
      st.subView = b.dataset.jwSubview as 'stream' | 'directory' | 'digest';
      saveJournalAlertsState(st);
      renderInstant();
    })
  );

  // Tier Rank pills (0ms local pool selection!)
  container.querySelectorAll<HTMLButtonElement>('[data-jw-rank]').forEach((b) =>
    b.addEventListener('click', () => {
      st.rankFilter = b.dataset.jwRank as PoolRankFilter;
      st.subView = 'stream';
      saveJournalAlertsState(st);
      renderInstant();
    })
  );

  // Search box (live instant in-memory filtering while preserving cursor focus!)
  const searchEl = container.querySelector<HTMLInputElement>('#jw-instant-search');
  searchEl?.addEventListener('input', () => {
    const pos = searchEl.selectionStart ?? searchEl.value.length;
    st.searchQuery = searchEl.value;
    saveJournalQuerySoon(st);
    renderInstant();
    const nextEl = container.querySelector<HTMLInputElement>('#jw-instant-search');
    if (nextEl) {
      nextEl.focus();
      nextEl.setSelectionRange(pos, pos);
    }
  });

  container.querySelector<HTMLSelectElement>('#jw-status-filter')?.addEventListener('change', (e) => {
    st.statusFilter = (e.target as HTMLSelectElement).value as PoolStatusFilter;
    saveJournalAlertsState(st);
    renderInstant();
  });
  container.querySelector<HTMLSelectElement>('#jw-year-filter')?.addEventListener('change', (e) => {
    st.yearMinFilter = Number((e.target as HTMLSelectElement).value) || 0;
    saveJournalAlertsState(st);
    renderInstant();
  });
  container.querySelector<HTMLSelectElement>('#jw-cite-filter')?.addEventListener('change', (e) => {
    st.minCitationsFilter = Number((e.target as HTMLSelectElement).value) || 0;
    saveJournalAlertsState(st);
    renderInstant();
  });
  container.querySelector<HTMLSelectElement>('#jw-sort')?.addEventListener('change', (e) => {
    st.sortBy = (e.target as HTMLSelectElement).value as PoolSortMode;
    saveJournalAlertsState(st);
    renderInstant();
  });
  container.querySelector('#jw-reset-filters')?.addEventListener('click', () => {
    st.rankFilter = 'ALL';
    st.activeFieldId = 'ALL_FIELDS';
    st.selectedJournalIssn = '';
    st.searchQuery = '';
    st.statusFilter = 'all';
    st.yearMinFilter = 0;
    st.minCitationsFilter = 0;
    saveJournalAlertsState(st);
    renderInstant();
  });

  // Field & Venue filters (0ms local pool selection!)
  container.querySelectorAll<HTMLButtonElement>('[data-jw-field]').forEach((b) =>
    b.addEventListener('click', () => {
      st.activeFieldId = b.dataset.jwField as ResearchFieldId | 'ALL_FIELDS';
      st.selectedJournalIssn = '';
      st.subView = 'stream';
      saveJournalAlertsState(st);
      renderInstant();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-jw-issn]').forEach((b) =>
    b.addEventListener('click', () => {
      st.selectedJournalIssn = b.dataset.jwIssn ?? '';
      saveJournalAlertsState(st);
      renderInstant();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-jw-jump-venue]').forEach((b) =>
    b.addEventListener('click', () => {
      st.activeFieldId = b.dataset.jwJumpField as ResearchFieldId;
      st.selectedJournalIssn = b.dataset.jwJumpVenue ?? '';
      st.subView = 'stream';
      saveJournalAlertsState(st);
      renderInstant();
    })
  );

  const dirSearchEl = container.querySelector<HTMLInputElement>('#jw-dir-search');
  dirSearchEl?.addEventListener('input', () => {
    const pos = dirSearchEl.selectionStart ?? dirSearchEl.value.length;
    ui.dirSearch = dirSearchEl.value;
    renderInstant();
    const nextDir = container.querySelector<HTMLInputElement>('#jw-dir-search');
    if (nextDir) {
      nextDir.focus();
      nextDir.setSelectionRange(pos, pos);
    }
  });

  // Subscribe stars
  container.querySelectorAll<HTMLButtonElement>('[data-jw-sub]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const fid = b.dataset.jwSub as ResearchFieldId;
      if (st.subscribedFieldIds.includes(fid)) {
        if (st.subscribedFieldIds.length > 1) {
          st.subscribedFieldIds = st.subscribedFieldIds.filter((x) => x !== fid);
        }
      } else {
        st.subscribedFieldIds.push(fid);
      }
      saveJournalAlertsState(st);
      cb.onBadgeChanged?.();
      renderInstant();
    })
  );

  // Author Watchlist
  const authIn = container.querySelector<HTMLInputElement>('#jw-author-input');
  authIn?.addEventListener('input', () => {
    ui.draftAuthorWatch = authIn.value;
  });
  const addWatchedAuthor = () => {
    const v = (authIn?.value ?? ui.draftAuthorWatch).trim();
    if (!v) return;
    if (!st.watchedAuthors.some((x) => x.toLowerCase() === v.toLowerCase())) {
      st.watchedAuthors.push(v);
    }
    ui.draftAuthorWatch = '';
    saveJournalAlertsState(st);
    renderInstant();
  };
  container.querySelector('#jw-add-author')?.addEventListener('click', addWatchedAuthor);
  authIn?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addWatchedAuthor();
  });
  container.querySelectorAll<HTMLButtonElement>('[data-jw-filter-author]').forEach((b) =>
    b.addEventListener('click', () => {
      st.searchQuery = b.dataset.jwFilterAuthor ?? '';
      st.subView = 'stream';
      saveJournalAlertsState(st);
      renderInstant();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-jw-del-author]').forEach((b) =>
    b.addEventListener('click', () => {
      const target = b.dataset.jwDelAuthor!;
      st.watchedAuthors = st.watchedAuthors.filter((x) => x !== target);
      saveJournalAlertsState(st);
      renderInstant();
    })
  );

  // Saved Filter Presets
  container.querySelectorAll<HTMLButtonElement>('[data-jw-alert]').forEach((b) =>
    b.addEventListener('click', () => {
      const al = st.savedAlerts.find((a) => a.id === b.dataset.jwAlert);
      if (al?.kind === 'view' && al.view) {
        // A saved view restores every filter instead of narrowing the pool by itself.
        applyView(st, al.view, RESEARCH_FIELDS.map((f) => f.id));
        saveJournalAlertsState(st);
        renderInstant();
        return;
      }
      st.activeFieldId = 'saved_alerts';
      st.activeAlertId = b.dataset.jwAlert!;
      // The venue buttons are hidden in a preset, so a venue picked earlier must not narrow it unseen.
      st.selectedJournalIssn = '';
      st.subView = 'stream';
      saveJournalAlertsState(st);
      renderInstant();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-jw-del-alert]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = b.dataset.jwDelAlert!;
      st.savedAlerts = st.savedAlerts.filter((a) => a.id !== id);
      if (st.activeFieldId === 'saved_alerts' && st.savedAlerts.length === 0) {
        st.activeFieldId = 'ALL_FIELDS';
      }
      saveJournalAlertsState(st);
      renderInstant();
    })
  );
  const newInputEl = container.querySelector<HTMLInputElement>('#jw-new-input');
  newInputEl?.addEventListener('input', () => {
    ui.draftAlertInput = newInputEl.value;
  });
  const saveNewPreset = async () => {
    const raw = (newInputEl?.value ?? ui.draftAlertInput).trim();
    if (!raw) return;
    ui.draftAlertInput = '';
    const isIssn = /^\d{4}-\d{3}[\dXx]$/.test(raw);
    let newAlert: SavedJournalAlert;
    if (isIssn) {
      newAlert = {
        id: `al-${Date.now()}`,
        label: `ISSN ${raw.toUpperCase()}`,
        kind: 'journal',
        issns: [raw.toUpperCase()],
        createdAtMs: Date.now(),
      };
    } else {
      const hit = await searchCrossrefJournalByTitle(raw);
      newAlert = hit
        ? {
            id: `al-${Date.now()}`,
            label: `${hit.title} (${hit.issn})`,
            kind: 'journal',
            issns: [hit.issn],
            createdAtMs: Date.now(),
          }
        : {
            id: `al-${Date.now()}`,
            label: `Filter: ${raw}`,
            kind: 'keyword',
            issns: [],
            query: raw,
            createdAtMs: Date.now(),
          };
    }
    st.savedAlerts.unshift(newAlert);
    st.activeFieldId = 'saved_alerts';
    st.activeAlertId = newAlert.id;
    saveJournalAlertsState(st);
    cb.onToast(`Saved pool filter preset "${newAlert.label}"`);
    renderInstant();
  };
  container.querySelector('#jw-add-alert')?.addEventListener('click', () => void saveNewPreset());
  newInputEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void saveNewPreset();
  });

  container.querySelector('#jw-save-view')?.addEventListener('click', () => {
    const fieldLabel = (id: string) => RESEARCH_FIELDS.find((f) => f.id === id)?.label ?? id;
    const preset = newViewPreset(st, '', Date.now());
    preset.label = describeView(preset.view!, fieldLabel);
    st.savedAlerts.unshift(preset);
    saveJournalAlertsState(st);
    cb.onToast(`Saved "${preset.label}". Click it to restore these filters.`);
    renderInstant();
  });

  container.querySelector('#jw-restore-dismissed')?.addEventListener('click', () => {
    st.dismissedDois = [];
    saveJournalAlertsState(st);
    renderInstant();
  });

  // Explicit Crossref Batch Sync button (the ONLY place network calls run when user requests fresh sync!)
  container.querySelector('#jw-empty-sync')?.addEventListener('click', () => {
    container.querySelector<HTMLButtonElement>('#jw-sync-pool')?.click();
  });
  container.querySelector('#jw-sync-pool')?.addEventListener('click', async () => {
    if (ui.syncingNow) return;
    ui.syncingNow = true;
    renderInstant();
    const targetIssns =
      st.selectedJournalIssn
        ? [st.selectedJournalIssn]
        : st.activeFieldId !== 'ALL_FIELDS' && st.activeFieldId !== 'saved_alerts'
          ? FLAGSHIP_JOURNALS.filter((j) => j.fieldId === st.activeFieldId).map((j) => j.issn)
          : undefined;
    const res = await syncAbdcAndNaturePoolInBackground(st, { force: true, targetIssns });
    ui.syncingNow = false;
    cb.onBadgeChanged?.();
    cb.onToast(
      res.failed ? describePoolSyncFailure(res) : describePoolSyncSuccess(res)
    );
    if (container.isConnected) renderInstant();
  });

  // Batch selection & import
  container.querySelector<HTMLInputElement>('#jw-select-all-vis')?.addEventListener('change', (e) => {
    const checked = (e.target as HTMLInputElement).checked;
    for (const it of filtered) {
      if (checked) selectedBatchDois.add(it.doi);
      else selectedBatchDois.delete(it.doi);
    }
    renderInstant();
  });
  container.querySelectorAll<HTMLInputElement>('[data-jw-chk]').forEach((chk) =>
    chk.addEventListener('change', () => {
      const doi = chk.dataset.jwChk!;
      if (chk.checked) selectedBatchDois.add(doi);
      else selectedBatchDois.delete(doi);
      renderInstant();
    })
  );
  container.querySelector('#jw-batch-import')?.addEventListener('click', () => {
    const works = Array.from(selectedBatchDois)
      .map((doi) => st.localPool.find((x) => x.doi === doi))
      .filter((w): w is JournalWorkItemDto => !!w);
    selectedBatchDois.clear();
    renderInstant();
    if (!works.length) return;
    const markRead = (done: JournalWorkItemDto[]) => {
      for (const w of done) {
        const d = w.doi.toLowerCase();
        if (!st.readDois.includes(d)) st.readDois.push(d);
      }
      saveJournalAlertsState(st);
      cb.onBadgeChanged?.();
      if (container.isConnected) renderInstant();
    };
    if (cb.onAddWorksToLibrary) {
      // Added one at a time; the callback reports progress and one summary. Only articles that
      // made it into the library are marked read.
      cb.onAddWorksToLibrary(works)
        .then((results) => markRead(works.filter((_, i) => results[i]?.added)))
        .catch((err) => cb.onToast(`Batch import stopped: ${err instanceof Error ? err.message : String(err)}`));
      return;
    }
    for (const work of works) cb.onAddWorkToLibrary(work);
    markRead(works);
    cb.onToast(`Adding ${works.length} selected papers to the Library`);
  });

  // Exports & Digest
  container.querySelector('#jw-export-bib')?.addEventListener('click', () => {
    downloadTextFile('abdc_nature_science_pool.bib', formatPoolAsBibtex(filtered), 'application/x-bibtex');
    cb.onToast(`Exported ${filtered.length} filtered references to BibTeX (.bib)`);
  });
  container.querySelector('#jw-export-ris')?.addEventListener('click', () => {
    downloadTextFile('abdc_nature_science_pool.ris', formatPoolAsRis(filtered), 'application/x-research-info-systems');
    cb.onToast(`Exported ${filtered.length} filtered references to RIS (.ris)`);
  });
  container.querySelector('#jw-export-csv')?.addEventListener('click', () => {
    downloadTextFile('abdc_nature_science_pool.csv', formatPoolAsCsv(filtered), 'text/csv;charset=utf-8');
    cb.onToast(`Exported ${filtered.length} filtered references to CSV (.csv)`);
  });
  container.querySelector('#jw-copy-digest')?.addEventListener('click', () => {
    const md = formatWeeklyDigestMarkdown(weeklyDigest(st.localPool));
    void copyTextReporting(md, 'Copied the weekly digest to the clipboard', cb.onToast);
  });
  container.querySelector('#jw-dl-digest')?.addEventListener('click', () => {
    const d = weeklyDigest(st.localPool);
    downloadTextFile(`journal_digest_${d.toYmd}.md`, formatWeeklyDigestMarkdown(d), 'text/markdown;charset=utf-8');
  });
  container.querySelector('#jw-dl-digest-bib')?.addEventListener('click', () => {
    const d = weeklyDigest(st.localPool);
    const items = [...d.published, ...d.added];
    downloadTextFile(`journal_digest_${d.toYmd}.bib`, formatPoolAsBibtex(items), 'application/x-bibtex');
    cb.onToast(`Downloaded ${items.length} BibTeX entries from this week's digest`);
  });

  container.querySelector('#jw-mark-all-read')?.addEventListener('click', () => {
    for (const it of filtered) {
      const dl = it.doi.toLowerCase();
      if (!st.readDois.includes(dl)) st.readDois.push(dl);
    }
    saveJournalAlertsState(st);
    cb.onBadgeChanged?.();
    renderInstant();
  });

  // Per-card actions
  container.querySelectorAll<HTMLButtonElement>('[data-jw-star]').forEach((b) =>
    b.addEventListener('click', () => {
      const dl = b.dataset.jwStar!.toLowerCase();
      if (st.starredDois.includes(dl)) {
        st.starredDois = st.starredDois.filter((x) => x !== dl);
      } else {
        st.starredDois.push(dl);
      }
      saveJournalAlertsState(st);
      renderInstant();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-jw-dismiss]').forEach((b) =>
    b.addEventListener('click', () => {
      const dl = b.dataset.jwDismiss!.toLowerCase();
      if (!st.dismissedDois.includes(dl)) st.dismissedDois.push(dl);
      saveJournalAlertsState(st);
      cb.onBadgeChanged?.();
      renderInstant();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-jw-copy-bib]').forEach((b) =>
    b.addEventListener('click', () => {
      const work = st.localPool.find((x) => x.doi === b.dataset.jwCopyBib);
      if (work) {
        void copyTextReporting(work.bibtex, `Copied BibTeX for @${work.citekey}`, cb.onToast);
      }
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-jw-grab]').forEach((b) =>
    b.addEventListener('click', () => {
      const doi = b.dataset.jwGrab!;
      const work = st.localPool.find((x) => x.doi === doi);
      if (!work) return;
      if (!st.readDois.includes(doi.toLowerCase())) st.readDois.push(doi.toLowerCase());
      saveJournalAlertsState(st);
      cb.onAddWorkToLibrary(work);
      cb.onBadgeChanged?.();
      renderInstant();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-jw-open-doc]').forEach((b) =>
    b.addEventListener('click', () => {
      cb.onOpenExistingDoc(b.dataset.jwOpenDoc!);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-jw-doi]').forEach((b) =>
    b.addEventListener('click', () => {
      const doi = b.dataset.jwDoi!;
      if (!st.readDois.includes(doi.toLowerCase())) st.readDois.push(doi.toLowerCase());
      saveJournalAlertsState(st);
      cb.onBadgeChanged?.();
      const url = `${cb.ezProxyPrefix || ''}${doiUrl(doi)}`;
      void openExternal(url);
      renderInstant();
    })
  );
}
