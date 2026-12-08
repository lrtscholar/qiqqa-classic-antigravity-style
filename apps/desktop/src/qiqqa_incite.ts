// Clean-sheet port of Classic Qiqqa InCite (`InCiteControl.xaml` + `PopupInCiteControl.xaml` + `ClusterEditorControl.xaml` + `CSLEditorControl.xaml`).

import { type DocRecord, type LibraryRecord } from './bridge';
import { icon } from './icons';
import {
  escapeHtml,
  openPopupBelowButton,
  renderDocumentMetadataControlsPanel,
  renderToolbarButtonHtml,
  type DocExtraUserMeta,
  type DocumentMetadataPanelState,
} from './qiqqa_widgets';
import { copyTextReporting } from './copy_text';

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
                        <label class="inc-chk-hit" title="Include in citation cluster">
                          <input type="checkbox" data-inc-chk="${escapeHtml(d.id)}" ${isChk ? 'checked' : ''} aria-label="Include ${escapeHtml(d.title)} in citation cluster" />
                        </label>
                        <div class="q-cat-center">
                          <div class="q-cat-line1">
                            <span class="q-cat-title" title="${escapeHtml(d.title)}">${escapeHtml(d.title)}</span>
                            <span class="q-cat-year">${d.year ?? 'n.d.'}</span>
                          </div>
                          <div class="q-cat-line2">
                            <span class="q-cat-authors" title="${escapeHtml(d.authors_display)}">${escapeHtml(d.authors_display)}</span>
                            <span class="q-cat-pub" title="${escapeHtml(d.venue)}">${escapeHtml(st.useAbbreviations ? abbreviateVenue(d.venue) : d.venue)}</span>
                          </div>
                          <div class="q-cat-line3 inc-line3">
                            <span class="q-cat-tags" title="@${escapeHtml(d.citekey)}${d.tags.length ? ` · ${escapeHtml(d.tags.join('; '))}` : ''}">@${escapeHtml(d.citekey)}${d.tags.length ? ` · ${escapeHtml(d.tags.join('; '))}` : ''}</span>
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
    if (copyOnly) {
      void copyTextReporting(formatted, `Copied citation snippet "${formatted}" to clipboard`, ctx.onToast);
    } else {
      // Inserting also copies, and says whether the clipboard accepted it.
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
  container.querySelectorAll<HTMLElement>('.inc-chk-hit').forEach((l) => l.addEventListener('click', (e) => e.stopPropagation()));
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
      // onCite inserts and copies the citation, and reports whether the copy worked.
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
