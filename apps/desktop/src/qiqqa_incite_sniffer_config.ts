// 1-for-1 Clean-Sheet Port of Classic Qiqqa Subsystems:
// 1. Qiqqa InCite (`InCiteControl.xaml` + `PopupInCiteControl.xaml` + `ClusterEditorControl.xaml` + `CSLEditorControl.xaml`)
// 2. Qiqqa BibTeX Sniffer (`GoogleBibTexSnifferControl.xaml`, Ctrl+B)
// 3. Qiqqa Web Browser & 12 Scholarly Searchers (`WebBrowserHostControl.xaml` + `WebSearcherPreferenceControl.xaml`)
// 4. Qiqqa Annotation Report Options & Viewer (`AnnotationReportOptionsWindow.xaml`)
// 5. Qiqqa SpeedRead (`SpeedReadControl.xaml` — #FFFFEE cream RSVP with WPM/CPM & 1..9 font sizes)
// 6. Qiqqa Configuration (`ConfigurationControl.xaml`, Shift+F1 — all 9 Classic sections + CPU Model Packs & Daemons)

import { crossrefItemToCandidate, type ScholarlySniffCandidate } from './crossref_core';
export { crossrefItemToCandidate, type ScholarlySniffCandidate } from './crossref_core';
import {
  isTauriRuntime,
  studioCasUrl,
  type DocRecord,
  type LibraryRecord,
  type WatchFolderItem,
} from './bridge';
import { renderDeepOcrConfigHtml, wireDeepOcrConfig } from './deep_ocr_settings_ui';
import { icon } from './icons';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';
import {
  ensureDocExtraNormalized,
  escapeHtml,
  formatDocBibtex,
  hexToRgba,
  openPopupBelowButton,
  QIQQA_READING_STAGES,
  renderDocumentMetadataControlsPanel,
  renderToolbarButtonHtml,
  type DocExtraUserMeta,
  type DocumentMetadataPanelState,
} from './qiqqa_widgets';
import { DEFAULT_MODEL_PACK_URLS, type ModelPackRow } from './settings';
import { getOrBuildSyntheticPdfBytes } from './synthetic_pdf';
import {
  CURATED_THEMES,
  loadAppearanceSettings,
  resetAllSidebarLayouts,
  saveAppearanceSettings,
  type ThemeId,
} from './theme_and_layout';

export type QiqqaThemeSwatch =
  | 'blue'
  | 'silver'
  | 'rose'
  | 'sage'
  | 'sand'
  | 'mint'
  | 'lavender';

// ============================================================================
// 1. QIQQA INCITE (`InCiteControl.xaml` + `PopupInCite` + `ClusterEditor` + `CSLEditor`)
// ============================================================================

export const CSL_LOCATOR_TYPES = [
  'page',
  'section',
  'chapter',
  'column',
  'figure',
  'folio',
  'issue',
  'line',
  'note',
  'opus',
  'paragraph',
  'part',
  'sub verbo',
  'verse',
  'volume',
] as const;

export interface CitationClusterItem {
  docId: string;
  citekey: string;
  locatorType: string;
  locatorValue: string;
  prefix: string;
  suffix: string;
  suppressAuthor: boolean;
}

export interface QiqqaInCiteState {
  subTab: 'library' | 'recommended' | 'cluster' | 'csl_editor';
  searchQuery: string;
  selectedDocId: string;
  checkedDocIds: Set<string>;
  useAbbreviations: boolean;
  usedCitationsOnly: boolean;
  separateAuthorDate: boolean;
  clusterItems: CitationClusterItem[];
  activeClusterIdx: number;
  customCslName: string | null;
  customCslXml: string;
  rightCollapsed: boolean;
  metaPanel: DocumentMetadataPanelState;
}

const DEFAULT_CSL_SAMPLE_XML = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0.2">
  <info>
    <title>Qiqqa Clean-Sheet Academic Author-Date (CSL 1.0.2)</title>
    <id>http://www.zotero.org/styles/apa</id>
    <category citation-format="author-date"/>
  </info>
  <citation et-al-min="3" et-al-use-first="1" disambiguate-add-year-suffix="true">
    <layout prefix="(" suffix=")" delimiter="; ">
      <names variable="author"><name form="short" and="symbol"/></names>
      <date variable="issued" prefix=", "><date-part name="year"/></date>
      <text variable="locator" prefix=", p. "/>
    </layout>
  </citation>
</style>`;

export function createDefaultInCiteState(firstDocId: string): QiqqaInCiteState {
  return {
    subTab: 'library',
    searchQuery: '',
    selectedDocId: firstDocId,
    checkedDocIds: new Set<string>(),
    useAbbreviations: false,
    usedCitationsOnly: false,
    separateAuthorDate: false,
    clusterItems: [],
    activeClusterIdx: 0,
    customCslName: null,
    customCslXml: DEFAULT_CSL_SAMPLE_XML,
    rightCollapsed: false,
    metaPanel: {
      activeTab: 'properties',
      bibtexRawMode: false,
      collapsedPassword: true,
      previewPage: 1,
    },
  };
}

export function formatSingleAuthorShort(authorsDisplay: string): string {
  const parts = authorsDisplay
    .split(/;| and /i)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return 'Anon.';
  const first = parts[0];
  const surname = first.includes(',') ? first.split(',')[0].trim() : first.split(/\s+/).pop() || first;
  if (parts.length === 1) return surname;
  if (parts.length === 2) {
    const sec = parts[1];
    const surname2 = sec.includes(',') ? sec.split(',')[0].trim() : sec.split(/\s+/).pop() || sec;
    return `${surname} & ${surname2}`;
  }
  return `${surname} et al.`;
}

export function formatClusterPreview(
  items: CitationClusterItem[],
  docs: DocRecord[],
  cslStyle: 'apa' | 'ieee' | 'chicago' | 'nature',
  separateAuthorDate: boolean
): string {
  if (items.length === 0) return '(Select one or more papers to build a citation cluster)';
  if (cslStyle === 'ieee' || cslStyle === 'nature') {
    const nums = items.map((it) => {
      const idx = Math.max(1, docs.findIndex((d) => d.id === it.docId) + 1);
      const loc = it.locatorValue ? `, ${it.locatorType} ${it.locatorValue}` : '';
      return `${it.prefix ? `${it.prefix} ` : ''}[${idx}${loc}]${it.suffix || ''}`;
    });
    return nums.join(', ');
  }
  if (separateAuthorDate && items.length === 1) {
    const it = items[0];
    const d = docs.find((x) => x.id === it.docId);
    const auth = d ? formatSingleAuthorShort(d.authors_display) : it.citekey;
    const yr = d?.year ?? 'n.d.';
    const loc = it.locatorValue ? `, ${it.locatorType} ${it.locatorValue}` : '';
    return `${auth} (${it.prefix ? `${it.prefix} ` : ''}${yr}${loc}${it.suffix || ''})`;
  }
  const inner = items
    .map((it) => {
      const d = docs.find((x) => x.id === it.docId);
      const auth = d ? formatSingleAuthorShort(d.authors_display) : it.citekey;
      const yr = d?.year ?? 'n.d.';
      const loc = it.locatorValue ? `, ${it.locatorType === 'page' ? 'p.' : it.locatorType} ${it.locatorValue}` : '';
      const core = it.suppressAuthor ? `${yr}${loc}` : `${auth}, ${yr}${loc}`;
      return `${it.prefix ? `${it.prefix} ` : ''}${core}${it.suffix || ''}`;
    })
    .join('; ');
  return `(${inner})`;
}

export interface QiqqaInCiteCtx {
  iState: QiqqaInCiteState;
  activeLibrary: LibraryRecord | undefined;
  libraries: LibraryRecord[];
  docs: DocRecord[];
  cslStyle: 'apa' | 'ieee' | 'chicago' | 'nature';
  manuscriptContextText: string;
  rustBibLines: string[];
  marginNotes: Record<string, string[]>;
  getExtra: (d: DocRecord) => DocExtraUserMeta;

  onRerender: () => void;
  onChangeCslStyle: (style: 'apa' | 'ieee' | 'chicago' | 'nature') => void;
  onSwitchLibrary: (libraryId: string) => void;
  onInsertCitationIntoWord: (formattedCitation: string, citekeys: string[]) => void;
  onAppendBibliographyToWord: () => void;
  onReformatManuscript: () => void;
  onFormatExternalDocx: () => void;
  onMigrateLegacyQiqqaDocx: () => void;
  onOpenWordTab: () => void;
  onOpenTypstPublisher: () => void;
  onOpenPopupInCite: () => void;
  onOpenDocTab: (docId: string, page?: number) => void;
  onMutateDoc: (doc: DocRecord, addTags?: string[]) => void;
  onOpenSniffer: (doc: DocRecord) => void;
  onAutoFindBibtex: (doc: DocRecord) => void;
  onOpenAnnotationReport: (doc: DocRecord) => void;
  onToast: (msg: string) => void;
}

export function renderQiqqaInCiteView(container: HTMLElement, ctx: QiqqaInCiteCtx) {
  const st = ctx.iState;
  const targetDocs = (() => {
    const q = st.searchQuery.trim().toLowerCase();
    return ctx.docs.filter((d) => {
      if (st.usedCitationsOnly && !ctx.manuscriptContextText.includes(d.citekey)) {
        return false;
      }
      if (!q) return true;
      return `${d.title} ${d.authors_display} ${d.year ?? ''} ${d.citekey} ${d.venue} ${d.tags.join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  })();

  const selDoc =
    ctx.docs.find((d) => d.id === st.selectedDocId) ?? targetDocs[0] ?? ctx.docs[0] ?? null;

  // Build active target docs for 1-click cite (checked rows, or currently selected row)
  const activeCiteDocs: DocRecord[] =
    st.checkedDocIds.size > 0
      ? ctx.docs.filter((d) => st.checkedDocIds.has(d.id))
      : selDoc
        ? [selDoc]
        : [];

  const ensureClusterFromSelection = (): CitationClusterItem[] => {
    if (st.clusterItems.length > 0 && st.subTab === 'cluster') {
      return st.clusterItems;
    }
    return activeCiteDocs.map((d) => ({
      docId: d.id,
      citekey: d.citekey,
      locatorType: 'page',
      locatorValue: '',
      prefix: '',
      suffix: '',
      suppressAuthor: false,
    }));
  };

  // Context-scored recommendations from active Word/Typst manuscript text
  const ctxTerms = Array.from(
    new Set(
      ctx.manuscriptContextText
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4)
    )
  );
  const recommended = ctx.docs
    .map((d) => {
      const hay = `${d.title} ${d.abstract_text} ${d.tags.join(' ')} ${d.auto_tags.join(' ')}`.toLowerCase();
      let hits = 0;
      const matched: string[] = [];
      for (const t of ctxTerms) {
        if (hay.includes(t)) {
          hits += 1;
          if (matched.length < 4) matched.push(t);
        }
      }
      return { doc: d, score: hits, matched };
    })
    .sort((a, b) => b.score - a.score || (b.doc.rating ?? 0) - (a.doc.rating ?? 0));

  const styleDisplayName = st.customCslName
    ? st.customCslName
    : ctx.cslStyle === 'apa'
      ? 'APA 7th Ed.'
      : ctx.cslStyle === 'ieee'
        ? 'IEEE Numeric'
        : ctx.cslStyle === 'chicago'
          ? 'Chicago 17th'
          : 'Nature';

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
      <!-- InCiteControl.xaml: Top AugmentedToolBarTray -->
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left">
          ${renderToolbarButtonHtml({
            id: 'inc-copy-snippet',
            iconName: 'copy',
            caption: 'Copy\nSnippet',
            tooltip: 'Copy formatted citation snippet to clipboard for pasting into any editor.',
          })}
          ${renderToolbarButtonHtml({
            id: 'inc-add-paren',
            iconName: 'quote',
            caption: 'Add Citation\n(Author, Year)',
            tooltip: 'Insert parenthetical citation cluster into built-in Word (.docx) & Typst manuscript.',
          })}
          ${renderToolbarButtonHtml({
            id: 'inc-add-narrative',
            iconName: 'quote',
            caption: 'Add Citation\nAuthor (Year)',
            tooltip: 'Insert narrative Author (Year) citation into built-in Word (.docx) & Typst manuscript.',
          })}
          ${renderToolbarButtonHtml({
            id: 'inc-add-bib',
            iconName: 'book',
            caption: 'Add\nBibliography',
            tooltip: 'Append formatted Hayagriva CSL References section to active Word (.docx) document.',
          })}
          ${renderToolbarButtonHtml({
            id: 'inc-reformat',
            iconName: 'sync',
            caption: 'Reformat\nDocument',
            tooltip: 'Refresh all citations and CSL bibliography in the active manuscript.',
          })}
          <span class="aug-spacer"></span>

          <div style="display:flex;flex-direction:column;justify-content:center;padding:0 8px;gap:2px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">
            <div>Style: <button class="q-hyperlink" id="inc-style-link"><strong>${escapeHtml(styleDisplayName)}</strong></button></div>
            <div>Library: <button class="q-hyperlink" id="inc-lib-link"><strong>${escapeHtml(ctx.activeLibrary?.title ?? 'My Library')}</strong></button></div>
          </div>

          ${renderToolbarButtonHtml({
            id: 'inc-style-menu',
            iconName: 'sparkles',
            caption: 'Citation\nStyle',
            hasDropdown: true,
            tooltip: 'Choose CSL 1.0.2 citation style or open Qiqqa CSL Editor.',
          })}
          ${renderToolbarButtonHtml({
            id: 'inc-tools-menu',
            iconName: 'settings',
            caption: 'Tools',
            hasDropdown: true,
            tooltip: 'InCite Popup (Ctrl+Shift+Z), Abbreviations, External Word .docx Formatter & Migration.',
          })}
          ${renderToolbarButtonHtml({
            id: 'inc-open-word',
            iconName: 'word',
            caption: 'Open Word\n(.docx) Tab',
            tooltip: 'Open built-in Word (.docx) processor side-by-side or in tab.',
          })}
        </div>

        <div class="aug-toolbar-right">
          <div class="aug-search-border">
            <input id="inc-search-input" aria-label="Search papers to cite" class="aug-search-input" type="text" value="${escapeHtml(st.searchQuery)}" placeholder="Search papers to cite..." />
            ${st.searchQuery ? `<button class="aug-small-btn" id="inc-search-clear" title="Clear">✕</button>` : ''}
          </div>
        </div>
      </div>

      <!-- Main Split: Left 3-Tab Qiqqa InCite Area | Right Collapsible DocumentMetadataControlsPanel -->
      <div style="flex:1;min-height:0;display:flex;flex-direction:row;overflow:hidden;">
        <div style="flex:1;min-width:0;display:flex;flex-direction:column;overflow:hidden;background:var(--q-surface);">
          <div class="q-sub-tabs">
            <button class="q-sub-tab ${st.subTab === 'library' ? 'active' : ''}" data-inc-tab="library" title="Cite papers from your library">Your library (${targetDocs.length})</button>
            <button class="q-sub-tab ${st.subTab === 'recommended' ? 'active' : ''}" data-inc-tab="recommended" title="Cite papers recommended by Qiqqa InCite">Recommended</button>
            <button class="q-sub-tab ${st.subTab === 'cluster' ? 'active' : ''}" data-inc-tab="cluster" title="Edit the current citation cluster">Cluster (${st.clusterItems.length || activeCiteDocs.length})</button>
            <button class="q-sub-tab ${st.subTab === 'csl_editor' ? 'active' : ''}" data-inc-tab="csl_editor" title="Qiqqa CSL style editor">CSL editor</button>
          </div>

          <div style="flex:1;min-height:0;overflow-y:auto;">
            ${
              st.subTab === 'library'
                ? `
              <div style="padding:5px 10px;background:var(--q-light);border-bottom:1px solid var(--q-verydark);display:flex;justify-content:space-between;align-items:center;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
                <span>Double-click any paper to insert <strong>(Author, Year)</strong> immediately, or check multiple boxes to cite a multi-paper cluster.</span>
                ${
                  st.checkedDocIds.size > 0
                    ? `<button class="aug-small-btn" id="inc-clear-checks">Clear ${st.checkedDocIds.size} checked</button>`
                    : ''
                }
              </div>
              <div class="q-catalog-listview">
                ${targetDocs
                  .map((d) => {
                    const isSel = selDoc?.id === d.id;
                    const isChk = st.checkedDocIds.has(d.id);
                    return `
                      <div class="q-cat-item ${isSel ? 'selected' : ''}" data-inc-doc="${escapeHtml(d.id)}">
                        <div style="display:flex;align-items:center;padding:0 4px;">
                          <input type="checkbox" data-inc-chk="${escapeHtml(d.id)}" ${isChk ? 'checked' : ''} title="Include in citation cluster" />
                        </div>
                        <div class="q-cat-center">
                          <div class="q-cat-line1">
                            <span class="q-cat-title">${escapeHtml(d.title)}</span>
                            <span class="q-cat-year">${d.year ?? 'n.d.'}</span>
                          </div>
                          <div class="q-cat-line2">
                            <span class="q-cat-authors">${escapeHtml(d.authors_display)}</span>
                            <span class="q-cat-pub" title="${escapeHtml(d.venue)}">${escapeHtml(st.useAbbreviations ? abbreviateVenue(d.venue) : d.venue)}</span>
                          </div>
                          <div class="q-cat-line3 inc-line3">
                            <span class="q-cat-tags">@${escapeHtml(d.citekey)}${d.tags.length ? ` · ${escapeHtml(d.tags.join('; '))}` : ''}</span>
                            <span class="inc-row-actions">
                              <button class="aug-small-btn inc-cite-btn" data-inc-quick-cite="${escapeHtml(d.id)}" title="Insert (${escapeHtml(formatSingleAuthorShort(d.authors_display))}, ${d.year ?? 'n.d.'})">Cite (${escapeHtml(formatSingleAuthorShort(d.authors_display))}, ${d.year ?? 'n.d.'})</button>
                              <button class="aug-small-btn" data-inc-edit-cluster="${escapeHtml(d.id)}" title="Add page numbers or a prefix to this citation">p. / Prefix…</button>
                            </span>
                          </div>
                        </div>
                      </div>`;
                  })
                  .join('')}
              </div>`
                : st.subTab === 'recommended'
                  ? `
              <div style="padding:8px 12px;background:var(--q-light);border-bottom:1px solid var(--q-verydark);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
                <strong>Qiqqa InCite Contextual Recommender:</strong> Ranked automatically against the current text in your built-in Word (.docx) &amp; Typst manuscript (100% local lexical + tag overlap).
              </div>
              <div style="padding:8px;">
                ${recommended
                  .slice(0, 15)
                  .map(
                    ({ doc: d, score, matched }) => `
                  <div class="q-cat-item ${selDoc?.id === d.id ? 'selected' : ''}" data-inc-doc="${escapeHtml(d.id)}" style="margin-bottom:6px;border:1px solid var(--q-verydark);">
                    <span class="q-cat-score-btn" title="Number of words shared with your manuscript">${score} shared</span>
                    <div class="q-cat-center">
                      <div class="q-cat-line1">
                        <span class="q-cat-title">${escapeHtml(d.title)}</span>
                        <span class="q-cat-year">${d.year ?? 'n.d.'}</span>
                      </div>
                      <div class="q-cat-line2">
                        <span class="q-cat-authors">${escapeHtml(d.authors_display)}</span>
                        <span class="q-cat-pub" title="${escapeHtml(d.venue)}">${escapeHtml(d.venue)}</span>
                      </div>
                      <div class="q-cat-line3">
                        <span>Matched manuscript terms: <strong>${matched.length > 0 ? escapeHtml(matched.join(', ')) : 'none'}</strong></span>
                        <button class="aug-small-btn primary" data-inc-quick-cite="${escapeHtml(d.id)}">+ Add Citation</button>
                      </div>
                    </div>
                  </div>`
                  )
                  .join('')}
              </div>`
                  : st.subTab === 'cluster'
                    ? renderClusterEditorHtml(st, ctx, ensureClusterFromSelection())
                    : renderCslEditorHtml(st, ctx)
            }
          </div>
        </div>

        <!-- Right Collapsible DocumentMetadataControlsPanel -->
        <div class="collapsible-region" style="${st.rightCollapsed ? 'width:11px;' : 'width:305px;'}">
          <div class="collapsible-edge" id="inc-collapse-right" title="Toggle Document Metadata Panel">${st.rightCollapsed ? '◀' : '▶'}</div>
          <div id="inc-meta-host" style="${st.rightCollapsed ? 'display:none;' : 'flex:1;min-width:0;height:100%;'}"></div>
        </div>
      </div>
    </div>
  `;

  // Mount right metadata panel
  const mountInCiteMeta = (targetDoc: DocRecord | null) => {
    const metaHost = container.querySelector<HTMLElement>('#inc-meta-host');
    if (metaHost && targetDoc && !st.rightCollapsed) {
      renderDocumentMetadataControlsPanel(metaHost, targetDoc, st.metaPanel, {
        getExtra: ctx.getExtra,
        marginNotes: ctx.marginNotes,
        onMutateDoc: (d, addTags) => {
          ctx.onMutateDoc(d, addTags);
          ctx.onRerender();
        },
        onOpenSniffer: ctx.onOpenSniffer,
        onAutoFindBibtex: ctx.onAutoFindBibtex,
        onOpenDocAtPage: (docId, page) => ctx.onOpenDocTab(docId, page),
        onOpenAnnotationReport: ctx.onOpenAnnotationReport,
        onToast: ctx.onToast,
      });
    }
  };
  mountInCiteMeta(selDoc);

  // Wire toolbar & subtabs
  container.querySelector('#inc-collapse-right')?.addEventListener('click', () => {
    st.rightCollapsed = !st.rightCollapsed;
    ctx.onRerender();
  });

  const searchInp = container.querySelector<HTMLInputElement>('#inc-search-input');
  searchInp?.addEventListener('input', (e) => {
    if ((e as InputEvent).isComposing) return;
    const val = searchInp.value;
    const selStart = searchInp.selectionStart ?? val.length;
    const selEnd = searchInp.selectionEnd ?? val.length;
    st.searchQuery = val;
    ctx.onRerender();
    const nextInp = document.getElementById('inc-search-input') as HTMLInputElement | null;
    if (nextInp) {
      nextInp.focus();
      try {
        nextInp.setSelectionRange(selStart, selEnd);
      } catch {
        // ignore
      }
    }
  });
  container.querySelector('#inc-search-clear')?.addEventListener('click', () => {
    st.searchQuery = '';
    ctx.onRerender();
  });

  container.querySelectorAll<HTMLButtonElement>('[data-inc-tab]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const next = btn.dataset.incTab as QiqqaInCiteState['subTab'];
      if (next === 'cluster' && st.clusterItems.length === 0) {
        st.clusterItems = ensureClusterFromSelection();
      }
      st.subTab = next;
      ctx.onRerender();
    })
  );

  const openStylePopup = (anchor: HTMLElement) => {
    openPopupBelowButton(anchor, [
      { kind: 'header', label: 'Standard CSL 1.0.2 Styles' },
      {
        label: 'APA 7th Edition (Author-Date)',
        checked: !st.customCslName && ctx.cslStyle === 'apa',
        onClick: () => {
          st.customCslName = null;
          ctx.onChangeCslStyle('apa');
        },
      },
      {
        label: 'IEEE Transactions ([1] Numeric)',
        checked: !st.customCslName && ctx.cslStyle === 'ieee',
        onClick: () => {
          st.customCslName = null;
          ctx.onChangeCslStyle('ieee');
        },
      },
      {
        label: 'Chicago Manual of Style 17th',
        checked: !st.customCslName && ctx.cslStyle === 'chicago',
        onClick: () => {
          st.customCslName = null;
          ctx.onChangeCslStyle('chicago');
        },
      },
      {
        label: 'Nature Journal',
        checked: !st.customCslName && ctx.cslStyle === 'nature',
        onClick: () => {
          st.customCslName = null;
          ctx.onChangeCslStyle('nature');
        },
      },
      { kind: 'separator' },
      {
        label: 'Open Qiqqa CSL Editor...',
        iconName: 'sparkles',
        onClick: () => {
          st.subTab = 'csl_editor';
          ctx.onRerender();
        },
      },
    ]);
  };

  container.querySelector<HTMLElement>('#inc-style-menu')?.addEventListener('click', (e) =>
    openStylePopup(e.currentTarget as HTMLElement)
  );
  container.querySelector<HTMLElement>('#inc-style-link')?.addEventListener('click', (e) =>
    openStylePopup(e.currentTarget as HTMLElement)
  );
  container.querySelector<HTMLElement>('#inc-lib-link')?.addEventListener('click', (e) =>
    openPopupBelowButton(
      e.currentTarget as HTMLElement,
      ctx.libraries.map((l) => ({
        label: l.title,
        checked: l.id === ctx.activeLibrary?.id,
        iconName: 'library',
        onClick: () => ctx.onSwitchLibrary(l.id),
      }))
    )
  );

  container.querySelector<HTMLElement>('#inc-tools-menu')?.addEventListener('click', (e) => {
    openPopupBelowButton(e.currentTarget as HTMLElement, [
      {
        label: 'Open InCite Popup (Ctrl+Shift+Z)',
        iconName: 'quote',
        onClick: ctx.onOpenPopupInCite,
      },
      {
        label: 'Use Journal Abbreviations',
        checked: st.useAbbreviations,
        onClick: () => {
          st.useAbbreviations = !st.useAbbreviations;
          ctx.onRerender();
        },
      },
      {
        label: 'Show Used Citations Only',
        checked: st.usedCitationsOnly,
        onClick: () => {
          st.usedCitationsOnly = !st.usedCitationsOnly;
          ctx.onRerender();
        },
      },
      { kind: 'separator' },
      {
        label: 'Open Built-In Word (.docx) Editor Tab',
        iconName: 'word',
        onClick: ctx.onOpenWordTab,
      },
      {
        label: 'Format External Word (.docx) Manuscript...',
        iconName: 'export',
        onClick: ctx.onFormatExternalDocx,
      },
      {
        label: 'Migrate Legacy Classic Qiqqa MERGEFIELD .docx...',
        iconName: 'import',
        onClick: ctx.onMigrateLegacyQiqqaDocx,
      },
      {
        label: 'Open Typst v0.15 PDF Typesetter Tab',
        iconName: 'pdf',
        onClick: ctx.onOpenTypstPublisher,
      },
    ]);
  });

  container.querySelector('#inc-open-word')?.addEventListener('click', ctx.onOpenWordTab);

  const fireInsert = (narrative: boolean, copyOnly = false) => {
    const items = ensureClusterFromSelection();
    if (items.length === 0) {
      ctx.onToast('Select at least one reference to cite');
      return;
    }
    const formatted = formatClusterPreview(items, ctx.docs, ctx.cslStyle, narrative);
    const keys = items.map((i) => i.citekey);
    navigator.clipboard?.writeText(formatted).catch(() => {});
    if (copyOnly) {
      ctx.onToast(`Copied citation snippet "${formatted}" to clipboard`);
    } else {
      ctx.onInsertCitationIntoWord(formatted, keys);
    }
  };

  container.querySelector('#inc-copy-snippet')?.addEventListener('click', () => fireInsert(false, true));
  container.querySelector('#inc-add-paren')?.addEventListener('click', () => fireInsert(false, false));
  container.querySelector('#inc-add-narrative')?.addEventListener('click', () => fireInsert(true, false));
  container.querySelector('#inc-add-bib')?.addEventListener('click', ctx.onAppendBibliographyToWord);
  container.querySelector('#inc-reformat')?.addEventListener('click', ctx.onReformatManuscript);

  container.querySelector('#inc-clear-checks')?.addEventListener('click', () => {
    st.checkedDocIds.clear();
    ctx.onRerender();
  });

  // Catalog row interactions (in-place single click so first dblclick ALWAYS cites!)
  container.querySelectorAll<HTMLInputElement>('[data-inc-chk]').forEach((chk) =>
    chk.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = chk.dataset.incChk!;
      if (chk.checked) st.checkedDocIds.add(id);
      else st.checkedDocIds.delete(id);
      ctx.onRerender();
    })
  );

  container.querySelectorAll<HTMLElement>('[data-inc-doc]').forEach((row) => {
    const id = row.dataset.incDoc!;
    row.addEventListener('click', () => {
      st.selectedDocId = id;
      container.querySelectorAll<HTMLElement>('[data-inc-doc]').forEach((r) => {
        r.classList.toggle('selected', r.dataset.incDoc === id);
      });
      const d = ctx.docs.find((x) => x.id === id) ?? null;
      mountInCiteMeta(d);
    });
    row.addEventListener('dblclick', () => {
      st.selectedDocId = id;
      const d = ctx.docs.find((x) => x.id === id);
      if (!d) return;
      const formatted = formatClusterPreview(
        [
          {
            docId: d.id,
            citekey: d.citekey,
            locatorType: 'page',
            locatorValue: '',
            prefix: '',
            suffix: '',
            suppressAuthor: false,
          },
        ],
        ctx.docs,
        ctx.cslStyle,
        false
      );
      ctx.onInsertCitationIntoWord(formatted, [d.citekey]);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-inc-quick-cite]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const d = ctx.docs.find((x) => x.id === btn.dataset.incQuickCite);
      if (!d) return;
      const formatted = formatClusterPreview(
        [
          {
            docId: d.id,
            citekey: d.citekey,
            locatorType: 'page',
            locatorValue: '',
            prefix: '',
            suffix: '',
            suppressAuthor: false,
          },
        ],
        ctx.docs,
        ctx.cslStyle,
        false
      );
      ctx.onInsertCitationIntoWord(formatted, [d.citekey]);
    })
  );

  container.querySelectorAll<HTMLButtonElement>('[data-inc-edit-cluster]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const d = ctx.docs.find((x) => x.id === btn.dataset.incEditCluster);
      if (!d) return;
      if (!st.clusterItems.some((c) => c.docId === d.id)) {
        st.clusterItems.push({
          docId: d.id,
          citekey: d.citekey,
          locatorType: 'page',
          locatorValue: '',
          prefix: '',
          suffix: '',
          suppressAuthor: false,
        });
      }
      st.activeClusterIdx = Math.max(0, st.clusterItems.findIndex((c) => c.docId === d.id));
      st.subTab = 'cluster';
      ctx.onRerender();
    })
  );

  // Cluster Editor events
  if (st.subTab === 'cluster') {
    bindClusterEditorEvents(container, st, ctx);
  }
  if (st.subTab === 'csl_editor') {
    bindCslEditorEvents(container, st, ctx);
  }
}

function abbreviateVenue(venue: string): string {
  return venue
    .replace(/\bJournal of\b/gi, 'J.')
    .replace(/\bProceedings of the\b/gi, 'Proc.')
    .replace(/\bInternational\b/gi, 'Int.')
    .replace(/\bConference\b/gi, 'Conf.')
    .replace(/\bTransactions on\b/gi, 'Trans.')
    .replace(/\bAssociation\b/gi, 'Assoc.');
}

function renderClusterEditorHtml(
  st: QiqqaInCiteState,
  ctx: QiqqaInCiteCtx,
  items: CitationClusterItem[]
): string {
  st.clusterItems = items;
  st.activeClusterIdx = Math.min(Math.max(0, st.activeClusterIdx), Math.max(0, items.length - 1));
  const cur = items[st.activeClusterIdx] ?? null;
  const preview = formatClusterPreview(items, ctx.docs, ctx.cslStyle, st.separateAuthorDate);

  return `
    <div style="padding:12px;display:flex;flex-direction:column;gap:10px;">
      <div style="padding:10px 12px;background:var(--q-bibtex-ok);border:1px solid var(--q-veryverydark);display:flex;justify-content:space-between;align-items:center;gap:10px;">
        <div>
          <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">Live Formatted Citation Cluster Preview:</div>
          <div id="clus-live-preview" style="font-size:15px;font-weight:700;margin-top:2px;">${escapeHtml(preview)}</div>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="aug-small-btn primary" id="clus-apply-btn">Insert / Apply Cluster</button>
          <button class="aug-small-btn" id="clus-revert-btn">Reset Cluster</button>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:250px minmax(0,1fr);gap:12px;">
        <!-- Left: Papers in Cluster -->
        <div style="border:1px solid var(--q-veryverydark);background:var(--q-light);padding:8px;display:flex;flex-direction:column;gap:6px;">
          <div style="font-weight:700;">Papers in Citation Cluster (${items.length})</div>
          <div style="display:flex;flex-direction:column;gap:3px;">
            ${
              items.length === 0
                ? `<div style="color:var(--q-muted);padding:8px;">No papers in cluster yet. Add one below:</div>`
                : items
                    .map((it, idx) => {
                      const d = ctx.docs.find((x) => x.id === it.docId);
                      return `
                        <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 6px;border:1px solid var(--q-verydark);background:${idx === st.activeClusterIdx ? 'var(--q-surface)' : 'transparent'};cursor:pointer;" data-clus-sel="${idx}">
                          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:${idx === st.activeClusterIdx ? '700' : '400'};">@${escapeHtml(it.citekey)} (${d?.year ?? 'n.d.'})</span>
                          <button class="aug-small-btn" data-clus-rm="${idx}" title="Remove from cluster">✕</button>
                        </div>`;
                    })
                    .join('')
            }
          </div>
          <select id="clus-add-paper" style="margin-top:4px;padding:3px;border:1px solid var(--q-veryverydark);">
            <option value="">+ Add another paper to cluster...</option>
            ${ctx.docs
              .map(
                (d) =>
                  `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey)} — ${escapeHtml(d.title.slice(0, 36))}</option>`
              )
              .join('')}
          </select>
        </div>

        <!-- Right: Exact Qiqqa ClusterEditorControl fields -->
        <div style="border:1px solid var(--q-veryverydark);background:var(--q-surface);padding:10px;display:flex;flex-direction:column;gap:8px;">
          <div style="font-weight:700;border-bottom:1px solid var(--q-verydark);padding-bottom:4px;">
            Cluster Item Options ${cur ? `(@${escapeHtml(cur.citekey)})` : ''}
          </div>
          ${
            cur
              ? `
            <div class="bibtex-grid-row" style="grid-template-columns:145px minmax(0,1fr);">
              <label>Locator Type:</label>
              <select id="clus-loc-type">
                ${CSL_LOCATOR_TYPES.map((lt) => `<option value="${lt}" ${cur.locatorType === lt ? 'selected' : ''}>${lt}</option>`).join('')}
              </select>
            </div>
            <div class="bibtex-grid-row" style="grid-template-columns:145px minmax(0,1fr);">
              <label>Location (e.g. 42-45):</label>
              <input id="clus-loc-val" type="text" value="${escapeHtml(cur.locatorValue)}" placeholder="e.g. 14-18" />
            </div>
            <div class="bibtex-grid-row" style="grid-template-columns:145px minmax(0,1fr);">
              <label>Prefix (before):</label>
              <input id="clus-prefix" type="text" value="${escapeHtml(cur.prefix)}" placeholder="e.g. see also" />
            </div>
            <div class="bibtex-grid-row" style="grid-template-columns:145px minmax(0,1fr);">
              <label>Suffix (after):</label>
              <input id="clus-suffix" type="text" value="${escapeHtml(cur.suffix)}" placeholder="e.g. , emphasis added" />
            </div>
            <label style="display:inline-flex;align-items:center;gap:6px;margin-top:2px;">
              <input type="checkbox" id="clus-suppress-author" ${cur.suppressAuthor ? 'checked' : ''} />
              Suppress Author (render year &amp; page only)
            </label>
            <label style="display:inline-flex;align-items:center;gap:6px;">
              <input type="checkbox" id="clus-sep-author-date" ${st.separateAuthorDate ? 'checked' : ''} />
              Separate Author and Date — <em>Author (Year)</em>
            </label>`
              : `<div style="color:var(--q-muted);">Select or add a reference on the left to edit page numbers, prefixes, and suffixes.</div>`
          }
        </div>
      </div>
    </div>
  `;
}

function bindClusterEditorEvents(container: HTMLElement, st: QiqqaInCiteState, ctx: QiqqaInCiteCtx) {
  const refreshLivePreviewOnly = () => {
    const pv = container.querySelector<HTMLElement>('#clus-live-preview');
    if (pv) {
      pv.textContent = formatClusterPreview(
        st.clusterItems,
        ctx.docs,
        ctx.cslStyle,
        st.separateAuthorDate
      );
    }
  };

  container.querySelectorAll<HTMLElement>('[data-clus-sel]').forEach((el) =>
    el.addEventListener('click', () => {
      st.activeClusterIdx = Number(el.dataset.clusSel);
      ctx.onRerender();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-clus-rm]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      st.clusterItems.splice(Number(btn.dataset.clusRm), 1);
      ctx.onRerender();
    })
  );
  container.querySelector<HTMLSelectElement>('#clus-add-paper')?.addEventListener('change', (e) => {
    const id = (e.target as HTMLSelectElement).value;
    const d = ctx.docs.find((x) => x.id === id);
    if (!d) return;
    st.clusterItems.push({
      docId: d.id,
      citekey: d.citekey,
      locatorType: 'page',
      locatorValue: '',
      prefix: '',
      suffix: '',
      suppressAuthor: false,
    });
    st.activeClusterIdx = st.clusterItems.length - 1;
    ctx.onRerender();
  });

  const cur = st.clusterItems[st.activeClusterIdx];
  if (cur) {
    container.querySelector<HTMLSelectElement>('#clus-loc-type')?.addEventListener('change', (e) => {
      cur.locatorType = (e.target as HTMLSelectElement).value;
      refreshLivePreviewOnly();
    });
    container.querySelector<HTMLInputElement>('#clus-loc-val')?.addEventListener('input', (e) => {
      cur.locatorValue = (e.target as HTMLInputElement).value;
      refreshLivePreviewOnly();
    });
    container.querySelector<HTMLInputElement>('#clus-prefix')?.addEventListener('input', (e) => {
      cur.prefix = (e.target as HTMLInputElement).value;
      refreshLivePreviewOnly();
    });
    container.querySelector<HTMLInputElement>('#clus-suffix')?.addEventListener('input', (e) => {
      cur.suffix = (e.target as HTMLInputElement).value;
      refreshLivePreviewOnly();
    });
    container
      .querySelector<HTMLInputElement>('#clus-suppress-author')
      ?.addEventListener('change', (e) => {
        cur.suppressAuthor = (e.target as HTMLInputElement).checked;
        refreshLivePreviewOnly();
      });
    container
      .querySelector<HTMLInputElement>('#clus-sep-author-date')
      ?.addEventListener('change', (e) => {
        st.separateAuthorDate = (e.target as HTMLInputElement).checked;
        refreshLivePreviewOnly();
      });
  }

  container.querySelector('#clus-apply-btn')?.addEventListener('click', () => {
    if (st.clusterItems.length === 0) return;
    const formatted = formatClusterPreview(
      st.clusterItems,
      ctx.docs,
      ctx.cslStyle,
      st.separateAuthorDate
    );
    ctx.onInsertCitationIntoWord(
      formatted,
      st.clusterItems.map((i) => i.citekey)
    );
  });
  container.querySelector('#clus-revert-btn')?.addEventListener('click', () => {
    st.clusterItems = [];
    ctx.onRerender();
  });
}

function renderCslEditorHtml(st: QiqqaInCiteState, ctx: QiqqaInCiteCtx): string {
  const sampleItems: CitationClusterItem[] = ctx.docs.slice(0, 2).map((d) => ({
    docId: d.id,
    citekey: d.citekey,
    locatorType: 'page',
    locatorValue: '42',
    prefix: '',
    suffix: '',
    suppressAuthor: false,
  }));
  const sampleInText = formatClusterPreview(sampleItems, ctx.docs, ctx.cslStyle, false);
  const sampleBib =
    ctx.rustBibLines.length > 0
      ? ctx.rustBibLines.slice(0, 4).join('\n\n')
      : ctx.docs
          .slice(0, 3)
          .map(
            (d) =>
              `${d.authors_display} (${d.year ?? 'n.d.'}). ${d.title}. ${d.venue}.${d.doi ? ` https://doi.org/${d.doi}` : ''}`
          )
          .join('\n\n');

  return `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:10px;height:100%;">
      <div style="display:flex;flex-direction:column;gap:6px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>CSL 1.0.2 XML Style Definition (Citationberg / Hayagriva)</strong>
          <button class="aug-small-btn primary" id="csl-apply-xml">Apply Custom Style</button>
        </div>
        <textarea id="csl-xml-area" spellcheck="false" style="flex:1;min-height:280px;font-family:Consolas,monospace;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));padding:8px;border:1px solid var(--q-veryverydark);">${escapeHtml(st.customCslXml)}</textarea>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;border:1px solid var(--q-veryverydark);background:var(--q-light);padding:10px;overflow-y:auto;">
        <div style="font-weight:700;">Live Sample In-Text Citation:</div>
        <div style="padding:8px;background:var(--q-surface);border:1px solid var(--q-verydark);font-family:Georgia,serif;font-size:13.5px;">
          Recent local-first studies confirm sub-millisecond retrieval ${escapeHtml(sampleInText)}.
        </div>
        <div style="font-weight:700;margin-top:6px;">Live Sample Formatted Bibliography:</div>
        <div style="padding:8px;background:var(--q-surface);border:1px solid var(--q-verydark);font-family:Georgia,serif;font-size:12.5px;white-space:pre-wrap;line-height:1.55;">${escapeHtml(sampleBib)}</div>
      </div>
    </div>
  `;
}

function bindCslEditorEvents(container: HTMLElement, st: QiqqaInCiteState, ctx: QiqqaInCiteCtx) {
  container.querySelector<HTMLTextAreaElement>('#csl-xml-area')?.addEventListener('input', (e) => {
    st.customCslXml = (e.target as HTMLTextAreaElement).value;
  });
  container.querySelector('#csl-apply-xml')?.addEventListener('click', () => {
    const titleMatch = st.customCslXml.match(/<title>([^<]+)<\/title>/i);
    st.customCslName = titleMatch ? titleMatch[1].trim().slice(0, 28) : 'Custom CSL 1.0.2';
    ctx.onToast(`Activated custom CSL style "${st.customCslName}"`);
    ctx.onRerender();
  });
}

// Ctrl+Shift+Z PopupInCiteControl Modal
export function openPopupInCiteModal(
  docs: DocRecord[],
  cslStyle: 'apa' | 'ieee' | 'chicago' | 'nature',
  onCite: (formatted: string, citekeys: string[]) => void
) {
  document.getElementById('qiqqa-popup-incite')?.remove();
  const backdrop = document.createElement('div');
  backdrop.id = 'qiqqa-popup-incite';
  backdrop.className = 'qiqqa-modal-backdrop';

  let query = '';
  let selIdx = 0;
  let separateAuthor = false;
  let savedCaret: [number, number] | null = null;

  const closePopup = () => {
    window.removeEventListener('keydown', onEscGlobal, true);
    backdrop.remove();
  };
  const onEscGlobal = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePopup();
    }
  };
  window.addEventListener('keydown', onEscGlobal, true);

  const renderModal = () => {
    const q = query.trim().toLowerCase();
    const hits = docs
      .filter((d) =>
        !q
          ? true
          : `${d.title} ${d.authors_display} ${d.year ?? ''} ${d.citekey}`.toLowerCase().includes(q)
      )
      .slice(0, 12);
    selIdx = Math.min(Math.max(0, selIdx), Math.max(0, hits.length - 1));

    backdrop.innerHTML = `
      <div class="qiqqa-modal-window" style="width:660px;">
        <div class="qiqqa-modal-titlebar">
          <span>${icon('quote', 14)} Qiqqa Popup InCite (Ctrl+Shift+Z) — Quick Citation Insertion</span>
          <button class="dtl-tab-close" id="pop-inc-close">✕</button>
        </div>
        <div style="padding:10px;display:flex;flex-direction:column;gap:8px;background:var(--q-light);">
          <div style="display:flex;gap:6px;align-items:center;">
            <input id="pop-inc-input" type="text" value="${escapeHtml(query)}" placeholder="Type author, title, year, or @citekey and press Enter..." style="flex:1;padding:6px 8px;border:1px solid var(--q-veryverydark);font-size:13px;" />
            <label style="display:inline-flex;align-items:center;gap:4px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
              <input type="checkbox" id="pop-inc-narr" ${separateAuthor ? 'checked' : ''} /> Author (Year)
            </label>
          </div>
          <div style="max-height:280px;overflow-y:auto;border:1px solid var(--q-veryverydark);background:var(--q-surface);">
            ${hits
              .map(
                (d, idx) => `
              <div data-pop-idx="${idx}" style="padding:6px 10px;border-bottom:1px solid var(--q-verydark);cursor:pointer;background:${idx === selIdx ? 'var(--q-verydark)' : 'transparent'};">
                <div style="font-weight:700;">${escapeHtml(d.title)} (${d.year ?? 'n.d.'})</div>
                <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">${escapeHtml(d.authors_display)} · <strong>@${escapeHtml(d.citekey)}</strong></div>
              </div>`
              )
              .join('')}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">
            <span>↑/↓ select · Enter insert citation · Esc close</span>
            <button class="aug-small-btn primary" id="pop-inc-go">Insert Selected Citation</button>
          </div>
        </div>
      </div>
    `;

    const commit = (d: DocRecord | undefined) => {
      if (!d) return;
      const formatted = formatClusterPreview(
        [
          {
            docId: d.id,
            citekey: d.citekey,
            locatorType: 'page',
            locatorValue: '',
            prefix: '',
            suffix: '',
            suppressAuthor: false,
          },
        ],
        docs,
        cslStyle,
        separateAuthor
      );
      navigator.clipboard?.writeText(formatted).catch(() => {});
      onCite(formatted, [d.citekey]);
      closePopup();
    };

    backdrop.querySelector('#pop-inc-close')?.addEventListener('click', closePopup);
    backdrop.querySelector<HTMLInputElement>('#pop-inc-narr')?.addEventListener('change', (e) => {
      separateAuthor = (e.target as HTMLInputElement).checked;
    });
    const inp = backdrop.querySelector<HTMLInputElement>('#pop-inc-input');
    inp?.focus();
    const [cs, ce] = savedCaret ?? [inp?.value.length ?? 0, inp?.value.length ?? 0];
    inp?.setSelectionRange(cs, ce);
    inp?.addEventListener('input', (ev) => {
      if ((ev as InputEvent).isComposing) return;
      savedCaret = [inp.selectionStart ?? inp.value.length, inp.selectionEnd ?? inp.value.length];
      query = inp.value;
      selIdx = 0;
      renderModal();
    });
    inp?.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        savedCaret = [inp.selectionStart ?? inp.value.length, inp.selectionEnd ?? inp.value.length];
        selIdx = Math.min(hits.length - 1, selIdx + 1);
        renderModal();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        savedCaret = [inp.selectionStart ?? inp.value.length, inp.selectionEnd ?? inp.value.length];
        selIdx = Math.max(0, selIdx - 1);
        renderModal();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        commit(hits[selIdx]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closePopup();
      }
    });
    backdrop.querySelector('#pop-inc-go')?.addEventListener('click', () => commit(hits[selIdx]));
    backdrop.querySelectorAll<HTMLElement>('[data-pop-idx]').forEach((row) => {
      row.addEventListener('click', () => commit(hits[Number(row.dataset.popIdx)]));
    });
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closePopup();
  });
  document.body.appendChild(backdrop);
  renderModal();
}

// ============================================================================
// 2. QIQQA BIBTEX SNIFFER (`GoogleBibTexSnifferControl.xaml`, Ctrl+B)
// ============================================================================


export interface QiqqaSnifferState {
  currentDocId: string;
  pdfPage: number;
  rawMode: boolean;
  wizardAutoForward: boolean;
  poolMissing: boolean;
  poolSkipped: boolean;
  poolValidated: boolean;
  poolHasPdfOnly: boolean;
  skippedDocIds: Set<string>;
  validatedDocIds: Set<string>;
  query: string;
  loading: boolean;
  candidates: ScholarlySniffCandidate[];
}

export function createDefaultSnifferState(firstDocId: string, initialQuery = ''): QiqqaSnifferState {
  return {
    currentDocId: firstDocId,
    pdfPage: 1,
    rawMode: false,
    wizardAutoForward: true,
    poolMissing: true,
    poolSkipped: false,
    poolValidated: true,
    poolHasPdfOnly: false,
    skippedDocIds: new Set<string>(),
    validatedDocIds: new Set<string>(),
    query: initialQuery,
    loading: false,
    candidates: [],
  };
}

/** Searches Crossref. `error` is set when Crossref could not be reached, so callers can tell "offline" from "no results". */
export async function searchCrossref(
  query: string,
  existingCitekeys: Iterable<string> = []
): Promise<{ candidates: ScholarlySniffCandidate[]; error: string | null }> {
  const q = query.trim();
  if (!q) return { candidates: [], error: null };
  try {
    const url = `https://api.crossref.org/works?query=${encodeURIComponent(q)}&rows=6`;
    const resp = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (!resp.ok) return { candidates: [], error: `Crossref answered with HTTP ${resp.status}` };
    const data = (await resp.json()) as { message?: { items?: Parameters<typeof crossrefItemToCandidate>[0][] } };
    const used = new Set(existingCitekeys);
    return { candidates: (data.message?.items ?? []).map((it) => crossrefItemToCandidate(it, used)), error: null };
  } catch {
    return { candidates: [], error: 'Crossref could not be reached (offline or blocked)' };
  }
}

export async function queryCrossrefCandidates(query: string): Promise<ScholarlySniffCandidate[]> {
  return (await searchCrossref(query)).candidates;
}

export interface QiqqaSnifferCtx {
  snState: QiqqaSnifferState;
  docs: DocRecord[];
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  onRerender: () => void;
  onMutateDoc: (doc: DocRecord) => void;
  onAutoEnrichDoi: (doc: DocRecord, identifier: string) => void;
  onOpenDocTab: (docId: string) => void;
  onToast: (msg: string) => void;
}

export function renderQiqqaBibTexSnifferView(container: HTMLElement, ctx: QiqqaSnifferCtx) {
  const st = ctx.snState;
  const pool = ctx.docs.filter((d) => {
    if (st.poolHasPdfOnly && d.doc_kind !== 'pdf') return false;
    const isSkipped = st.skippedDocIds.has(d.id);
    const isValidated = st.validatedDocIds.has(d.id);
    const isMissing = !d.citekey || !d.year || (d.authors_display === 'Unknown Author' || !d.authors_display.trim());
    if (isSkipped) return st.poolSkipped;
    if (isMissing) return st.poolMissing;
    return st.poolValidated || isValidated;
  });
  const effectivePool = pool.length > 0 ? pool : ctx.docs;
  let poolIdx = effectivePool.findIndex((d) => d.id === st.currentDocId);
  if (poolIdx < 0) {
    poolIdx = 0;
    if (effectivePool[0]) st.currentDocId = effectivePool[0].id;
  }
  const doc = effectivePool[poolIdx] ?? ctx.docs[0] ?? null;
  if (!doc) {
    container.innerHTML = `<div style="padding:32px;text-align:center;color:var(--q-muted);">No documents in library to sniff.</div>`;
    return;
  }

  if (!st.query) {
    st.query = `${doc.title} ${doc.authors_display.split(';')[0] ?? ''}`.trim();
  }
  const extra = ctx.getExtra(doc);
  const rawBib = extra.rawBibtexOverride || formatDocBibtex(doc, extra);
  const bibComplete = Boolean(doc.title && doc.authors_display && doc.year && doc.citekey);

  const advanceNext = () => {
    const nextDoc = effectivePool[(poolIdx + 1) % effectivePool.length];
    if (nextDoc) {
      st.currentDocId = nextDoc.id;
      st.pdfPage = 1;
      st.query = `${nextDoc.title} ${nextDoc.authors_display.split(';')[0] ?? ''}`.trim();
      st.candidates = [];
    }
    ctx.onRerender();
  };

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
      <!-- Top Sniffer Wizard Bar -->
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left">
          ${renderToolbarButtonHtml({
            id: 'snf-prev',
            iconName: 'arrow_left',
            caption: 'Prev\nDoc',
            tooltip: 'Previous document in Sniffer pool.',
          })}
          ${renderToolbarButtonHtml({
            id: 'snf-next',
            iconName: 'arrow_right',
            caption: 'Next\nDoc',
            tooltip: 'Next document in Sniffer pool.',
          })}
          <div style="padding:0 10px;display:flex;flex-direction:column;justify-content:center;">
            <div style="font-weight:700;">Document ${poolIdx + 1} of ${effectivePool.length} in Sniffer Pool</div>
            <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">Select any title/author text on the left to auto-sniff BibTeX below!</div>
          </div>
          <span class="aug-spacer"></span>
          ${renderToolbarButtonHtml({
            id: 'snf-wizard-toggle',
            iconName: 'wizard',
            caption: 'Wizard\nAuto-Next',
            checked: st.wizardAutoForward,
            tooltip: 'Automatically advance to the next paper as soon as you import or validate BibTeX.',
          })}
          ${renderToolbarButtonHtml({
            id: 'snf-validate',
            iconName: 'review',
            caption: 'Validate &\nNext (Num5)',
            tooltip: 'Mark BibTeX validated and advance (Shortcut: Numpad 5 or Alt+Right).',
          })}
          ${renderToolbarButtonHtml({
            id: 'snf-skip',
            iconName: 'close',
            caption: 'Skip\nForever (#)',
            tooltip: 'Mark BibTeX skipped (#) so Sniffer skips this PDF on future passes.',
          })}
          ${renderToolbarButtonHtml({
            id: 'snf-clear',
            iconName: 'trash',
            caption: 'Clear\nBibTeX',
            tooltip: 'Clear current BibTeX fields.',
          })}
          ${renderToolbarButtonHtml({
            id: 'snf-open-doc',
            iconName: 'pdf',
            caption: 'Open Full\nReader',
            tooltip: 'Open this document in full PDF/EPUB Reading Control.',
          })}
        </div>

        <div class="aug-toolbar-right" style="gap:8px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">
          <label><input type="checkbox" id="snf-f-missing" ${st.poolMissing ? 'checked' : ''} /> Missing</label>
          <label><input type="checkbox" id="snf-f-valid" ${st.poolValidated ? 'checked' : ''} /> Populated</label>
          <label><input type="checkbox" id="snf-f-skip" ${st.poolSkipped ? 'checked' : ''} /> Skipped (#)</label>
          <label><input type="checkbox" id="snf-f-pdf" ${st.poolHasPdfOnly ? 'checked' : ''} /> Has PDF</label>
        </div>
      </div>

      <!-- Upper Half: PDF Header/Text Selector with Surname Goodness-of-Fit Highlights (Left) | Green BibTeX Editor (Right) -->
      <div style="flex:1.15;min-height:0;display:grid;grid-template-columns:1.1fr 0.9fr;border-bottom:2px solid var(--q-veryverydark);overflow:hidden;" id="snf-focus-zone" tabindex="0">
        <!-- Upper-Left: PDF Page + Selectable Text (Selecting text auto-queries Sniffer!) -->
        <div style="display:flex;flex-direction:column;border-right:1px solid var(--q-veryverydark);overflow:hidden;background:var(--q-base);">
          <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 8px;background:var(--q-light);border-bottom:1px solid var(--q-verydark);font-size:max(11px, calc(11px * var(--q-fs, 1)));">
            <span><strong>Step 1:</strong> Select title/author text to query · <span style="background:#fecdd3;padding:0 4px;border-radius:2px;color:#4c0519;">Author Surnames</span> highlight when BibTeX matches!</span>
            <span style="display:inline-flex;gap:4px;align-items:center;flex:0 0 auto;white-space:nowrap;">
              <button class="aug-small-btn" id="snf-pg-prev">◀</button>
              <span style="white-space:nowrap;">p.&nbsp;${st.pdfPage}</span>
              <button class="aug-small-btn" id="snf-pg-next">▶</button>
            </span>
          </div>
          <div class="snf-page-and-text" style="flex:1;overflow:auto;padding:8px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:10px;align-items:start;">
            <canvas id="snf-pdf-canvas" class="snf-pdf-canvas" style="background:#fff;border:1px solid #64748b;max-width:100%;height:auto;box-shadow:0 2px 6px rgba(0,0,0,0.18);"></canvas>
            <div id="snf-selectable-text" class="qiqqa-selectable" style="min-width:0;overflow-wrap:anywhere;padding:10px;background:var(--q-surface);border:1px solid var(--q-veryverydark);line-height:1.55;font-size:max(12.5px, calc(12.5px * var(--q-fs, 1)));">
              <div style="font-size:15px;font-weight:700;margin-bottom:4px;">${highlightGoodnessOfFitHtml(doc.title, doc)}</div>
              <div style="color:var(--q-link);margin-bottom:6px;">${highlightGoodnessOfFitHtml(doc.authors_display, doc)} (${doc.year ? `<span style="background:#fef08a;padding:0 3px;border-radius:2px;color:#713f12;">${doc.year}</span>` : 'n.d.'}) — <em>${escapeHtml(doc.venue)}</em></div>
              ${doc.doi ? `<div style="font-family:Consolas,monospace;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-bottom:6px;">DOI: ${escapeHtml(doc.doi)}</div>` : ''}
              <p style="margin:0;">${highlightGoodnessOfFitHtml(doc.abstract_text, doc)}</p>
            </div>
          </div>
        </div>

        <!-- Upper-Right: Goodness-of-Fit Green BibTeXEditorControl -->
        <div style="display:flex;flex-direction:column;overflow:auto;padding:8px;background:var(--q-surface);">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px 8px;margin-bottom:4px;">
            <strong style="white-space:nowrap;">Step 2: BibTeX ${bibComplete ? '✓ complete' : '· fields missing'}</strong>
            <button class="aug-small-btn" id="snf-toggle-raw">${st.rawMode ? 'Switch to Form Grid' : '⇄ Raw BibTeX'}</button>
          </div>
          <div class="bibtex-editor-box ${bibComplete ? '' : 'missing'}" style="flex:1;display:flex;flex-direction:column;">
            ${
              st.rawMode
                ? `<textarea id="snf-raw-bib" spellcheck="false" style="flex:1;width:100%;font-family:Consolas,monospace;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));background:transparent;color:var(--q-text);border:none;resize:none;">${escapeHtml(rawBib)}</textarea>`
                : `
              <div class="bibtex-grid-row"><label for="snf-f-key"><strong>CiteKey</strong></label><input id="snf-f-key" value="${escapeHtml(doc.citekey)}" /></div>
              <div class="bibtex-grid-row"><label for="snf-f-title"><strong>Title</strong></label><input id="snf-f-title" value="${escapeHtml(doc.title)}" /></div>
              <div class="bibtex-grid-row"><label for="snf-f-author"><strong>Author</strong></label><input id="snf-f-author" value="${escapeHtml(doc.authors_display)}" /></div>
              <div class="bibtex-grid-row"><label for="snf-f-year"><strong>Year</strong></label><input id="snf-f-year" value="${doc.year ?? ''}" /></div>
              <div class="bibtex-grid-row"><label for="snf-f-venue">Publication</label><input id="snf-f-venue" value="${escapeHtml(doc.venue)}" /></div>
              <div class="bibtex-grid-row"><label for="snf-f-doi">DOI</label><input id="snf-f-doi" value="${escapeHtml(doc.doi ?? '')}" /></div>`
            }
          </div>
        </div>
      </div>

      <!-- Bottom Half: Live Crossref / OpenAlex / DOI Scholarly BibTeX Search & 1-Click Import -->
      <div style="flex:0.95;min-height:0;display:flex;flex-direction:column;background:var(--q-verylight);overflow:hidden;">
        <div style="display:flex;gap:6px;align-items:center;padding:6px 10px;background:var(--q-base);border-bottom:1px solid var(--q-veryverydark);">
          <strong>Crossref search:</strong>
          <input id="snf-query-input" type="text" aria-label="Crossref search terms" value="${escapeHtml(st.query)}" style="flex:1;padding:4px 7px;border:1px solid var(--q-veryverydark);background:var(--q-surface);" placeholder="Title, authors, DOI, or arXiv ID..." />
          <button class="aug-small-btn primary" id="snf-run-search">${st.loading ? 'Searching Crossref…' : 'Search Crossref'}</button>
          <button class="aug-small-btn" id="snf-enrich-doi" title="Run Rust TLS Crossref/OpenAlex/S2/arXiv identifier resolver">Resolve Exact DOI/arXiv</button>
        </div>

        <div style="flex:1;overflow-y:auto;padding:8px;display:flex;flex-direction:column;gap:6px;">
          ${
            st.candidates.length === 0
              ? `<div style="padding:18px;text-align:center;color:var(--q-muted);">
                  Click <strong>Search Crossref</strong> (or select text on the PDF above) to fetch live BibTeX candidates for <em>${escapeHtml(doc.title)}</em>.
                </div>`
              : st.candidates
                  .map(
                    (c, idx) => `
                <div style="display:grid;grid-template-columns:1fr auto;gap:10px;padding:8px 10px;border:1px solid var(--q-veryverydark);background:var(--q-surface);align-items:start;">
                  <div>
                    <div style="font-weight:700;font-size:12.5px;">${escapeHtml(c.title)} (${c.year ?? 'n.d.'}) <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-link);">[${escapeHtml(c.source)}]</span></div>
                    <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);margin-bottom:4px;">${escapeHtml(c.authors)} — <em>${escapeHtml(c.venue)}</em> ${c.doi ? `· DOI: ${escapeHtml(c.doi)}` : ''}</div>
                    <pre style="margin:0;padding:5px;background:var(--q-light);border:1px solid var(--q-verydark);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));white-space:pre-wrap;">${escapeHtml(c.bibtex)}</pre>
                  </div>
                  <button class="aug-small-btn primary" data-snf-import="${idx}" style="padding:6px 10px;">Import into BibTeX ↑</button>
                </div>`
                  )
                  .join('')
          }
        </div>
      </div>
    </div>
  `;

  // Render Real PDF Page thumbnail for ALL PDFs (including synthetic PDFs for seed seed docs!)
  const canvas = container.querySelector<HTMLCanvasElement>('#snf-pdf-canvas');
  if (canvas && doc.doc_kind === 'pdf') {
    const src = doc.localPdfBytes
      ? { data: doc.localPdfBytes }
      : isTauriRuntime() && doc.content_blake3
        ? { url: studioCasUrl(doc.content_blake3, 'pdf'), blake3: doc.content_blake3 }
        : doc.id.startsWith('doc-')
          ? { data: getOrBuildSyntheticPdfBytes(doc) }
          : null;
    if (src) {
      void (async () => {
        try {
          const handle = await loadPdfDocument(`snf-${doc.id}`, src);
          const pg = Math.min(handle.numPages, Math.max(1, st.pdfPage));
          // Render the page large enough to read titles and authors (Sniffer's Step 1), within the pane width.
          const avail = canvas.parentElement?.clientWidth ?? 600;
          const scale = Math.max(0.44, Math.min(1.1, (avail >= 520 ? avail * 0.55 : avail - 20) / 612));
          await renderPdfPageToCanvas(handle.doc, pg, canvas, { scale });
        } catch {
          // Fallback placeholder
        }
      })();
    }
  } else if (canvas) {
    const g = canvas.getContext('2d');
    canvas.width = 210;
    canvas.height = 270;
    if (g) {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 210, 270);
      g.fillStyle = '#1e3a8a';
      g.font = 'bold 12px sans-serif';
      g.fillText(doc.doc_kind.toUpperCase(), 14, 26);
      g.fillStyle = '#111827';
      g.font = '11px serif';
      const words = doc.title.split(' ');
      let line = '';
      let y = 52;
      for (const w of words) {
        if ((line + w).length > 26) {
          g.fillText(line, 14, y);
          line = `${w} `;
          y += 16;
        } else {
          line += `${w} `;
        }
      }
      if (line) g.fillText(line, 14, y);
    }
  }

  // Selecting text in Upper-Left automatically triggers query update + search!
  const runSniffQuery = async () => {
    st.loading = true;
    ctx.onRerender();
    const { candidates: remote, error } = await searchCrossref(
      st.query,
      ctx.docs.map((d) => d.citekey)
    );
    st.loading = false;
    st.candidates = remote;
    if (error) {
      ctx.onToast(`${error}. Your library is unchanged; try again when you are online.`);
    } else if (remote.length === 0) {
      ctx.onToast('Crossref found no matches. Try a shorter title phrase or the exact DOI.');
    }
    ctx.onRerender();
  };

  container.querySelector('#snf-selectable-text')?.addEventListener('mouseup', () => {
    const sel = window.getSelection()?.toString().trim() ?? '';
    if (sel.length >= 4) {
      st.query = sel.slice(0, 140);
      void runSniffQuery();
    }
  });

  container.querySelector('#snf-prev')?.addEventListener('click', () => {
    const prev = effectivePool[(poolIdx - 1 + effectivePool.length) % effectivePool.length];
    if (prev) {
      st.currentDocId = prev.id;
      st.query = `${prev.title} ${prev.authors_display.split(';')[0] ?? ''}`.trim();
      st.candidates = [];
      ctx.onRerender();
    }
  });
  container.querySelector('#snf-next')?.addEventListener('click', advanceNext);
  container.querySelector('#snf-pg-prev')?.addEventListener('click', () => {
    st.pdfPage = Math.max(1, st.pdfPage - 1);
    ctx.onRerender();
  });
  container.querySelector('#snf-pg-next')?.addEventListener('click', () => {
    st.pdfPage += 1;
    ctx.onRerender();
  });

  const validateAndAdvance = () => {
    st.validatedDocIds.add(doc.id);
    ctx.onMutateDoc(doc);
    ctx.onToast(`Validated BibTeX for @${doc.citekey}`);
    advanceNext();
  };

  container.querySelector('#snf-wizard-toggle')?.addEventListener('click', () => {
    st.wizardAutoForward = !st.wizardAutoForward;
    ctx.onRerender();
  });
  container.querySelector('#snf-validate')?.addEventListener('click', validateAndAdvance);
  // Bind on #snf-focus-zone (freshly created each render) so listeners never accumulate on container!
  container.querySelector<HTMLElement>('#snf-focus-zone')?.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.code === 'Numpad5' || (e.altKey && e.key === 'ArrowRight')) {
      e.preventDefault();
      validateAndAdvance();
    }
  });

  container.querySelector('#snf-skip')?.addEventListener('click', () => {
    st.skippedDocIds.add(doc.id);
    ctx.onToast(`Marked "${doc.title.slice(0, 30)}" skipped (#) in BibTeX Sniffer`);
    advanceNext();
  });
  container.querySelector('#snf-clear')?.addEventListener('click', () => {
    doc.citekey = '';
    doc.venue = '';
    doc.doi = null;
    extra.rawBibtexOverride = '';
    ctx.onMutateDoc(doc);
    ctx.onRerender();
  });
  container.querySelector('#snf-open-doc')?.addEventListener('click', () => ctx.onOpenDocTab(doc.id));
  container.querySelector('#snf-toggle-raw')?.addEventListener('click', () => {
    st.rawMode = !st.rawMode;
    ctx.onRerender();
  });

  // Pool checkboxes
  const bindPoolChk = (id: string, key: 'poolMissing' | 'poolValidated' | 'poolSkipped' | 'poolHasPdfOnly') => {
    container.querySelector<HTMLInputElement>(id)?.addEventListener('change', (e) => {
      st[key] = (e.target as HTMLInputElement).checked;
      ctx.onRerender();
    });
  };
  bindPoolChk('#snf-f-missing', 'poolMissing');
  bindPoolChk('#snf-f-valid', 'poolValidated');
  bindPoolChk('#snf-f-skip', 'poolSkipped');
  bindPoolChk('#snf-f-pdf', 'poolHasPdfOnly');

  // Form edits
  const bindField = (id: string, apply: (v: string) => void) => {
    container.querySelector<HTMLInputElement>(id)?.addEventListener('change', (e) => {
      apply((e.target as HTMLInputElement).value.trim());
      ctx.onMutateDoc(doc);
      ctx.onRerender();
    });
  };
  bindField('#snf-f-key', (v) => (doc.citekey = v));
  bindField('#snf-f-title', (v) => (doc.title = v || doc.title));
  bindField('#snf-f-author', (v) => (doc.authors_display = v));
  bindField('#snf-f-year', (v) => (doc.year = Number(v) || null));
  bindField('#snf-f-venue', (v) => (doc.venue = v));
  bindField('#snf-f-doi', (v) => (doc.doi = v || null));

  container.querySelector<HTMLTextAreaElement>('#snf-raw-bib')?.addEventListener('change', (e) => {
    const raw = (e.target as HTMLTextAreaElement).value;
    extra.rawBibtexOverride = raw;
    const hdr = raw.match(/@\s*([a-zA-Z]+)\s*\{\s*([^,\s]+)\s*,/);
    if (hdr?.[2]) doc.citekey = hdr[2].trim();
    const fieldRx = /\b([a-zA-Z_]+)\s*=\s*(?:\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}|"([^"]*)")/g;
    for (const m of raw.matchAll(fieldRx)) {
      const k = m[1].toLowerCase();
      const val = (m[2] ?? m[3] ?? '').trim();
      if (!val) continue;
      if (k === 'title') doc.title = val.replace(/^\{+|\}+$/g, '');
      else if (k === 'author') doc.authors_display = val.replace(/\s+and\s+/gi, '; ');
      else if (k === 'year') doc.year = Number(val.match(/\d{4}/)?.[0] ?? '') || doc.year;
      else if (k === 'journal' || k === 'booktitle') doc.venue = val;
      else if (k === 'doi') doc.doi = val;
    }
    ctx.onMutateDoc(doc);
  });

  const qInp = container.querySelector<HTMLInputElement>('#snf-query-input');
  qInp?.addEventListener('input', () => {
    st.query = qInp.value;
  });
  qInp?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void runSniffQuery();
  });
  container.querySelector('#snf-run-search')?.addEventListener('click', () => void runSniffQuery());
  container.querySelector('#snf-enrich-doi')?.addEventListener('click', () => {
    ctx.onAutoEnrichDoi(doc, doc.doi || st.query);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-snf-import]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const c = st.candidates[Number(btn.dataset.snfImport)];
      if (!c) return;
      doc.title = c.title;
      doc.authors_display = c.authors;
      doc.year = c.year;
      doc.venue = c.venue;
      doc.doi = c.doi;
      doc.citekey = c.citekey;
      extra.rawBibtexOverride = c.bibtex;
      st.validatedDocIds.add(doc.id);
      ctx.onMutateDoc(doc);
      ctx.onToast(`Imported BibTeX @${c.citekey} from ${c.source}.`);
      if (st.wizardAutoForward) advanceNext();
      else ctx.onRerender();
    })
  );
}

// Qiqqa Exhibit image020 #7: Highlight matched author surnames in warm coral/amber on PDF preview!
function highlightGoodnessOfFitHtml(raw: string, doc: DocRecord): string {
  let html = escapeHtml(raw);
  const surnames = doc.authors_display
    .split(/;| and /i)
    .map((part) => {
      const trimmed = part.trim();
      if (!trimmed) return '';
      return trimmed.includes(',') ? trimmed.split(',')[0].trim() : trimmed.split(/\s+/).pop() || '';
    })
    .filter((s) => s.length >= 2);

  const palette = ['#fecdd3', '#fde68a', '#bae6fd', '#bbf7d0'];
  surnames.forEach((surname, idx) => {
    const safe = escapeHtml(surname).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!safe) return;
    const col = palette[idx % palette.length];
    html = html.replace(
      new RegExp(`\\b(${safe})\\b`, 'gi'),
      `<span style="background:${col};padding:0 3px;border-radius:2px;color:#0f172a;font-weight:600;">$1</span>`
    );
  });
  return html;
}

// ============================================================================
// 3. QIQQA WEB BROWSER & 12 SCHOLARLY SEARCHERS (`WebBrowserHostControl.xaml`)
// ============================================================================

export interface WebSearcherDef {
  id: string;
  title: string;
  urlTemplate: string;
  enabled: boolean;
}

export const DEFAULT_QIQQA_WEB_SEARCHERS: WebSearcherDef[] = [
  { id: 'crossref', title: 'Crossref Live API', urlTemplate: 'https://search.crossref.org/?q={0}', enabled: true },
  { id: 'scholar', title: 'Google Scholar', urlTemplate: 'https://scholar.google.com/scholar?q={0}', enabled: true },
  { id: 'pubmed', title: 'PubMed / NCBI', urlTemplate: 'https://pubmed.ncbi.nlm.nih.gov/?term={0}', enabled: true },
  { id: 'arxiv', title: 'arXiv.org Preprints', urlTemplate: 'https://arxiv.org/search/?query={0}&searchtype=all', enabled: true },
  { id: 'openalex', title: 'OpenAlex Works', urlTemplate: 'https://openalex.org/works?search={0}', enabled: true },
  { id: 's2', title: 'Semantic Scholar', urlTemplate: 'https://www.semanticscholar.org/search?q={0}', enabled: true },
  { id: 'ieee', title: 'IEEE Xplore', urlTemplate: 'https://ieeexplore.ieee.org/search/searchresult.jsp?newsearch=true&queryText={0}', enabled: false },
  { id: 'acm', title: 'ACM Digital Library', urlTemplate: 'https://dl.acm.org/action/doSearch?AllField={0}', enabled: false },
  { id: 'jstor', title: 'JSTOR', urlTemplate: 'https://www.jstor.org/action/doBasicSearch?Query={0}', enabled: false },
  { id: 'dblp', title: 'DBLP CS Bibliography', urlTemplate: 'https://dblp.org/search?q={0}', enabled: true },
  { id: 'wiki', title: 'Wikipedia', urlTemplate: 'https://en.wikipedia.org/w/index.php?search={0}', enabled: true },
  { id: 'dict', title: 'Dictionary / Wiktionary', urlTemplate: 'https://en.wiktionary.org/wiki/{0}', enabled: false },
];

export interface QiqqaWebBrowserState {
  activeTabId: string; // 'prefs' or searcher id
  addressUrl: string;
  searchQuery: string;
  ezProxyPrefix: string;
  searchers: WebSearcherDef[];
  liveResults: ScholarlySniffCandidate[];
  loading: boolean;
}

export function createDefaultWebBrowserState(initialQuery = ''): QiqqaWebBrowserState {
  return {
    activeTabId: 'crossref',
    addressUrl: 'https://scholar.google.com',
    searchQuery: initialQuery || 'local-first research active recall FSRS',
    ezProxyPrefix: '',
    searchers: DEFAULT_QIQQA_WEB_SEARCHERS.map((s) => ({ ...s })),
    liveResults: [],
    loading: false,
  };
}

export function renderQiqqaWebBrowserView(
  container: HTMLElement,
  wState: QiqqaWebBrowserState,
  onRerender: () => void,
  onImportCandidateToLibrary: (cand: ScholarlySniffCandidate) => void,
  onResolveIdentifierToLibrary: (ident: string) => void,
  onToast: (msg: string) => void
) {
  const enabledSearchers = wState.searchers.filter((s) => s.enabled);
  const activeSearcher = enabledSearchers.find((s) => s.id === wState.activeTabId) ?? enabledSearchers[0];
  const resolvedUrl = activeSearcher
    ? (wState.ezProxyPrefix ? wState.ezProxyPrefix : '') +
      activeSearcher.urlTemplate.replace('{0}', encodeURIComponent(wState.searchQuery))
    : wState.addressUrl;

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
      <!-- WebBrowserHostControl.xaml: Top Navigation & Searcher Bar -->
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left" style="flex:1;gap:6px;">
          ${renderToolbarButtonHtml({
            id: 'web-run-live',
            iconName: 'search',
            caption: 'Search\nScholar',
            tooltip: 'Execute scholarly search across active Qiqqa Web Searchers.',
          })}
          <div style="display:flex;flex-direction:column;gap:3px;flex:1;min-width:260px;">
            <div style="display:flex;gap:4px;align-items:center;">
              <span style="width:95px;font-weight:600;">Search Query:</span>
              <input id="web-q-input" type="text" value="${escapeHtml(wState.searchQuery)}" style="flex:1;padding:3px 6px;border:1px solid var(--q-veryverydark);background:var(--q-surface);" placeholder="Enter paper title, topic, author, DOI, or arXiv ID..." />
            </div>
            <div style="display:flex;gap:4px;align-items:center;">
              <span style="width:95px;color:var(--q-muted);">Web Address:</span>
              <input id="web-url-input" type="text" value="${escapeHtml(resolvedUrl)}" style="flex:1;padding:2px 6px;border:1px solid var(--q-verydark);background:var(--q-surface);font-size:max(11px, calc(11px * var(--q-fs, 1)));" />
              <button class="aug-small-btn" id="web-open-ext" title="Open URL in system browser">Open External ↗</button>
            </div>
          </div>
          <span class="aug-spacer"></span>
          ${renderToolbarButtonHtml({
            id: 'web-grab-doi',
            iconName: 'import',
            caption: 'Grab DOI /\narXiv to Lib',
            tooltip: 'Capture a DOI or arXiv identifier directly into your active Qiqqa library.',
          })}
          ${renderToolbarButtonHtml({
            id: 'web-print',
            iconName: 'print',
            caption: 'Print',
            tooltip: 'Print current Web Searcher results.',
          })}
        </div>
      </div>

      <!-- Searcher Tab Strip (Cog Preferences + Enabled Qiqqa Web Searchers) -->
      <div class="q-sub-tabs">
        <button class="q-sub-tab ${wState.activeTabId === 'prefs' ? 'active' : ''}" data-web-tab="prefs" title="Configure Qiqqa Web Searchers & University EZProxy">⚙ Searcher Preferences</button>
        ${enabledSearchers
          .map(
            (s) =>
              `<button class="q-sub-tab ${wState.activeTabId === s.id ? 'active' : ''}" data-web-tab="${s.id}">${escapeHtml(s.title)}</button>`
          )
          .join('')}
      </div>

      <!-- Tab Content -->
      <div style="flex:1;overflow-y:auto;padding:12px;background:var(--q-surface);">
        ${
          wState.activeTabId === 'prefs'
            ? `
          <div style="max-width:740px;display:flex;flex-direction:column;gap:10px;">
            <div style="font-size:14px;font-weight:700;">Qiqqa Web Searcher Preferences &amp; University EZProxy</div>
            <div style="padding:8px 10px;border:1px solid var(--q-veryverydark);background:var(--q-light);">
              <label style="font-weight:700;display:block;margin-bottom:4px;">University Library EZProxy Prefix (optional):</label>
              <input id="web-ezproxy" type="text" value="${escapeHtml(wState.ezProxyPrefix)}" placeholder="e.g. https://ezproxy.university.edu/login?url=" style="width:100%;padding:4px 6px;border:1px solid var(--q-veryverydark);" />
            </div>
            <div style="border:1px solid var(--q-veryverydark);padding:8px;">
              <div style="font-weight:700;margin-bottom:6px;">Active Web Searcher Tabs (12 Classic Qiqqa Engines):</div>
              ${wState.searchers
                .map(
                  (s, idx) => `
                <label style="display:flex;justify-content:space-between;align-items:center;padding:4px 6px;border-bottom:1px solid var(--q-light);">
                  <span><input type="checkbox" data-web-toggle="${idx}" ${s.enabled ? 'checked' : ''} /> <strong>${escapeHtml(s.title)}</strong></span>
                  <code style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">${escapeHtml(s.urlTemplate)}</code>
                </label>`
                )
                .join('')}
            </div>
          </div>`
            : `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;margin-bottom:10px;background:var(--q-light);border:1px solid var(--q-veryverydark);">
            <div>
              <strong>${escapeHtml(activeSearcher?.title ?? 'Scholarly Search')}</strong> — Target URL:
              <a href="${escapeHtml(resolvedUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--q-link);">${escapeHtml(resolvedUrl.slice(0, 82))}…</a>
            </div>
            <a href="${escapeHtml(resolvedUrl)}" target="_blank" rel="noopener noreferrer" class="aug-small-btn">Launch in Browser ↗</a>
          </div>
          ${
            wState.loading
              ? `<div style="padding:28px;text-align:center;color:var(--q-muted);">Querying live scholarly index for "${escapeHtml(wState.searchQuery)}"…</div>`
              : wState.liveResults.length === 0
                ? `<div style="padding:24px;text-align:center;color:var(--q-muted);">
                    Press <strong>Search Scholar</strong> (or Enter in Search Query) to pull live bibliographic records with 1-click import into your Qiqqa Library!
                  </div>`
                : wState.liveResults
                    .map(
                      (r, i) => `
                  <div style="padding:10px 12px;margin-bottom:8px;border:1px solid var(--q-veryverydark);background:var(--q-verylight);display:flex;justify-content:space-between;gap:12px;align-items:center;">
                    <div>
                      <div style="font-weight:700;font-size:13px;color:var(--q-link);">${escapeHtml(r.title)} (${r.year ?? 'n.d.'})</div>
                      <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-top:2px;">${escapeHtml(r.authors)} — <em>${escapeHtml(r.venue)}</em></div>
                      ${r.doi ? `<div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);font-family:Consolas,monospace;">DOI: ${escapeHtml(r.doi)} · @${escapeHtml(r.citekey)}</div>` : ''}
                    </div>
                    <button class="aug-small-btn primary" data-web-import="${i}">+ Grab into Qiqqa Library</button>
                  </div>`
                    )
                    .join('')
          }`
        }
      </div>
    </div>
  `;

  const execSearch = async () => {
    wState.loading = true;
    onRerender();
    const res = await searchCrossref(wState.searchQuery);
    wState.liveResults = res.candidates;
    wState.loading = false;
    if (res.error) {
      onToast(`${res.error}. Nothing was imported.`);
      onRerender();
      return;
    }
    const engineLabel = activeSearcher?.title ?? 'Crossref';
    onToast(
      activeSearcher && activeSearcher.id !== 'crossref'
        ? `Fetched ${wState.liveResults.length} scholarly record(s) + ready to launch ${engineLabel}`
        : `Found ${wState.liveResults.length} scholarly record(s) for "${wState.searchQuery}"`
    );
    onRerender();
  };

  const qInput = container.querySelector<HTMLInputElement>('#web-q-input');
  qInput?.addEventListener('input', () => {
    wState.searchQuery = qInput.value;
    const nextUrl = activeSearcher
      ? (wState.ezProxyPrefix ? wState.ezProxyPrefix : '') +
        activeSearcher.urlTemplate.replace('{0}', encodeURIComponent(wState.searchQuery))
      : wState.addressUrl;
    const urlInp = container.querySelector<HTMLInputElement>('#web-url-input');
    if (urlInp) urlInp.value = nextUrl;
  });
  qInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void execSearch();
  });
  container.querySelector('#web-run-live')?.addEventListener('click', () => void execSearch());
  container.querySelector('#web-open-ext')?.addEventListener('click', () => {
    const curUrl =
      container.querySelector<HTMLInputElement>('#web-url-input')?.value || resolvedUrl;
    window.open(curUrl, '_blank', 'noopener,noreferrer');
  });
  container.querySelector('#web-print')?.addEventListener('click', () => window.print());
  container.querySelector('#web-grab-doi')?.addEventListener('click', () => {
    const ident = window.prompt(
      'Enter DOI (e.g. 10.1145/3534678.3539081) or arXiv ID (e.g. 2504.10258) to grab into your Qiqqa Library:',
      wState.searchQuery
    );
    if (ident?.trim()) onResolveIdentifierToLibrary(ident.trim());
  });

  container.querySelectorAll<HTMLButtonElement>('[data-web-tab]').forEach((btn) =>
    btn.addEventListener('click', () => {
      wState.activeTabId = btn.dataset.webTab!;
      onRerender();
    })
  );
  container.querySelector<HTMLInputElement>('#web-ezproxy')?.addEventListener('change', (e) => {
    wState.ezProxyPrefix = (e.target as HTMLInputElement).value.trim();
    onRerender();
  });
  container.querySelectorAll<HTMLInputElement>('[data-web-toggle]').forEach((chk) =>
    chk.addEventListener('change', () => {
      const idx = Number(chk.dataset.webToggle);
      if (wState.searchers[idx]) wState.searchers[idx].enabled = chk.checked;
      onRerender();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-web-import]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const cand = wState.liveResults[Number(btn.dataset.webImport)];
      if (cand) onImportCandidateToLibrary(cand);
    })
  );
}

// ============================================================================
// 4. QIQQA ANNOTATION REPORT OPTIONS MODAL & VIEWER TAB
// ============================================================================

export interface AnnotationReportConfig {
  includeHighlights: boolean;
  includeBoxNotes: boolean;
  includeInks?: boolean;
  includeComments: boolean;
  includeAbstract: boolean;
  includeBibtex: boolean;
  includeAllDocs?: boolean;
  onlyFavourites: boolean;
  minRating: number;
  stageFilter: string;
  followUpAfter?: string;
  imageOverride?: 'respect' | 'show_all' | 'hide_all';
  textOverride?: 'respect' | 'show_all' | 'hide_all';
  selectedTags: Set<string>;
}

export function openAnnotationReportOptionsModal(
  docs: DocRecord[],
  onGenerateReportTab: (filteredDocs: DocRecord[], cfg: AnnotationReportConfig) => void,
  getExtra?: (d: DocRecord) => DocExtraUserMeta
) {
  document.getElementById('qiqqa-annrep-modal')?.remove();
  const annotTagSet = new Set<string>();
  for (const d of docs) {
    for (const t of d.tags) annotTagSet.add(t);
    if (getExtra) {
      const ex = ensureDocExtraNormalized(getExtra(d));
      for (const b of ex.boxAnnotations) for (const t of b.tags) annotTagSet.add(t);
      for (const h of ex.highlights ?? []) for (const t of h.tags) annotTagSet.add(t);
    }
  }
  const allTags = Array.from(annotTagSet).sort();

  const cfg: AnnotationReportConfig = {
    includeHighlights: true,
    includeBoxNotes: true,
    includeInks: true,
    includeComments: true,
    includeAbstract: true,
    includeBibtex: false,
    includeAllDocs: true,
    onlyFavourites: false,
    minRating: 0,
    stageFilter: '',
    followUpAfter: '',
    imageOverride: 'respect',
    textOverride: 'respect',
    selectedTags: new Set<string>(),
  };

  const backdrop = document.createElement('div');
  backdrop.id = 'qiqqa-annrep-modal';
  backdrop.className = 'qiqqa-modal-backdrop';
  const closeModal = () => {
    window.removeEventListener('keydown', onEsc, true);
    backdrop.remove();
  };
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    }
  };
  window.addEventListener('keydown', onEsc, true);

  backdrop.innerHTML = `
    <div class="qiqqa-modal-window" style="width:720px;">
      <div class="qiqqa-modal-titlebar">
        <span>${icon('report', 14)} Qiqqa Annotation Report Options (${docs.length} document${docs.length === 1 ? '' : 's'} in scope)</span>
        <button class="dtl-tab-close" id="ar-close">✕</button>
      </div>
      <div style="padding:12px;display:flex;flex-direction:column;gap:10px;background:var(--q-light);color:var(--q-text);overflow-y:auto;max-height:78vh;">
        <!-- Section 1: Tag Filters (Exhibit image016 #1) -->
        <div style="border:1px solid var(--q-veryverydark);background:var(--q-surface);padding:9px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <strong>1. Tag Filters (Select ALL or NO tags for complete report)</strong>
            <span>
              <button class="q-hyperlink" id="ar-sel-all">Select All</button>
              <button class="q-hyperlink" id="ar-sel-none">Select None</button>
            </span>
          </div>
          <div style="display:flex;gap:14px;flex-wrap:wrap;margin-bottom:6px;">
            <label><input type="checkbox" id="ar-hl" checked /> <strong>*Highlights*</strong> (12 Colours)</label>
            <label><input type="checkbox" id="ar-box" checked /> <strong>*Box Annotations*</strong></label>
            <label><input type="checkbox" id="ar-ink" checked /> <strong>*Inks*</strong></label>
            <label><input type="checkbox" id="ar-com" checked /> <strong>*Review Comments*</strong></label>
          </div>
          ${
            allTags.length > 0
              ? `<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px;max-height:105px;overflow-y:auto;border:1px solid var(--q-verydark);padding:5px;background:var(--q-verylight);">
                  ${allTags.map((t) => `<label style="font-size:max(11px, calc(11px * var(--q-fs, 1)));overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><input type="checkbox" data-ar-tag="${escapeHtml(t)}" /> ${escapeHtml(t)}</label>`).join('')}
                </div>`
              : ''
          }
        </div>

        <!-- Section 2: Other Filters & Document Details (Exhibit image016 #2 & #4) -->
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div style="border:1px solid var(--q-veryverydark);background:var(--q-surface);padding:9px;">
            <div style="font-weight:700;margin-bottom:6px;">2. Other Filters</div>
            <div class="bibtex-grid-row" style="grid-template-columns:105px 1fr;">
              <label>Reading Stage:</label>
              <select id="ar-stage">
                <option value="">(Any Stage)</option>
                ${QIQQA_READING_STAGES.filter(Boolean).map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('')}
              </select>
            </div>
            <div class="bibtex-grid-row" style="grid-template-columns:105px 1fr;margin-top:4px;">
              <label>Min Rating:</label>
              <select id="ar-rating">
                <option value="0">Any Rating</option>
                <option value="3">3+ Stars</option>
                <option value="4">4+ Stars</option>
                <option value="5">5 Stars Only</option>
              </select>
            </div>
            <div class="bibtex-grid-row" style="grid-template-columns:105px 1fr;margin-top:4px;">
              <label>Follow-up From:</label>
              <input type="date" id="ar-followup" />
            </div>
            <label style="display:block;margin-top:5px;"><input type="checkbox" id="ar-fav" /> Only Favourite (★) papers</label>
          </div>

          <div style="border:1px solid var(--q-veryverydark);background:var(--q-surface);padding:9px;">
            <div style="font-weight:700;margin-bottom:6px;">3. Document Details</div>
            <label style="display:block;margin-bottom:4px;"><input type="checkbox" id="ar-all-docs" checked /> Include papers without annotations</label>
            <label style="display:block;margin-bottom:4px;"><input type="checkbox" id="ar-abs" checked /> Include Document Abstract</label>
            <label style="display:block;"><input type="checkbox" id="ar-bib" /> Include Raw BibTeX Block</label>
          </div>
        </div>

        <!-- Section 4: Annotation Image / Text Overrides (Exhibit image016 #3) -->
        <div style="border:1px solid var(--q-veryverydark);background:var(--q-surface);padding:9px;">
          <div style="font-weight:700;margin-bottom:4px;">4. Annotation Image / Text Overrides</div>
          <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);margin-bottom:6px;">
            Each Box Annotation captures both (i) a cropped PNG image of the PDF region and (ii) the underlying text snippet:
          </div>
          <div style="display:grid;grid-template-columns:125px repeat(3,1fr);gap:6px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));align-items:center;">
            <strong>Annotation Image:</strong>
            <label><input type="radio" name="ar-img-ov" value="respect" checked /> Respect annotation</label>
            <label><input type="radio" name="ar-img-ov" value="show_all" /> Show all images</label>
            <label><input type="radio" name="ar-img-ov" value="hide_all" /> Hide all images</label>
            <strong>Annotation Text:</strong>
            <label><input type="radio" name="ar-txt-ov" value="respect" checked /> Respect annotation</label>
            <label><input type="radio" name="ar-txt-ov" value="show_all" /> Show all text</label>
            <label><input type="radio" name="ar-txt-ov" value="hide_all" /> Hide all text</label>
          </div>
        </div>
      </div>
      <div style="padding:8px 12px;border-top:1px solid var(--q-veryverydark);background:var(--q-base);display:flex;justify-content:flex-end;gap:8px;">
        <button class="aug-small-btn" id="ar-cancel">Cancel</button>
        <button class="aug-small-btn primary" id="ar-generate">Generate Annotation Report</button>
      </div>
    </div>
  `;

  backdrop.querySelector('#ar-sel-all')?.addEventListener('click', () => {
    backdrop.querySelectorAll<HTMLInputElement>('[data-ar-tag]').forEach((c) => (c.checked = true));
  });
  backdrop.querySelector('#ar-sel-none')?.addEventListener('click', () => {
    backdrop.querySelectorAll<HTMLInputElement>('[data-ar-tag]').forEach((c) => (c.checked = false));
  });
  backdrop.querySelector('#ar-close')?.addEventListener('click', closeModal);
  backdrop.querySelector('#ar-cancel')?.addEventListener('click', closeModal);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });

  backdrop.querySelector('#ar-generate')?.addEventListener('click', () => {
    cfg.includeHighlights = (backdrop.querySelector('#ar-hl') as HTMLInputElement).checked;
    cfg.includeBoxNotes = (backdrop.querySelector('#ar-box') as HTMLInputElement).checked;
    cfg.includeInks = (backdrop.querySelector('#ar-ink') as HTMLInputElement).checked;
    cfg.includeComments = (backdrop.querySelector('#ar-com') as HTMLInputElement).checked;
    cfg.includeAbstract = (backdrop.querySelector('#ar-abs') as HTMLInputElement).checked;
    cfg.includeBibtex = (backdrop.querySelector('#ar-bib') as HTMLInputElement).checked;
    cfg.includeAllDocs = (backdrop.querySelector('#ar-all-docs') as HTMLInputElement).checked;
    cfg.onlyFavourites = (backdrop.querySelector('#ar-fav') as HTMLInputElement).checked;
    cfg.minRating = Number((backdrop.querySelector('#ar-rating') as HTMLSelectElement).value) || 0;
    cfg.stageFilter = (backdrop.querySelector('#ar-stage') as HTMLSelectElement).value;
    cfg.followUpAfter = (backdrop.querySelector('#ar-followup') as HTMLInputElement).value;
    cfg.imageOverride =
      ((backdrop.querySelector('input[name="ar-img-ov"]:checked') as HTMLInputElement | null)
        ?.value as AnnotationReportConfig['imageOverride']) || 'respect';
    cfg.textOverride =
      ((backdrop.querySelector('input[name="ar-txt-ov"]:checked') as HTMLInputElement | null)
        ?.value as AnnotationReportConfig['textOverride']) || 'respect';
    backdrop.querySelectorAll<HTMLInputElement>('[data-ar-tag]:checked').forEach((c) => {
      cfg.selectedTags.add(c.dataset.arTag!);
    });

    const filtered = docs.filter((d) => {
      if (cfg.onlyFavourites && !d.is_favourite) return false;
      if ((d.rating ?? 0) < cfg.minRating) return false;
      if (cfg.stageFilter && d.reading_stage !== cfg.stageFilter) return false;
      if (getExtra && !cfg.includeAllDocs) {
        const ex = ensureDocExtraNormalized(getExtra(d));
        const hasAny =
          ex.boxAnnotations.length > 0 ||
          (ex.highlights?.length ?? 0) > 0 ||
          Object.values(ex.inkStrokes ?? {}).some((arr) => arr.length > 0) ||
          Boolean(ex.comments);
        if (!hasAny) return false;
      }
      if (cfg.selectedTags.size > 0) {
        const docTags = new Set(d.tags);
        if (getExtra) {
          const ex = ensureDocExtraNormalized(getExtra(d));
          for (const b of ex.boxAnnotations) for (const t of b.tags) docTags.add(t);
          for (const h of ex.highlights ?? []) for (const t of h.tags) docTags.add(t);
        }
        if (!Array.from(cfg.selectedTags).some((t) => docTags.has(t))) return false;
      }
      return true;
    });

    closeModal();
    onGenerateReportTab(filtered, cfg);
  });

  document.body.appendChild(backdrop);
}

export function renderAnnotationReportViewerTab(
  container: HTMLElement,
  reportDocs: DocRecord[],
  cfg: AnnotationReportConfig,
  marginNotes: Record<string, string[]>,
  getExtra: (d: DocRecord) => DocExtraUserMeta,
  onOpenDocAtPage: (docId: string, page: number) => void,
  onExportMarkdown: () => void,
  onSendToWord: (docs: DocRecord[]) => void
) {
  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left">
          ${renderToolbarButtonHtml({ id: 'rep-print', iconName: 'print', caption: 'Print /\nSave PDF', tooltip: 'Print or save Annotation Report as PDF.' })}
          ${renderToolbarButtonHtml({ id: 'rep-word', iconName: 'word', caption: 'Export to\nWord (.docx)', tooltip: 'Open & export this Annotation Report inside the built-in Word (.docx) editor!' })}
          ${renderToolbarButtonHtml({ id: 'rep-md', iconName: 'export', caption: 'Save\nMarkdown', tooltip: 'Export Markdown Annotation Report via Rust core.' })}
        </div>
      </div>

      <div class="qiqqa-selectable" style="flex:1;overflow-y:auto;padding:24px;background:var(--q-verylight);">
        <div style="max-width:880px;margin:0 auto;background:var(--q-surface);color:var(--q-text);border:1px solid var(--q-veryverydark);padding:26px 34px;box-shadow:0 3px 12px rgba(0,0,0,0.08);">
          <h1 style="margin:0 0 4px;font-size:21px;color:var(--q-link);">Qiqqa Annotation Report</h1>
          <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);border-bottom:2px solid var(--q-veryverydark);padding-bottom:10px;margin-bottom:20px;">
            Generated ${new Date().toLocaleString()} · ${reportDocs.length} document(s)
          </div>

          ${reportDocs
            .map((d) => {
              const ex = ensureDocExtraNormalized(getExtra(d));
              const notes = marginNotes[d.id] ?? [];
              const inkByPage = ex.inkStrokes ?? {};
              const inkPages = Object.keys(inkByPage)
                .map((k) => Number(k))
                .filter((pg) => (inkByPage[pg]?.length ?? 0) > 0)
                .sort((a, b) => a - b);
              const totalInkStrokes = inkPages.reduce(
                (acc, pg) => acc + (inkByPage[pg]?.length ?? 0),
                0
              );
              const visualHls = (ex.highlights ?? []).filter(
                (h) => cfg.selectedTags.size === 0 || h.tags.some((t) => cfg.selectedTags.has(t)) || d.tags.some((t) => cfg.selectedTags.has(t))
              );
              const boxes = ex.boxAnnotations.filter((b) => {
                if (cfg.followUpAfter && (!b.followUpDate || b.followUpDate < cfg.followUpAfter)) {
                  return false;
                }
                if (cfg.selectedTags.size > 0) {
                  return b.tags.some((t) => cfg.selectedTags.has(t)) || d.tags.some((t) => cfg.selectedTags.has(t));
                }
                return true;
              });

              return `
                <div style="margin-bottom:28px;padding-bottom:18px;border-bottom:1px solid var(--q-verydark);">
                  <!-- Qiqqa Exhibit image017 #1: Centered Silver Document Header Banner -->
                  <div style="padding:14px 18px;background:linear-gradient(180deg,var(--q-base),var(--q-verylight));border:1px solid var(--q-verydark);text-align:center;border-radius:4px;margin-bottom:12px;">
                    <h2 style="margin:0 0 4px;font-size:18px;font-weight:600;">${escapeHtml(d.title)}</h2>
                    <div style="font-size:12.5px;color:var(--q-muted);margin-bottom:8px;">
                      ${d.year ?? 'n.d.'} · ${escapeHtml(d.authors_display)} ${d.venue ? `· <em>${escapeHtml(d.venue)}</em>` : ''}
                    </div>
                    <div style="display:inline-flex;gap:6px;flex-wrap:wrap;justify-content:center;">
                      <button class="aug-small-btn primary" data-rep-open="${escapeHtml(d.id)}" data-rep-page="1">Open</button>
                      <button class="aug-small-btn" data-rep-copy-cite="(${escapeHtml(formatSingleAuthorShort(d.authors_display))}, ${d.year ?? 'n.d.'})">Cite (Author, Date)</button>
                      <button class="aug-small-btn" data-rep-copy-cite="${escapeHtml(formatSingleAuthorShort(d.authors_display))} (${d.year ?? 'n.d.'})">Cite Author (Date)</button>
                    </div>
                  </div>

                  ${
                    cfg.includeComments && ex.comments
                      ? `<div style="padding:7px 11px;background:var(--q-light);border-left:4px solid var(--q-link);margin-bottom:8px;"><strong>Document Review Comments:</strong> ${escapeHtml(ex.comments)}</div>`
                      : ''
                  }
                  ${
                    cfg.includeAbstract && d.abstract_text
                      ? `<div style="font-size:12px;line-height:1.55;margin-bottom:10px;color:var(--q-muted);"><strong>Abstract:</strong> ${escapeHtml(d.abstract_text)}</div>`
                      : ''
                  }

                  <!-- Qiqqa Exhibit image017 #2, #3, #4: Box Annotations with Cropped Image Snapshot + Extracted Text -->
                  ${
                    cfg.includeBoxNotes && boxes.length > 0
                      ? boxes
                          .map((b) => {
                            const showImg =
                              Boolean(b.imageDataUrl) &&
                              (cfg.imageOverride === 'show_all' ||
                                (cfg.imageOverride !== 'hide_all' && !b.suppressImage));
                            const showTxt =
                              Boolean(b.extractedText) &&
                              (cfg.textOverride === 'show_all' ||
                                (cfg.textOverride !== 'hide_all' && !b.suppressText));
                            return `
                            <div style="margin:12px 0;padding:12px 14px;border:1px solid var(--q-verydark);background:var(--q-verylight);border-radius:4px;">
                              <div style="text-align:center;padding-bottom:6px;margin-bottom:8px;border-bottom:1px solid var(--q-verydark);">
                                <span style="font-weight:700;font-size:13px;">
                                  <span style="color:${escapeHtml(b.color)};">■</span> Page ${b.page} <span style="color:${escapeHtml(b.color)};">■</span>
                                </span>
                                <div style="margin-top:4px;display:inline-flex;gap:5px;margin-left:10px;">
                                  <button class="aug-small-btn" data-rep-open="${escapeHtml(d.id)}" data-rep-page="${b.page}">Open Page ${b.page}</button>
                                </div>
                              </div>
                              ${b.text ? `<div style="font-size:12.5px;font-weight:600;margin-bottom:6px;">${escapeHtml(b.text)}</div>` : ''}
                              ${
                                b.tags.length > 0 || b.rating || b.followUpDate
                                  ? `<div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-link);margin-bottom:8px;">
                                      ${b.tags.length > 0 ? `Tags: #${b.tags.map(escapeHtml).join(' #')} ` : ''}
                                      ${b.rating ? `· Rating: ${'★'.repeat(b.rating)} ` : ''}
                                      ${b.followUpDate ? `· Follow-up: ${escapeHtml(b.followUpDate)}` : ''}
                                    </div>`
                                  : ''
                              }
                              ${
                                showImg
                                  ? `<div style="text-align:center;margin:8px 0;"><img src="${b.imageDataUrl}" alt="Page ${b.page} annotation snapshot" style="max-width:100%;max-height:280px;border:1px solid #94a3b8;background:#fff;box-shadow:0 1px 5px rgba(0,0,0,0.12);" /></div>`
                                  : ''
                              }
                              ${
                                showTxt
                                  ? `<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);padding:6px 10px;background:var(--q-surface);border-left:3px solid ${escapeHtml(b.color)};line-height:1.5;">${escapeHtml(b.extractedText!)}</div>`
                                  : ''
                              }
                            </div>`;
                          })
                          .join('')
                      : ''
                  }

                  <!-- Stylus / Freehand Ink Strokes Summary -->
                  ${
                    cfg.includeInks && totalInkStrokes > 0
                      ? `<div style="margin-top:10px;padding:8px 12px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;">
                          <div style="font-weight:700;font-size:12px;margin-bottom:4px;">Freehand Ink Annotations (${totalInkStrokes} stroke${totalInkStrokes === 1 ? '' : 's'} across ${inkPages.length} page${inkPages.length === 1 ? '' : 's'}):</div>
                          <div style="display:flex;gap:6px;flex-wrap:wrap;">
                            ${inkPages
                              .map((pg) => {
                                const cnt = inkByPage[pg]?.length ?? 0;
                                return `<button class="aug-small-btn" data-rep-open="${escapeHtml(d.id)}" data-rep-page="${pg}">Page ${pg} (${cnt} stroke${cnt === 1 ? '' : 's'})</button>`;
                              })
                              .join('')}
                          </div>
                        </div>`
                      : ''
                  }

                  <!-- 12-Colour Persistent Visual Highlights -->
                  ${
                    cfg.includeHighlights && (visualHls.length > 0 || notes.length > 0)
                      ? `<div style="margin-top:10px;">
                          <div style="font-weight:700;font-size:12px;margin-bottom:6px;">Highlights (${visualHls.length + notes.length}):</div>
                          ${visualHls
                            .map(
                              (hl) => `
                            <div style="padding:7px 11px;margin-bottom:6px;background:${hexToRgba(hl.color, 0.2)};border-left:5px solid ${escapeHtml(hl.color)};border-radius:3px;display:flex;justify-content:space-between;gap:10px;align-items:flex-start;">
                              <div>
                                <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;color:var(--q-muted);">${escapeHtml(hl.semanticLabel || 'Highlight')}${hl.tags.length > 0 ? ` · #${hl.tags.map(escapeHtml).join(' #')}` : ''}</div>
                                <div style="font-size:12.5px;">"${escapeHtml(hl.text)}"</div>
                                ${hl.comment ? `<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));font-style:italic;margin-top:3px;">Note: ${escapeHtml(hl.comment)}</div>` : ''}
                              </div>
                              <button class="q-hyperlink" data-rep-open="${escapeHtml(d.id)}" data-rep-page="${hl.page}" style="flex-shrink:0;">Page ${hl.page}</button>
                            </div>`
                            )
                            .join('')}
                          ${
                            visualHls.length === 0
                              ? notes
                                  .map(
                                    (n) =>
                                      `<div style="padding:5px 9px;margin-bottom:4px;background:color-mix(in srgb, #ffd700 18%, var(--q-surface));border-left:4px solid #eab308;color:var(--q-text);font-size:12px;">${escapeHtml(n)}</div>`
                                  )
                                  .join('')
                              : ''
                          }
                        </div>`
                      : ''
                  }

                  ${
                    cfg.includeBibtex
                      ? `<pre style="margin:8px 0 0;padding:8px;background:var(--q-bibtex-ok);border:1px solid var(--q-verydark);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));white-space:pre-wrap;">${escapeHtml(formatDocBibtex(d, ex))}</pre>`
                      : ''
                  }
                </div>`;
            })
            .join('')}
        </div>
      </div>
    </div>
  `;

  container.querySelector('#rep-print')?.addEventListener('click', () => window.print());
  container.querySelector('#rep-md')?.addEventListener('click', onExportMarkdown);
  container.querySelector('#rep-word')?.addEventListener('click', () => onSendToWord(reportDocs));
  container.querySelectorAll<HTMLButtonElement>('[data-rep-open]').forEach((btn) =>
    btn.addEventListener('click', () =>
      onOpenDocAtPage(btn.dataset.repOpen!, Number(btn.dataset.repPage) || 1)
    )
  );
  container.querySelectorAll<HTMLButtonElement>('[data-rep-copy-cite]').forEach((btn) =>
    btn.addEventListener('click', () => {
      navigator.clipboard?.writeText(btn.dataset.repCopyCite!).catch(() => {});
    })
  );
}

// ============================================================================
// 5. QIQQA SPEEDREAD MODAL (`SpeedReadControl.xaml` — #FFFFEE Cream RSVP)
// ============================================================================

export function openSpeedReadModal(rawText: string, docTitle: string) {
  document.getElementById('qiqqa-speedread-modal')?.remove();
  const words = rawText
    .replace(/<[^>]+>/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
  if (words.length === 0) return;

  let idx = 0;
  let playing = false;
  let mode: 'wpm' | 'cpm' = 'wpm';
  let wpm = 380;
  let cpm = 2100;
  let fontSizePt = 42;
  let showContext = true;
  let timer: number | null = null;

  const backdrop = document.createElement('div');
  backdrop.id = 'qiqqa-speedread-modal';
  backdrop.className = 'qiqqa-modal-backdrop';

  const clearTick = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };

  const scheduleNext = () => {
    clearTick();
    if (!playing) return;
    const curWord = words[idx] ?? '';
    let delayMs =
      mode === 'wpm'
        ? Math.max(45, Math.round(60000 / Math.max(60, wpm)))
        : Math.max(45, Math.round((Math.max(3, curWord.length) * 60000) / Math.max(300, cpm)));
    if (/[.!?;:]$/.test(curWord)) delayMs = Math.round(delayMs * 1.45);
    timer = window.setTimeout(() => {
      if (idx < words.length - 1) {
        idx += 1;
        updateStageOnly();
        scheduleNext();
      } else {
        playing = false;
        renderModal();
      }
    }, delayMs);
  };

  const updateStageOnly = () => {
    const preEl = backdrop.querySelector<HTMLElement>('#sr-pre');
    const curEl = backdrop.querySelector<HTMLElement>('#sr-cur');
    const postEl = backdrop.querySelector<HTMLElement>('#sr-post');
    const slider = backdrop.querySelector<HTMLInputElement>('#sr-slider');
    const prog = backdrop.querySelector<HTMLElement>('#sr-prog');
    if (preEl) preEl.textContent = showContext ? words.slice(Math.max(0, idx - 3), idx).join(' ') : '';
    if (curEl) {
      const w = words[idx] ?? '';
      const orp = Math.min(w.length - 1, Math.floor(w.length * 0.35));
      curEl.innerHTML =
        w.length > 1
          ? `${escapeHtml(w.slice(0, orp))}<span style="color:#dc2626;">${escapeHtml(w[orp])}</span>${escapeHtml(w.slice(orp + 1))}`
          : escapeHtml(w);
      curEl.style.fontSize = `${fontSizePt}px`;
    }
    if (postEl) postEl.textContent = showContext ? words.slice(idx + 1, idx + 4).join(' ') : '';
    if (slider) slider.value = String(idx);
    if (prog) prog.textContent = `Word ${idx + 1} of ${words.length}`;
  };

  const closeAll = () => {
    playing = false;
    clearTick();
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      closeAll();
    } else if (e.key === ' ') {
      e.preventDefault();
      playing = !playing;
      renderModal();
      if (playing) scheduleNext();
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      idx = Math.max(0, idx - 100);
      updateStageOnly();
    } else if (/^[1-9]$/.test(e.key)) {
      fontSizePt = 22 + (Number(e.key) - 1) * 9;
      updateStageOnly();
    }
  };
  window.addEventListener('keydown', onKey);

  const renderModal = () => {
    backdrop.innerHTML = `
      <div class="qiqqa-modal-window" style="width:720px;">
        <div class="qiqqa-modal-titlebar">
          <span>${icon('play', 13)} Qiqqa SpeedRead — ${escapeHtml(docTitle.slice(0, 62))}</span>
          <button class="dtl-tab-close" id="sr-close">✕</button>
        </div>

        <!-- Top Word Position Slider -->
        <div style="padding:6px 12px;display:flex;align-items:center;gap:10px;background:var(--q-light);">
          <input id="sr-slider" type="range" min="0" max="${words.length - 1}" value="${idx}" style="flex:1;" />
          <span id="sr-prog" style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));font-weight:700;min-width:125px;text-align:right;">Word ${idx + 1} of ${words.length}</span>
        </div>

        <!-- Classic Qiqqa #FFFFEE Cream 3-Column RSVP Stage -->
        <div class="speedread-cream-stage">
          <div id="sr-pre" style="text-align:right;color:#9ca3af;font-size:16px;overflow:hidden;white-space:nowrap;"></div>
          <div id="sr-cur" style="font-weight:700;text-align:center;padding:0 10px;white-space:nowrap;"></div>
          <div id="sr-post" style="text-align:left;color:#9ca3af;font-size:16px;overflow:hidden;white-space:nowrap;"></div>
        </div>

        <!-- SpeedRead Controls -->
        <div style="padding:10px 12px;background:var(--q-base);display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
          <div style="display:flex;gap:5px;align-items:center;">
            <button class="aug-small-btn primary" id="sr-play" style="min-width:95px;">${playing ? '⏸ Stop (Space)' : '▶ Play (Space)'}</button>
            <button class="aug-small-btn" id="sr-rew100" title="Backspace">⏮ -100</button>
            <button class="aug-small-btn" id="sr-slower">-20</button>
            <button class="aug-small-btn" id="sr-faster">+20</button>
          </div>

          <div style="display:flex;gap:10px;align-items:center;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
            <label><input type="radio" name="sr-mode" value="wpm" ${mode === 'wpm' ? 'checked' : ''} /> <strong>${wpm} WPM</strong></label>
            <label><input type="radio" name="sr-mode" value="cpm" ${mode === 'cpm' ? 'checked' : ''} /> <strong>${cpm} CPM</strong> (length-weighted)</label>
            <label><input type="checkbox" id="sr-ctx" ${showContext ? 'checked' : ''} /> Preamble/Postamble</label>
          </div>
        </div>
        <div style="padding:4px 12px;background:var(--q-light);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);border-top:1px solid var(--q-verydark);">
          Shortcuts: <strong>Space</strong> Play/Pause · <strong>Backspace</strong> Rewind 100 words · Keys <strong>1–9</strong> Font Size (22pt–94pt) · <strong>Esc</strong> Close
        </div>
      </div>
    `;

    updateStageOnly();

    backdrop.querySelector('#sr-close')?.addEventListener('click', closeAll);
    backdrop.querySelector('#sr-play')?.addEventListener('click', () => {
      playing = !playing;
      renderModal();
      if (playing) scheduleNext();
    });
    backdrop.querySelector('#sr-rew100')?.addEventListener('click', () => {
      idx = Math.max(0, idx - 100);
      updateStageOnly();
    });
    backdrop.querySelector('#sr-slower')?.addEventListener('click', () => {
      if (mode === 'wpm') wpm = Math.max(80, wpm - 20);
      else cpm = Math.max(400, cpm - 120);
      renderModal();
      if (playing) scheduleNext();
    });
    backdrop.querySelector('#sr-faster')?.addEventListener('click', () => {
      if (mode === 'wpm') wpm = Math.min(1000, wpm + 20);
      else cpm = Math.min(7000, cpm + 120);
      renderModal();
      if (playing) scheduleNext();
    });
    backdrop.querySelector<HTMLInputElement>('#sr-slider')?.addEventListener('input', (e) => {
      idx = Number((e.target as HTMLInputElement).value);
      updateStageOnly();
    });
    backdrop.querySelectorAll<HTMLInputElement>('input[name="sr-mode"]').forEach((r) =>
      r.addEventListener('change', () => {
        mode = r.value as 'wpm' | 'cpm';
        renderModal();
        if (playing) scheduleNext();
      })
    );
    backdrop.querySelector<HTMLInputElement>('#sr-ctx')?.addEventListener('change', (e) => {
      showContext = (e.target as HTMLInputElement).checked;
      updateStageOnly();
    });
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeAll();
  });
  document.body.appendChild(backdrop);
  renderModal();
}

// ============================================================================
// 6. QIQQA CONFIGURATION (`ConfigurationControl.xaml`, Shift+F1)
// ============================================================================

export interface QiqqaConfigurationState {
  isNovice: boolean;
  hideToolbarCaptions: boolean;
  qtheme: QiqqaThemeSwatch;
  darkMode: boolean;
  smartDarkInvert: boolean;
  autoParsePdfOnImport: boolean;
  autoRunAutoTags: boolean;
  ocrPaused: boolean;
  ezProxyPrefix: string;
  restoreTabsOnStartup: boolean;
  collapsedSections: Record<string, boolean>;
}

export function createDefaultQiqqaConfigState(): QiqqaConfigurationState {
  return {
    isNovice: false,
    hideToolbarCaptions: false,
    qtheme: 'blue',
    darkMode: false,
    smartDarkInvert: true,
    autoParsePdfOnImport: true,
    autoRunAutoTags: true,
    ocrPaused: false,
    ezProxyPrefix: '',
    restoreTabsOnStartup: true,
    collapsedSections: {},
  };
}

export interface QiqqaConfigurationCtx {
  cfg: QiqqaConfigurationState;
  touchMode: boolean;
  activeLibraryId: string;
  docsCount: number;
  modelPacks: ModelPackRow[];
  watchFolders: WatchFolderItem[];
  lastSyncInfo: string;
  daemonStatus: { browserCapture: string; lanListener: string };
  /** Connector token and options; null in the browser preview, where no connector runs. */
  connector: { token: string; allowZoteroConnector: boolean } | null;

  onRerender: () => void;
  onApplyAppearance: () => void;
  onToggleTouchMode: () => void;
  onResetDismissedBanners: () => void;

  // Troubleshooting & Daemons
  onImportQiqqa: () => void;
  onImportZotero: () => void;
  onMigrateQiqqaDocx: () => void;
  onRefreshExpedition: () => void;
  onAddWatchFolder: () => void;
  onScanWatchFolders: () => void;
  onRunCloudSync: () => void;
  onStartLanListener: () => void;
  onStopLanListener: () => void;
  onSyncLanPeer: (peerAddr: string, pairingCode: string) => void;
  onTestBrowserCapture: () => void;
  onCopyConnectorToken: () => void;
  onRegenerateConnectorToken: () => void;
  onSetAllowZoteroConnector: (allow: boolean) => void;
  onPingAnkiConnect: () => void;
  onRefreshModelPacks: () => void;
  onDownloadModelPack: (packId: string, url: string) => void;
  onUninstallModelPack: (packId: string) => void;
  onOpenAppearanceDrawer?: () => void;
  onToast: (msg: string) => void;
}

export function renderQiqqaConfigurationView(container: HTMLElement, ctx: QiqqaConfigurationCtx) {
  const c = ctx.cfg;
  const appSettings = loadAppearanceSettings();

  const section = (id: string, title: string, bodyHtml: string) => {
    const collapsed = Boolean(c.collapsedSections[id]);
    return `
      <div class="infobar-item" style="margin-bottom:8px;">
        <button class="infobar-header" data-cfg-sec="${id}">
          <span>${escapeHtml(title)}</span>
          <span>${collapsed ? '▸' : '▾'}</span>
        </button>
        ${collapsed ? '' : `<div class="infobar-body" style="padding:10px 12px;">${bodyHtml}</div>`}
      </div>`;
  };

  container.innerHTML = `
    <div style="flex:1;height:100%;overflow-y:auto;padding:16px;background:var(--q-base);">
      <div style="max-width:860px;margin:0 auto;background:var(--q-surface);border:1px solid var(--q-veryverydark);padding:16px 20px;box-shadow:0 2px 10px rgba(0,0,0,0.1);">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 16px;border-bottom:2px solid var(--q-veryverydark);padding-bottom:8px;margin-bottom:12px;">
          <div style="flex:1 1 320px;min-width:0;">
            <div style="font-size:18px;font-weight:700;color:var(--q-link);">Qiqqa Configuration (Shift+F1)</div>
            <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">Preferences for toolbars, themes, sync, importers and optional on-device model packs</div>
          </div>
          <span class="qiqqa-logo-sub" style="white-space:nowrap;">v1.1.0 · no cloud services</span>
        </div>

        ${section(
          'novice',
          '1. Novice or expert mode, and touchscreen mode',
          `
          <div style="display:flex;flex-direction:column;gap:6px;">
            <label><input type="checkbox" id="cfg-novice" ${c.isNovice ? 'checked' : ''} /> <strong>Use Novice Mode</strong> (hide advanced expert buttons on Library &amp; Reader toolbars)</label>
            <label><input type="checkbox" id="cfg-hide-cap" ${c.hideToolbarCaptions ? 'checked' : ''} /> <strong>Hide toolbar button captions</strong> (icon-only toolbars leave more room for documents)</label>
            <label><input type="checkbox" id="cfg-touch" ${ctx.touchMode ? 'checked' : ''} /> <strong>Touchscreen &amp; Stylus Tablet Mode</strong> (wider splitters, larger buttons, ignores palm touches while inking)</label>
          </div>`
        )}

        ${section(
          'appearance',
          '2. Appearance and themes',
          `
          <div style="display:flex;flex-direction:column;gap:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
              <div style="font-weight:600;">Themes (24 Looseleaf + 16 Classic: parchment, botanical, low-light &amp; high-contrast):</div>
              <div style="display:flex;gap:6px;">
                <button class="aug-small-btn primary" id="cfg-open-theme-drawer">${icon('palette', 13)} Theme &amp; Sidebar Studio</button>
                <button class="aug-small-btn" id="cfg-reset-sidebars" title="Reset every sidebar to its default size and position">↺ Reset sidebars</button>
              </div>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,250px),1fr));gap:6px;">
              ${CURATED_THEMES.map(
                (t) => `
                <button class="aug-small-btn ${appSettings.themeId === t.id ? 'primary' : ''}" data-cfg-theme-id="${t.id}" aria-pressed="${appSettings.themeId === t.id}" title="${escapeHtml(t.name.replace(/^\d+\.\s*/, ''))}" style="padding:5px 8px;justify-content:flex-start;text-align:left;height:auto;min-height:28px;min-width:0;">
                  <span style="display:inline-block;width:13px;height:13px;background:${t.base};border:1.5px solid ${t.link};border-radius:2px;flex-shrink:0;"></span>
                  <span class="q-theme-card-lbl" style="min-width:0;">${escapeHtml(t.name.replace(/^\d+\.\s*/, ''))}</span>
                </button>`
              ).join('')}
            </div>
            <div style="display:flex;gap:16px;margin-top:2px;flex-wrap:wrap;">
              <label><input type="checkbox" id="cfg-dark" ${appSettings.themeId.includes('dark') || appSettings.themeId === 'oled-midnight' || appSettings.themeId === 'nord-polar' ? 'checked' : ''} /> <strong>Dark Slate Mode</strong></label>
              <label><input type="checkbox" id="cfg-invert" ${c.smartDarkInvert ? 'checked' : ''} /> Smart dark-mode ink &amp; paper inversion</label>
            </div>
          </div>`
        )}

        ${section(
          'premium',
          '3. Former Qiqqa Premium features (included)',
          `
          <div style="font-size:12px;color:var(--q-muted);line-height:1.5;">
            Features that needed Qiqqa Premium in the original app (<strong>LAN sync</strong>, <strong>shared-folder sync</strong>, <strong>Expedition theme swatches</strong>, <strong>InCite for Word and Typst</strong>, and <strong>any number of local libraries</strong>) are included here. Folio Studio is licensed <code>MIT OR Apache-2.0</code> and needs no account; it sends no telemetry.
          </div>`
        )}

        ${section(
          'metadata',
          '4. Metadata lookup, AutoTags and OCR',
          `
          <div style="display:flex;flex-direction:column;gap:6px;">
            <label><input type="checkbox" id="cfg-autoparse" ${c.autoParsePdfOnImport ? 'checked' : ''} /> Automatically extract PDF title, authors &amp; DOI on ingestion</label>
            <label><input type="checkbox" id="cfg-autotags" ${c.autoRunAutoTags ? 'checked' : ''} /> Automatically refresh RAKE/TF-IDF AutoTags when new papers arrive</label>
            <label><input type="checkbox" id="cfg-ocrpause" ${c.ocrPaused ? 'checked' : ''} /> Pause background OCR &amp; text extraction queue</label>
            ${renderDeepOcrConfigHtml()}
          </div>`
        )}

        ${section(
          'network',
          '5. Network, university proxy and browser capture',
          `
          <div style="display:flex;flex-direction:column;gap:6px;">
            <div class="bibtex-grid-row" style="grid-template-columns:180px 1fr;">
              <label>University EZProxy Prefix:</label>
              <input id="cfg-ezproxy" aria-label="University proxy prefix" type="text" value="${escapeHtml(c.ezProxyPrefix)}" placeholder="https://ezproxy.university.edu/login?url=" />
            </div>
            <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">
              Browser capture connector: <strong>${escapeHtml(ctx.daemonStatus.browserCapture)}</strong>
              ${ctx.connector ? '<button class="aug-small-btn" id="cfg-test-cap" style="margin-left:8px;">Check connector</button>' : ''}
            </div>
            ${
              ctx.connector
                ? `<div style="display:flex;flex-direction:column;gap:6px;padding:8px 10px;border:1px solid color-mix(in srgb,var(--q-veryverydark) 30%,transparent);border-radius:4px;">
              <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
                The Folio browser extension saves a page only when it sends this token. Paste it once into the extension (click its icon, then <em>Connector token</em>). Websites and other programs without the token cannot add items.
              </div>
              <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                <label for="cfg-conn-token" style="font-weight:600;">Connector token</label>
                <input id="cfg-conn-token" type="text" readonly value="${escapeHtml(ctx.connector.token)}" style="font-family:var(--font-mono, monospace);width:26ch;max-width:100%;padding:3px 6px;border:1px solid var(--q-veryverydark);background:var(--q-surface);color:var(--q-text);" />
                <button class="aug-small-btn" id="cfg-conn-copy">Copy</button>
                <button class="aug-small-btn" id="cfg-conn-new" title="Replace the token. Extensions that hold the old token stop saving until you paste the new one.">New token</button>
              </div>
              <label style="display:flex;gap:6px;align-items:center;">
                <input type="checkbox" id="cfg-conn-zotero" ${ctx.connector.allowZoteroConnector ? 'checked' : ''} />
                Also accept the Zotero Connector (it cannot send a token, so any local program that claims to be it can save)
              </label>
            </div>`
                : ''
            }
          </div>`
        )}

        ${section(
          'startup',
          '6. Startup, shutdown and notices',
          `
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <label><input type="checkbox" id="cfg-restore" ${c.restoreTabsOnStartup ? 'checked' : ''} /> Restore open DualTabbedLayout panes on startup</label>
            <button class="aug-small-btn" id="cfg-reset-banners">Reset Dismissed Catalog &amp; Tutorial Banners</button>
          </div>`
        )}

        ${section(
          'system',
          '7. Storage, vault and watch folders',
          `
          <div style="display:flex;flex-direction:column;gap:8px;">
            <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">Active Library ID: <code>${escapeHtml(ctx.activeLibraryId)}</code> · Indexed Documents: <strong>${ctx.docsCount}</strong> · Storage: Portable SQLite WAL + BLAKE3 CAS + Tantivy BM25F</div>
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong>Local Watch Folders (${ctx.watchFolders.length}):</strong>
              <span style="display:inline-flex;gap:6px;">
                <button class="aug-small-btn primary" id="cfg-add-watch">+ Add Watch Folder</button>
                <button class="aug-small-btn" id="cfg-scan-watch">Scan Watch Folders Now</button>
              </span>
            </div>
            ${
              ctx.watchFolders.length === 0
                ? `<div style="color:var(--q-muted);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">No Watch Folders configured yet. Drop PDFs/EPUBs into a watched folder for automatic ingestion.</div>`
                : ctx.watchFolders
                    .map(
                      (wf) =>
                        `<div style="padding:4px 8px;background:var(--q-light);border:1px solid var(--q-verydark);font-family:Consolas,monospace;font-size:max(11px, calc(11px * var(--q-fs, 1)));">${escapeHtml(wf.path)} (tags: ${escapeHtml(wf.auto_tags.join(', '))})</div>`
                    )
                    .join('')
            }
          </div>`
        )}

        ${section(
          'sync',
          '8. Shared-folder sync and LAN sync',
          `
          <div style="display:flex;flex-direction:column;gap:8px;">
            <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">Last Sync Status: <strong>${escapeHtml(ctx.lastSyncInfo)}</strong> · LAN Listener: <code>${escapeHtml(ctx.daemonStatus.lanListener)}</code></div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
              <button class="aug-small-btn primary" id="cfg-cloud-sync">Sync from shared folder</button>
              <button class="aug-small-btn" id="cfg-lan-start">Start LAN listener (:24242)</button>
              <button class="aug-small-btn" id="cfg-lan-stop">Stop LAN listener</button>
              <input id="cfg-lan-peer" aria-label="LAN peer address" type="text" placeholder="192.168.1.42:24242" style="padding:3px 6px;border:1px solid var(--q-veryverydark);width:155px;" />
              <input id="cfg-lan-code" aria-label="Pairing code shown on the other device" type="text" placeholder="Pairing code" autocomplete="off" style="padding:3px 6px;border:1px solid var(--q-veryverydark);width:110px;" />
              <button class="aug-small-btn" id="cfg-lan-pull">Pull from LAN peer</button>
            </div>
            <p style="margin:0;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">Starting the listener shows a one-time pairing code. A peer must enter it to receive anything, and only for this library. Traffic is encrypted with a key that only the two paired devices hold.</p>
          </div>`
        )}

        ${section(
          'troubleshooting',
          '9. Troubleshooting and importers',
          `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <button class="aug-small-btn" id="cfg-imp-qiqqa">${icon('import', 13)} Import Classic Qiqqa Library</button>
            <button class="aug-small-btn" id="cfg-imp-zotero">${icon('import', 13)} Import Zotero Data Directory</button>
            <button class="aug-small-btn" id="cfg-mig-docx">${icon('word', 13)} Migrate Qiqqa InCite .docx</button>
            <button class="aug-small-btn" id="cfg-rebuild-exp">${icon('expedition', 13)} Rebuild Expedition &amp; AutoTags</button>
            <button class="aug-small-btn" id="cfg-ping-anki">${icon('cards', 13)} Ping AnkiConnect (127.0.0.1:8765)</button>
            <button class="aug-small-btn" id="cfg-refresh-packs">${icon('sparkles', 13)} Verify Local CPU Model Packs</button>
          </div>`
        )}

        ${section(
          'models',
          '10. Optional on-device model packs (MIT / Apache-2.0 licensed)',
          `
          <div style="display:flex;flex-direction:column;gap:6px;">
            <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">Each pack is downloaded only when you click it, checked with a BLAKE3 hash, and then runs offline on your CPU. Its licence is shown beside it:</div>
            ${ctx.modelPacks
              .map((p) => {
                const url = p.default_url ?? DEFAULT_MODEL_PACK_URLS[p.pack_id] ?? '';
                return `
              <div style="padding:6px 8px;border:1px solid var(--q-verydark);background:var(--q-verylight);display:flex;flex-direction:column;gap:4px;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span><strong>${escapeHtml(p.display_name)}</strong> <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-link);">[${escapeHtml(p.spdx_license)}]</span> — ${p.estimated_ram_mb} MB RAM</span>
                  <span style="font-weight:700;font-size:max(11px, calc(11px * var(--q-fs, 1)));">${escapeHtml(p.state)}</span>
                </div>
                <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">${escapeHtml(p.detail)}</div>
                <div style="display:flex;gap:4px;">
                  <input data-cfg-pack-url="${escapeHtml(p.pack_id)}" aria-label="Download address for ${escapeHtml(p.display_name)}" type="text" value="${escapeHtml(url)}" style="flex:1;padding:2px 5px;border:1px solid var(--q-verydark);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));" />
                  <button class="aug-small-btn primary" data-cfg-dl-pack="${escapeHtml(p.pack_id)}">Download &amp; Verify</button>
                  ${p.state === 'Ready' ? `<button class="aug-small-btn" data-cfg-rm-pack="${escapeHtml(p.pack_id)}">Uninstall</button>` : ''}
                </div>
              </div>`;
              })
              .join('')}
          </div>`
        )}
      </div>
    </div>
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-cfg-sec]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = btn.dataset.cfgSec!;
      c.collapsedSections[id] = !c.collapsedSections[id];
      ctx.onRerender();
    })
  );

  container.querySelector<HTMLInputElement>('#cfg-novice')?.addEventListener('change', (e) => {
    c.isNovice = (e.target as HTMLInputElement).checked;
    ctx.onApplyAppearance();
  });
  container.querySelector<HTMLInputElement>('#cfg-hide-cap')?.addEventListener('change', (e) => {
    c.hideToolbarCaptions = (e.target as HTMLInputElement).checked;
    ctx.onApplyAppearance();
  });
  container.querySelector<HTMLInputElement>('#cfg-touch')?.addEventListener('change', () => {
    ctx.onToggleTouchMode();
  });

  container.querySelector('#cfg-open-theme-drawer')?.addEventListener('click', () => {
    ctx.onOpenAppearanceDrawer?.();
  });
  container.querySelector('#cfg-reset-sidebars')?.addEventListener('click', () => {
    resetAllSidebarLayouts();
    ctx.onToast('Reset all Home, Library & Reader sidebars to default widths and dock positions');
    ctx.onApplyAppearance();
  });
  container.querySelectorAll<HTMLButtonElement>('[data-cfg-theme-id]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const nextId = btn.dataset.cfgThemeId as ThemeId;
      const cur = loadAppearanceSettings();
      cur.themeId = nextId;
      saveAppearanceSettings(cur);
      c.darkMode =
        nextId.includes('dark') || nextId === 'oled-midnight' || nextId === 'nord-polar';
      ctx.onApplyAppearance();
    })
  );
  container.querySelector<HTMLInputElement>('#cfg-dark')?.addEventListener('change', (e) => {
    const checked = (e.target as HTMLInputElement).checked;
    c.darkMode = checked;
    const cur = loadAppearanceSettings();
    cur.themeId = checked ? 'dark-slate' : 'looseleaf';
    saveAppearanceSettings(cur);
    ctx.onApplyAppearance();
  });
  container.querySelector<HTMLInputElement>('#cfg-invert')?.addEventListener('change', (e) => {
    c.smartDarkInvert = (e.target as HTMLInputElement).checked;
    ctx.onApplyAppearance();
  });

  container.querySelector<HTMLInputElement>('#cfg-autoparse')?.addEventListener('change', (e) => {
    c.autoParsePdfOnImport = (e.target as HTMLInputElement).checked;
  });
  container.querySelector<HTMLInputElement>('#cfg-autotags')?.addEventListener('change', (e) => {
    c.autoRunAutoTags = (e.target as HTMLInputElement).checked;
  });
  container.querySelector<HTMLInputElement>('#cfg-ocrpause')?.addEventListener('change', (e) => {
    c.ocrPaused = (e.target as HTMLInputElement).checked;
    ctx.onApplyAppearance();
  });
  wireDeepOcrConfig(container, ctx.onRerender);
  container.querySelector<HTMLInputElement>('#cfg-ezproxy')?.addEventListener('change', (e) => {
    c.ezProxyPrefix = (e.target as HTMLInputElement).value.trim();
  });
  container.querySelector<HTMLInputElement>('#cfg-restore')?.addEventListener('change', (e) => {
    c.restoreTabsOnStartup = (e.target as HTMLInputElement).checked;
  });
  container.querySelector('#cfg-reset-banners')?.addEventListener('click', ctx.onResetDismissedBanners);

  container.querySelector('#cfg-test-cap')?.addEventListener('click', ctx.onTestBrowserCapture);
  container.querySelector('#cfg-conn-copy')?.addEventListener('click', ctx.onCopyConnectorToken);
  container.querySelector('#cfg-conn-new')?.addEventListener('click', ctx.onRegenerateConnectorToken);
  container.querySelector<HTMLInputElement>('#cfg-conn-zotero')?.addEventListener('change', (e) =>
    ctx.onSetAllowZoteroConnector((e.target as HTMLInputElement).checked)
  );
  container.querySelector('#cfg-add-watch')?.addEventListener('click', ctx.onAddWatchFolder);
  container.querySelector('#cfg-scan-watch')?.addEventListener('click', ctx.onScanWatchFolders);
  container.querySelector('#cfg-cloud-sync')?.addEventListener('click', ctx.onRunCloudSync);
  container.querySelector('#cfg-lan-start')?.addEventListener('click', ctx.onStartLanListener);
  container.querySelector('#cfg-lan-stop')?.addEventListener('click', ctx.onStopLanListener);
  container.querySelector('#cfg-lan-pull')?.addEventListener('click', () => {
    const addr = (container.querySelector('#cfg-lan-peer') as HTMLInputElement | null)?.value.trim() ?? '';
    const code = (container.querySelector('#cfg-lan-code') as HTMLInputElement | null)?.value.trim() ?? '';
    ctx.onSyncLanPeer(addr, code);
  });

  container.querySelector('#cfg-imp-qiqqa')?.addEventListener('click', ctx.onImportQiqqa);
  container.querySelector('#cfg-imp-zotero')?.addEventListener('click', ctx.onImportZotero);
  container.querySelector('#cfg-mig-docx')?.addEventListener('click', ctx.onMigrateQiqqaDocx);
  container.querySelector('#cfg-rebuild-exp')?.addEventListener('click', ctx.onRefreshExpedition);
  container.querySelector('#cfg-ping-anki')?.addEventListener('click', ctx.onPingAnkiConnect);
  container.querySelector('#cfg-refresh-packs')?.addEventListener('click', ctx.onRefreshModelPacks);

  container.querySelectorAll<HTMLButtonElement>('[data-cfg-dl-pack]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = btn.dataset.cfgDlPack!;
      const url =
        container.querySelector<HTMLInputElement>(`input[data-cfg-pack-url="${id}"]`)?.value.trim() ?? '';
      ctx.onDownloadModelPack(id, url);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-cfg-rm-pack]').forEach((btn) =>
    btn.addEventListener('click', () => ctx.onUninstallModelPack(btn.dataset.cfgRmPack!))
  );
}
