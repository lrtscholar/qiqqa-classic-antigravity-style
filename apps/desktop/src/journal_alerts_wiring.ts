// Journal Radar delegates from the mounted pane. Actions capture intent (IDs and values),
// never the window's editable snapshot. Retrying storage never repeats a network request.
import { openExternal } from './open_external';
import { copyTextReporting } from './copy_text';
import { doiUrl } from './doi_url';
import { newId } from './new_id';
import {
  FLAGSHIP_JOURNALS, RESEARCH_FIELDS, type JournalWorkItemDto, type PoolRankFilter,
  type PoolSortMode, type PoolStatusFilter, type ResearchFieldId, type SavedJournalAlert,
  type JournalAlertsPersistedState,
} from './journal_catalog';
import { downloadTextFile, formatPoolAsBibtex, formatPoolAsCsv, formatPoolAsRis } from './journal_pool_export';
import { editJournal, journalSaveFailure, retryJournalSave, saveJournalQuerySoon, type JournalEdit } from './journal_pool_state';
import { formatWeeklyDigestMarkdown, weeklyDigest } from './journal_radar';
import {
  describePoolSyncFailure, describePoolSyncSuccess, searchCrossrefJournalByTitle, syncAbdcAndNaturePoolInBackground,
} from './journal_pool_sync';
import type { JournalPanel } from './journal_alerts';
import {
  applyView, clearPresetScope, describeView, newViewPreset, openFilterPreset, removePreset,
} from './journal_saved_views';
import { updateDirectory } from './journal_alerts_view';
import { updateSelection } from './journal_results';

const fieldIds = RESEARCH_FIELDS.map((f) => f.id);

function markRead(works: JournalWorkItemDto[]) {
  const ids = works.map((work) => work.doi.toLowerCase());
  return editJournal('the read status', (fresh) => {
    const read = new Set(fresh.readDois.map((d) => d.toLowerCase()));
    for (const doi of ids) read.add(doi);
    fresh.readDois = [...read];
  });
}

async function importBatch(panel: JournalPanel) {
  const { cb, st, selected } = panel;
  const works = st.localPool.filter((work) => selected.has(work.doi));
  if (!works.length) return;
  selected.clear();
  updateSelection(panel);
  panel.root.querySelector<HTMLElement>('#jw-select-all-vis')?.focus();
  try {
    const added: JournalWorkItemDto[] = [];
    if (cb.onAddWorksToLibrary) {
      const results = await cb.onAddWorksToLibrary(works);
      added.push(...works.filter((_, i) => results[i]?.added));
    } else {
      for (const work of works) if (await cb.onAddWorkToLibrary(work)) added.push(work);
    }
    if (added.length && await markRead(added)) cb.onBadgeChanged?.();
  } catch (error) {
    cb.onToast(`Batch import stopped. ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function sync(panel: JournalPanel) {
  if (panel.syncingNow || journalSaveFailure()) return;
  const { root, st, cb } = panel;
  const targetIssns = st.selectedJournalIssn ? [st.selectedJournalIssn]
    : st.activeFieldId !== 'ALL_FIELDS' && st.activeFieldId !== 'saved_alerts'
      ? FLAGSHIP_JOURNALS.filter((j) => j.fieldId === st.activeFieldId).map((j) => j.issn) : undefined;
  panel.syncingNow = true;
  panel.refresh();
  try {
    const result = await syncAbdcAndNaturePoolInBackground(st, { force: true, targetIssns });
    cb.onToast(result.failed ? describePoolSyncFailure(result) : describePoolSyncSuccess(result));
    if (!result.failed) cb.onBadgeChanged?.();
  } finally {
    panel.syncingNow = false;
    if (root.isConnected) panel.refresh();
  }
}

async function presetFromText(raw: string): Promise<SavedJournalAlert> {
  const id = newId('al');
  const createdAtMs = Date.now();
  if (/^\d{4}-\d{3}[\dXx]$/.test(raw)) {
    return { id, createdAtMs, label: `ISSN ${raw.toUpperCase()}`, kind: 'journal', issns: [raw.toUpperCase()] };
  }
  // Title recognition uses the local catalogue only.
  const hit = await searchCrossrefJournalByTitle(raw);
  return hit
    ? { id, createdAtMs, label: `${hit.title} (${hit.issn})`, kind: 'journal', issns: [hit.issn] }
    : { id, createdAtMs, label: `Filter: ${raw}`, kind: 'keyword', issns: [], query: raw };
}

export function wireJournalAlerts(panel: JournalPanel) {
  const { root, cb, selected } = panel;
  let afterRetry: (() => void) | null = null;
  const save = async (label: string, edit: JournalEdit, replaceQuery = false, onSaved?: () => void) => {
    const ok = await editJournal(label, edit, replaceQuery);
    if (ok) onSaved?.();
    else afterRetry = onSaved ?? null;
  };
  const addAuthor = () => {
    const name = panel.draftAuthorWatch.trim();
    if (!name || journalSaveFailure()) return;
    void save(`the watch for ${name}`, (fresh) => {
      if (!fresh.watchedAuthors.some((author) => author.toLowerCase() === name.toLowerCase())) fresh.watchedAuthors.push(name);
    }, false, () => {
      if (panel.draftAuthorWatch.trim() !== name) return;
      panel.draftAuthorWatch = '';
      const input = root.querySelector<HTMLInputElement>('#jw-author-input');
      if (input) input.value = '';
    });
  };
  const addPreset = async () => {
    const raw = panel.draftAlertInput.trim();
    if (!raw || journalSaveFailure()) return;
    const preset = await presetFromText(raw);
    await save(`“${preset.label}”`, (fresh) => {
      fresh.savedAlerts.unshift(preset);
      openFilterPreset(fresh, preset.id);
    }, true, () => {
      cb.onToast(`Saved “${preset.label}”.`);
      if (panel.draftAlertInput.trim() !== raw) return;
      panel.draftAlertInput = '';
      const input = root.querySelector<HTMLInputElement>('#jw-new-input');
      if (input) input.value = '';
    });
  };

  root.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    switch (el.id) {
      case 'jw-instant-search':
        panel.st.searchQuery = el.value;
        saveJournalQuerySoon(panel.st);
        panel.search();
        break;
      case 'jw-dir-search':
        panel.dirSearch = el.value;
        updateDirectory(panel);
        break;
      case 'jw-author-input': panel.draftAuthorWatch = el.value; break;
      case 'jw-new-input': panel.draftAlertInput = el.value; break;
    }
  });
  root.addEventListener('keydown', (e) => {
    if (e.isComposing || e.key !== 'Enter' || e.repeat) return;
    const id = (e.target as HTMLElement).id;
    if (id === 'jw-new-input') void addPreset();
    if (id === 'jw-author-input') addAuthor();
    if (id === 'jw-instant-search' && panel.filtered.length) panel.showPage(0, 0);
  });

  root.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    const value = el.value;
    if (el.id === 'jw-page') return panel.showPage(Number(value));
    if (el.id === 'jw-select-all-vis' || el.dataset.jwChk) {
      const ids = el.dataset.jwChk ? [el.dataset.jwChk] : panel.filtered.map((it) => it.doi);
      for (const doi of ids) {
        if (el.checked) selected.add(doi);
        else selected.delete(doi);
      }
      return updateSelection(panel);
    }

    const setFilter = (edit: JournalEdit) => {
      if (journalSaveFailure()) return panel.refresh();
      // The selects and results agree even if another tab is holding the write lock.
      edit(panel.st);
      panel.search();
      void save('the journal filters', edit);
    };
    switch (el.id) {
      case 'jw-status-filter': return setFilter((fresh) => { fresh.statusFilter = value as PoolStatusFilter; });
      case 'jw-year-filter': return setFilter((fresh) => { fresh.yearMinFilter = Number(value) || 0; });
      case 'jw-cite-filter': return setFilter((fresh) => { fresh.minCitationsFilter = Number(value) || 0; });
      case 'jw-sort': return setFilter((fresh) => { fresh.sortBy = value as PoolSortMode; });
      case 'jw-venue': return setFilter((fresh) => { fresh.selectedJournalIssn = value; });
    }
  });

  root.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!b || !root.contains(b) || b.getAttribute('aria-disabled') === 'true') return;
    const { st, filtered } = panel;
    const d = b.dataset;
    const id = b.id;
    if (id === 'jw-show-rail') {
      b.setAttribute('aria-expanded', String(root.classList.toggle('jw-rail-open')));
      return;
    }
    if (id === 'jw-retry') {
      b.setAttribute('aria-disabled', 'true');
      void retryJournalSave().then((ok) => {
        if (!ok) return;
        if (afterRetry) afterRetry();
        else cb.onToast('Journal changes saved.');
        afterRetry = null;
        cb.onBadgeChanged?.();
      });
      return;
    }
    if (id === 'jw-prev') return panel.showPage(panel.page - 1);
    if (id === 'jw-next') return panel.showPage(panel.page + 1);
    if (id.startsWith('jw-export-') || id.endsWith('-digest') || id === 'jw-dl-digest-bib') return exportResults(id, panel);
    if (d.jwCopyBib) {
      const it = st.localPool.find((work) => work.doi === d.jwCopyBib);
      if (it) void copyTextReporting(it.bibtex, `Copied BibTeX for @${it.citekey}`, cb.onToast);
      return;
    }
    if (d.jwOpenDoc) return cb.onOpenExistingDoc(d.jwOpenDoc);
    if (journalSaveFailure()) {
      if (id.startsWith('jw-') || Object.keys(d).some((key) => key.startsWith('jw'))) {
        root.querySelector<HTMLElement>('#jw-retry')?.focus();
      }
      return;
    }
    if (id === 'jw-sync-pool' || id === 'jw-empty-sync') return void sync(panel);
    if (id === 'jw-batch-import') return void importBatch(panel);
    if (id === 'jw-add-author') return addAuthor();
    if (id === 'jw-add-alert') return void addPreset();
    if (id === 'jw-save-view') {
      const preset = newViewPreset(st, '', Date.now());
      preset.label = describeView(preset.view!, (fid) => RESEARCH_FIELDS.find((f) => f.id === fid)?.label ?? fid);
      return void save(`“${preset.label}”`, (fresh) => {
        fresh.savedAlerts.unshift(preset);
        if (fresh.activeFieldId !== 'saved_alerts') fresh.activeAlertId = preset.id;
      }, false, () => cb.onToast(`Saved “${preset.label}”.`));
    }
    if (id === 'jw-mark-all-read') return void markRead(filtered).then((ok) => { if (ok) cb.onBadgeChanged?.(); });
    if (id === 'jw-restore-dismissed') {
      const restore = new Set(st.dismissedDois);
      return void save('restored articles', (fresh) => {
        fresh.dismissedDois = fresh.dismissedDois.filter((doi) => !restore.has(doi));
      }, false, cb.onBadgeChanged);
    }
    if (id === 'jw-reset-filters') {
      return void save('the cleared filters', (fresh) => {
        clearPresetScope(fresh);
        Object.assign(fresh, {
          rankFilter: 'ALL', activeFieldId: 'ALL_FIELDS', selectedJournalIssn: '', searchQuery: '',
          statusFilter: 'all', yearMinFilter: 0, minCitationsFilter: 0,
        });
      }, true);
    }
    if (d.jwSubview) {
      const sub = d.jwSubview as JournalAlertsPersistedState['subView'];
      return void save('the journal section', (fresh) => { fresh.subView = sub; });
    }
    if (d.jwRank) {
      const rank = d.jwRank as PoolRankFilter;
      return void save('the journal tier', (fresh) => { fresh.rankFilter = rank; });
    }
    if (d.jwField || d.jwJumpField) {
      const field = (d.jwField || d.jwJumpField) as JournalAlertsPersistedState['activeFieldId'];
      const issn = d.jwJumpVenue ?? '';
      return void save('the journal field', (fresh) => {
        clearPresetScope(fresh);
        fresh.activeFieldId = field;
        fresh.selectedJournalIssn = issn;
        fresh.subView = 'stream';
      });
    }
    if (d.jwSub) {
      const field = d.jwSub as ResearchFieldId;
      const pinned = b.getAttribute('aria-pressed') === 'true';
      return void save('the pinned fields', (fresh) => {
        const ids = new Set(fresh.subscribedFieldIds);
        if (pinned && ids.size > 1) ids.delete(field);
        if (!pinned) ids.add(field);
        fresh.subscribedFieldIds = [...ids];
      }, false, cb.onBadgeChanged);
    }
    if (d.jwFilterAuthor) {
      const name = d.jwFilterAuthor;
      return void save('the author search', (fresh) => { fresh.searchQuery = name; }, true);
    }
    if (d.jwDelAuthor) {
      const name = d.jwDelAuthor;
      return void save('the author watchlist', (fresh) => {
        fresh.watchedAuthors = fresh.watchedAuthors.filter((x) => x !== name);
      });
    }
    if (d.jwAlert) {
      const alertId = d.jwAlert;
      return void save('the selected preset', (fresh) => {
        const preset = fresh.savedAlerts.find((a) => a.id === alertId);
        if (!preset) return;
        if (preset.kind === 'view' && preset.view) {
          applyView(fresh, preset.view, fieldIds);
          fresh.activeAlertId = alertId;
        } else openFilterPreset(fresh, alertId);
      }, true);
    }
    if (d.jwDelAlert) {
      const alertId = d.jwDelAlert;
      return void save('the saved filters', (fresh) => removePreset(fresh, alertId));
    }
    if (d.jwStar) {
      const doi = d.jwStar.toLowerCase();
      const wasStarred = b.getAttribute('aria-pressed') === 'true';
      return void save('the star', (fresh) => {
        const starred = new Set(fresh.starredDois.map((x) => x.toLowerCase()));
        if (wasStarred) starred.delete(doi);
        else starred.add(doi);
        fresh.starredDois = [...starred];
      });
    }
    if (d.jwDismiss) {
      const doi = d.jwDismiss.toLowerCase();
      return void save('the hidden article', (fresh) => {
        if (!fresh.dismissedDois.includes(doi)) fresh.dismissedDois.push(doi);
      }, false, cb.onBadgeChanged);
    }
    if (d.jwGrab || d.jwDoi) {
      const work = st.localPool.find((it) => it.doi === (d.jwGrab || d.jwDoi));
      if (!work) return;
      const read = async () => { if (await markRead([work])) cb.onBadgeChanged?.(); };
      if (d.jwGrab) {
        void cb.onAddWorkToLibrary(work).then(async (added) => { if (added) await read(); }).catch((err) => cb.onToast(String(err)));
      } else {
        void openExternal(`${cb.ezProxyPrefix || ''}${doiUrl(work.doi)}`, cb.onToast);
        void read();
      }
    }
  });
}

function exportResults(id: string, { st, filtered, cb }: JournalPanel) {
  const name = 'abdc_nature_science_pool';
  if (id.startsWith('jw-export-')) {
    const format = id.slice('jw-export-'.length);
    if (format === 'bib') downloadTextFile(`${name}.bib`, formatPoolAsBibtex(filtered), 'application/x-bibtex');
    if (format === 'ris') downloadTextFile(`${name}.ris`, formatPoolAsRis(filtered), 'application/x-research-info-systems');
    if (format === 'csv') downloadTextFile(`${name}.csv`, formatPoolAsCsv(filtered), 'text/csv;charset=utf-8');
    return cb.onToast(`Exported ${filtered.length} matching references (.${format}).`);
  }
  const digest = weeklyDigest(st.localPool);
  const markdown = formatWeeklyDigestMarkdown(digest);
  if (id === 'jw-copy-digest') void copyTextReporting(markdown, 'Copied the weekly digest', cb.onToast);
  if (id === 'jw-dl-digest') downloadTextFile(`journal_digest_${digest.toYmd}.md`, markdown, 'text/markdown;charset=utf-8');
  if (id === 'jw-dl-digest-bib') {
    const items = [...digest.published, ...digest.added];
    downloadTextFile(`journal_digest_${digest.toYmd}.bib`, formatPoolAsBibtex(items), 'application/x-bibtex');
    cb.onToast(`Downloaded ${items.length} BibTeX entries from this week's digest.`);
  }
}
