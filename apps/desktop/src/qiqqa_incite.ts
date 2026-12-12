// Clean-sheet port of Classic Qiqqa InCite (`InCiteControl.xaml` + `PopupInCiteControl.xaml` + `ClusterEditorControl.xaml` + `CSLEditorControl.xaml`).
import { type DocRecord, type LibraryRecord } from './bridge';
import {
  escapeHtml,
  openPopupBelowButton,
  renderDocumentMetadataControlsPanel,
  renderToolbarButtonHtml,
  type DocExtraUserMeta,
} from './qiqqa_widgets';
import { copyTextReporting } from './copy_text';
import {
  bindClusterEditorEvents,
  bindCslEditorEvents,
  renderClusterEditorHtml,
  renderCslEditorHtml,
} from './qiqqa_incite_editors';
import {
  abbreviateVenue,
  type CitationClusterItem,
  formatClusterPreview, keepClusterLabel,
  formatSingleAuthorShort,
  type QiqqaInCiteState,
} from './qiqqa_incite_state';

export interface QiqqaInCiteCtx {
  iState: QiqqaInCiteState;
  activeLibrary: LibraryRecord | undefined;
  libraries: LibraryRecord[];
  docs: DocRecord[];
  cslStyle: 'apa' | 'ieee' | 'chicago' | 'nature';
  manuscriptContextText: string;
  preceding?: string[];
  rustBibLines: string[];
  marginNotes: Record<string, string[]>;
  getExtra: (d: DocRecord) => DocExtraUserMeta;

  onRerender: () => void;
  onChangeCslStyle: (style: 'apa' | 'ieee' | 'chicago' | 'nature') => void;
  onSwitchLibrary: (libraryId: string) => void;
  onInsertCitationIntoWord: (formattedCitation: string, citekeys: string[], options?: ReturnType<typeof keepClusterLabel>) => void;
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
            tooltip: 'Refresh InCite references and format {CiteKey} placeholders in Quick Word. Quotations and data are preserved.',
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
            ${st.searchQuery ? `<button aria-label="Clear" class="aug-small-btn" id="inc-search-clear" title="Clear">✕</button>` : ''}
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
    const formatted = formatClusterPreview(items, ctx.docs, ctx.cslStyle, narrative, ctx.preceding);
    const keys = items.map((i) => i.citekey);
    if (copyOnly) {
      void copyTextReporting(formatted, `Copied citation snippet "${formatted}" to clipboard`, ctx.onToast);
    } else {
      // Inserting also copies, and says whether the clipboard accepted it.
      ctx.onInsertCitationIntoWord(formatted, keys, keepClusterLabel(items, narrative));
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
        false, ctx.preceding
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
        false, ctx.preceding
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

export * from './qiqqa_incite_state';
export * from './qiqqa_incite_editors';
export * from './qiqqa_incite_popup';
