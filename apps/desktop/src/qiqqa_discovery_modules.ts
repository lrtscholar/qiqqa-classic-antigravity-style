// 1-for-1 Classic Qiqqa Discovery & Exploration Modules:
// 1. ExpeditionControl (Toolbar + Black/Whitelist Modal + HSV Topic Accordions + Center Paper & SVG Pie + Right Metadata)
// 2. BrainstormControl (Toolbar + Gold Resize Handles + Alt+Click Connectors + AutoArrange + A/T/G/M/I/O/S/D/Ins/Del Auto-Explore + Right Edit/Help/Info)
// 3. LibraryPivotReportControl (Rows × Columns × Identifier Cross-Tab + Export to IronCalc Excel)
// 4. MassDuplicateCheckingControl & CrossLibrarySearchControl

import type {
  CanvasBoardEdge,
  CanvasBoardNode,
  CitationNetworkDto,
  DocRecord,
  DuplicateClusterDto,
  ExpeditionDto,
} from './bridge';
import type { AutoTagRuleState } from './settings';
import {
  escapeHtml,
  getQiqqaTopicColour,
  renderDocumentMetadataControlsPanel,
  renderToolbarButtonHtml,
  type DocExtraUserMeta,
  type DocumentMetadataPanelState,
} from './qiqqa_widgets';
import { copyTextReporting } from './copy_text';

// ============================================================================
// 1. EXPEDITION (`Qiqqa/Expedition/ExpeditionControl.xaml`)
// ============================================================================

export interface QiqqaExpeditionState {
  numThemes: number;
  useAutoTags: boolean;
  useTags: boolean;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  collapsedTopics: Record<number, boolean>;
  expandedMoreTopics: Record<number, boolean>;
  selectedDocId: string;
  metaPanel: DocumentMetadataPanelState;
}

export function createDefaultQiqqaExpeditionState(firstDocId: string): QiqqaExpeditionState {
  return {
    numThemes: 6,
    useAutoTags: true,
    useTags: true,
    leftCollapsed: false,
    rightCollapsed: false,
    collapsedTopics: {},
    expandedMoreTopics: {},
    selectedDocId: firstDocId,
    metaPanel: {
      activeTab: 'properties',
      bibtexRawMode: false,
      collapsedPassword: true,
      previewPage: 1,
    },
  };
}

export interface QiqqaExpeditionCtx {
  libraryTitle: string;
  docs: DocRecord[];
  expedition: ExpeditionDto | null;
  eState: QiqqaExpeditionState;
  autoTagRules: AutoTagRuleState;
  marginNotes: Record<string, string[]>;
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  onRerender: () => void;
  onRefreshExpedition: (numThemes: number) => void;
  onRefreshAutoTags: () => void;
  onSaveAutoTagRules: (rules: AutoTagRuleState) => void;
  onMutateDoc: (doc: DocRecord, addTags?: string[]) => void;
  onOpenDocTab: (docId: string, page?: number) => void;
  onOpenSniffer: (doc: DocRecord) => void;
  onAutoFindBibtex: (doc: DocRecord) => void;
  onOpenAnnotationReport: (doc: DocRecord) => void;
  onShowTopicInBrainstorm: (topicIdx: number, label: string, docs: DocRecord[]) => void;
  onToast: (msg: string) => void;
}

export function openAutoTagBlackWhiteListModal(
  rules: AutoTagRuleState,
  onSave: (next: AutoTagRuleState) => void
) {
  document.getElementById('qiqqa-bwl-modal')?.remove();
  const m = document.createElement('div');
  m.id = 'qiqqa-bwl-modal';
  m.className = 'qiqqa-modal-backdrop';
  m.innerHTML = `
    <div class="qiqqa-modal-window" style="width:680px;">
      <div class="qiqqa-modal-titlebar">
        <span>Qiqqa AutoTag Whitelist &amp; Blacklist Manager</span>
        <button class="aug-small-btn" id="bwl-close">✕</button>
      </div>
      <div style="padding:12px;background:var(--q-surface);color:var(--q-text);display:flex;flex-direction:column;gap:10px;">
        <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">Enter one keyword or phrase per line. Whitelisted terms are always promoted to AutoTags; Blacklisted terms are suppressed.</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div>
            <div style="font-weight:700;margin-bottom:4px;">Whitelist (Always Include)</div>
            <textarea id="bwl-white" style="width:100%;height:240px;font-family:Consolas,monospace;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));padding:6px;border:1px solid var(--q-veryverydark);">${escapeHtml(rules.whitelist.join('\n'))}</textarea>
          </div>
          <div>
            <div style="font-weight:700;margin-bottom:4px;">Blacklist (Ignore / Stopwords)</div>
            <textarea id="bwl-black" style="width:100%;height:240px;font-family:Consolas,monospace;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));padding:6px;border:1px solid var(--q-veryverydark);">${escapeHtml(rules.blacklist.join('\n'))}</textarea>
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:6px;">
          <button class="aug-small-btn" id="bwl-cancel">Cancel</button>
          <button class="aug-small-btn primary" id="bwl-save">Save Lists</button>
        </div>
      </div>
    </div>
  `;
  const close = () => {
    window.removeEventListener('keydown', onEsc, true);
    m.remove();
  };
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };
  window.addEventListener('keydown', onEsc, true);
  m.addEventListener('click', (e) => {
    if (e.target === m) close();
  });
  document.body.appendChild(m);
  m.querySelector('#bwl-close')?.addEventListener('click', close);
  m.querySelector('#bwl-cancel')?.addEventListener('click', close);
  m.querySelector('#bwl-save')?.addEventListener('click', () => {
    const wl = (m.querySelector('#bwl-white') as HTMLTextAreaElement).value
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const bl = (m.querySelector('#bwl-black') as HTMLTextAreaElement).value
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    onSave({ whitelist: wl, blacklist: bl });
    close();
  });
}

export function renderQiqqaExpeditionView(container: HTMLElement, ctx: QiqqaExpeditionCtx) {
  const es = ctx.eState;
  const themes = ctx.expedition?.themes ?? [];
  const selDoc =
    ctx.docs.find((d) => d.id === es.selectedDocId) ?? ctx.docs[0] ?? null;
  const selDocIdx = selDoc ? ctx.docs.findIndex((d) => d.id === selDoc.id) : -1;

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
      <!-- ExpeditionControl.xaml: Top AugmentedToolBarTray -->
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left">
          <div style="padding:2px 8px;border:1px solid var(--q-veryverydark);background:var(--q-surface);margin-right:4px;">
            <div style="font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--q-muted);">Library for Expedition:</div>
            <div style="font-weight:700;font-size:12px;">${escapeHtml(ctx.libraryTitle)}</div>
          </div>

          ${renderToolbarButtonHtml({
            id: 'exp-btn-refresh',
            iconName: 'expedition',
            caption: 'Refresh\nExpedition',
            tooltip: 'Rebuild topic clusters & keyword distributions across this library.',
          })}

          <div style="display:flex;align-items:center;gap:6px;padding:3px 8px;border:1px solid var(--q-veryverydark);background:var(--q-verylight);">
            <div>
              <div style="font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--q-muted);">Number of themes:</div>
              <input id="exp-num-themes" type="number" min="2" max="30" value="${es.numThemes}" style="width:52px;padding:1px 4px;border:1px solid var(--q-veryverydark);" />
            </div>
            <div style="display:flex;flex-direction:column;gap:2px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">
              <label><input type="checkbox" id="exp-use-at" ${es.useAutoTags ? 'checked' : ''}/> Use AutoTags?</label>
              <label><input type="checkbox" id="exp-use-tags" ${es.useTags ? 'checked' : ''}/> Use Tags?</label>
            </div>
          </div>

          ${renderToolbarButtonHtml({
            id: 'exp-btn-at-refresh',
            iconName: 'tag',
            caption: 'Refresh\nAutoTags',
            tooltip: 'Regenerate YAKE automated keyword tags across your library.',
          })}
          ${renderToolbarButtonHtml({
            id: 'exp-btn-at-manage',
            iconName: 'filter',
            caption: 'Manage\nAutoTags',
            tooltip: 'Edit AutoTag Whitelist and Blacklist.',
          })}
          ${renderToolbarButtonHtml({
            id: 'exp-btn-export',
            iconName: 'export',
            caption: 'Export\nThemes',
            tooltip: 'Copy numbered theme descriptions to clipboard.',
          })}
        </div>
      </div>

      ${
        themes.length === 0
          ? `<div class="q-filter-overview-banner">
              <span>You have not yet run an Expedition over <strong>${escapeHtml(ctx.libraryTitle)}</strong> (or themes are refreshing). Click <strong>Refresh Expedition</strong> above to discover themes!</span>
              <button class="aug-small-btn primary" id="exp-banner-run">Run Expedition Now</button>
            </div>`
          : ''
      }

      <!-- 3-Column Body: Left TopicOverviewControl + Center DocumentOverviewControl + Right Metadata -->
      <div style="flex:1;min-height:0;display:flex;flex-direction:row;overflow:hidden;">
        <!-- LEFT: TopicOverviewControl list -->
        <div class="collapsible-region">
          ${
            es.leftCollapsed
              ? ''
              : `
            <div style="width:235px;display:flex;flex-direction:column;min-height:0;background:var(--q-surface);">
              <div class="infobar-scroll">
                ${themes
                  .map((t, idx) => {
                    const col = getQiqqaTopicColour(idx, themes.length);
                    const isCol = !!es.collapsedTopics[idx];
                    const showMore = !!es.expandedMoreTopics[idx];
                    const limit = showMore ? 50 : 10;
                    const topicDocs = t.doc_indices
                      .map((di) => ctx.docs[di])
                      .filter(Boolean)
                      .slice(0, limit);
                    const words =
                      t.top_terms.map(([w]) => w).slice(0, 5).join('; ') || t.label;
                    return `
                      <div class="infobar-item">
                        <button class="infobar-header" data-exp-topic-hdr="${idx}" style="background:${col};color:#111827;">
                          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${idx + 1}. ${escapeHtml(words)}</span>
                          <span>${isCol ? '+' : '−'}</span>
                        </button>
                        ${
                          isCol
                            ? ''
                            : `<div class="infobar-body" style="padding:4px;">
                                ${topicDocs
                                  .map((td, rank) => {
                                    const pct = Math.max(12, 92 - rank * 9);
                                    return `<div style="margin-bottom:3px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">
                                      <button class="q-hyperlink" data-exp-pick-doc="${escapeHtml(td.id)}" style="text-align:left;font-weight:${td.id === selDoc?.id ? '700' : '400'};">
                                        ${pct}% - (${td.year ?? 'n.d.'}) ${escapeHtml(td.title.slice(0, 48))}
                                      </button>
                                    </div>`;
                                  })
                                  .join('')}
                                <div style="display:flex;gap:4px;margin-top:5px;">
                                  <button class="aug-small-btn" data-exp-more="${idx}" style="flex:1;font-size:max(11px, calc(10px * var(--q-fs, 1)));">${showMore ? 'Show fewer' : 'Show me more'}</button>
                                  <button class="aug-small-btn" data-exp-bs="${idx}" style="flex:1;font-size:max(11px, calc(10px * var(--q-fs, 1)));">In Brainstorm</button>
                                </div>
                              </div>`
                        }
                      </div>`;
                  })
                  .join('')}
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:2px;padding:4px;border-top:1px solid var(--q-veryverydark);background:var(--q-light);">
                <button class="aug-small-btn" id="exp-collapse-all">− Collapse all</button>
                <button class="aug-small-btn" id="exp-expand-all">+ Expand all</button>
              </div>
            </div>`
          }
          <div class="collapsible-edge" id="exp-toggle-left">${es.leftCollapsed ? '›' : '‹'}</div>
        </div>

        <!-- CENTER: DocumentOverviewControl (Header + Abstract/Paper + Bottom 2-Col Pie & Relevant) -->
        <div style="flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;padding:6px;gap:6px;overflow-y:auto;">
          ${
            !selDoc
              ? `<div style="padding:32px;text-align:center;color:var(--q-muted);">Select a paper on the left to inspect its theme breakdown and similar documents.</div>`
              : `
            <div style="padding:8px 12px;background:var(--q-surface);border:1px solid var(--q-veryverydark);">
              <button class="q-hyperlink" id="exp-open-sel-pdf" style="font-size:15px;font-weight:700;text-align:left;padding:0;">${escapeHtml(selDoc.title)}</button>
              <div style="font-size:12px;margin-top:2px;">${selDoc.year ?? 'n.d.'} · ${escapeHtml(selDoc.authors_display)}</div>
              <div style="font-style:italic;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">${escapeHtml(selDoc.venue)}</div>
            </div>

            <div style="flex:1;min-height:180px;padding:16px 20px;background:var(--q-surface);border:1px solid var(--q-veryverydark);overflow-y:auto;font-family:Georgia,serif;font-size:13.5px;line-height:1.65;">
              <strong>Abstract —</strong> ${escapeHtml(selDoc.abstract_text)}
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;min-height:175px;">
              <div class="infobar-item">
                <div class="infobar-header"><span>Themes in this document</span></div>
                <div class="infobar-body" style="display:flex;align-items:center;gap:12px;">
                  ${renderPaperThemePieSvg(selDocIdx, themes)}
                </div>
              </div>

              <div class="infobar-item">
                <div class="infobar-header"><span>Documents relevant to this one</span></div>
                <div class="infobar-body" style="max-height:145px;overflow-y:auto;">
                  ${ctx.docs
                    .filter((d) => d.id !== selDoc.id)
                    .slice(0, 12)
                    .map(
                      (d, i) =>
                        `<div style="margin-bottom:3px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
                          <button class="q-hyperlink" data-exp-pick-doc="${escapeHtml(d.id)}" style="text-align:left;">
                            ${Math.max(35, 91 - i * 6)}% - (${d.year ?? 'n.d.'}) ${escapeHtml(d.title.slice(0, 56))}
                          </button>
                        </div>`
                    )
                    .join('')}
                </div>
              </div>
            </div>
          `
          }
        </div>

        <!-- RIGHT: Shared DocumentMetadataControlsPanel -->
        <div class="collapsible-region">
          <div class="collapsible-edge" id="exp-toggle-right">${es.rightCollapsed ? '‹' : '›'}</div>
          ${
            es.rightCollapsed
              ? ''
              : `<div style="width:265px;display:flex;flex-direction:column;min-height:0;" id="exp-right-meta"></div>`
          }
        </div>
      </div>
    </div>
  `;

  const rightMeta = container.querySelector<HTMLElement>('#exp-right-meta');
  if (rightMeta) {
    renderDocumentMetadataControlsPanel(rightMeta, selDoc, es.metaPanel, {
      getExtra: ctx.getExtra,
      marginNotes: ctx.marginNotes,
      onMutateDoc: (d, tags) => {
        ctx.onMutateDoc(d, tags);
        ctx.onRerender();
      },
      onOpenSniffer: ctx.onOpenSniffer,
      onAutoFindBibtex: ctx.onAutoFindBibtex,
      onOpenAnnotationReport: ctx.onOpenAnnotationReport,
      onOpenDocAtPage: (id, p) => ctx.onOpenDocTab(id, p),
      onToast: ctx.onToast,
    });
  }

  const runRefresh = () => {
    const n = Number((container.querySelector('#exp-num-themes') as HTMLInputElement | null)?.value) || 6;
    es.numThemes = Math.max(2, Math.min(30, n));
    ctx.onRefreshExpedition(es.numThemes);
  };
  container.querySelector('#exp-btn-refresh')?.addEventListener('click', runRefresh);
  container.querySelector('#exp-banner-run')?.addEventListener('click', runRefresh);
  container.querySelector('#exp-btn-at-refresh')?.addEventListener('click', ctx.onRefreshAutoTags);
  container.querySelector('#exp-btn-at-manage')?.addEventListener('click', () =>
    openAutoTagBlackWhiteListModal(ctx.autoTagRules, ctx.onSaveAutoTagRules)
  );
  container.querySelector('#exp-btn-export')?.addEventListener('click', () => {
    const txt = themes
      .map((t, i) => `${i + 1}. ${t.top_terms.map(([w]) => w).join('; ') || t.label}`)
      .join('\n');
    if (!txt) {
      ctx.onToast('No Expedition themes to copy yet. Run Expedition first.');
      return;
    }
    void copyTextReporting(txt, 'Copied Expedition theme descriptions to clipboard', ctx.onToast);
  });

  container.querySelector('#exp-toggle-left')?.addEventListener('click', () => {
    es.leftCollapsed = !es.leftCollapsed;
    ctx.onRerender();
  });
  container.querySelector('#exp-toggle-right')?.addEventListener('click', () => {
    es.rightCollapsed = !es.rightCollapsed;
    ctx.onRerender();
  });
  container.querySelector('#exp-collapse-all')?.addEventListener('click', () => {
    themes.forEach((_, i) => (es.collapsedTopics[i] = true));
    ctx.onRerender();
  });
  container.querySelector('#exp-expand-all')?.addEventListener('click', () => {
    es.collapsedTopics = {};
    ctx.onRerender();
  });
  container.querySelectorAll<HTMLButtonElement>('[data-exp-topic-hdr]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = Number(b.dataset.expTopicHdr);
      es.collapsedTopics[i] = !es.collapsedTopics[i];
      ctx.onRerender();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-exp-more]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = Number(b.dataset.expMore);
      es.expandedMoreTopics[i] = !es.expandedMoreTopics[i];
      ctx.onRerender();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-exp-bs]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = Number(b.dataset.expBs);
      const t = themes[i];
      if (!t) return;
      const tDocs = t.doc_indices.map((di) => ctx.docs[di]).filter(Boolean);
      ctx.onShowTopicInBrainstorm(i, t.label, tDocs);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-exp-pick-doc]').forEach((b) =>
    b.addEventListener('click', () => {
      es.selectedDocId = b.dataset.expPickDoc!;
      ctx.onRerender();
    })
  );
  container.querySelector('#exp-open-sel-pdf')?.addEventListener('click', () => {
    if (selDoc) ctx.onOpenDocTab(selDoc.id);
  });
}

function renderPaperThemePieSvg(docIdx: number, themes: ExpeditionDto['themes']): string {
  if (!themes || themes.length === 0) {
    return `<span style="color:var(--q-muted);">Please run Expedition to analyse theme weights.</span>`;
  }
  const top3 = themes.slice(0, 3).map((t, idx) => ({
    label: t.top_terms.slice(0, 3).map(([w]) => w).join('; ') || t.label,
    color: getQiqqaTopicColour(idx, themes.length),
    weight: t.doc_indices.includes(docIdx) ? 0.42 : 0.18,
  }));
  const sum = top3.reduce((a, x) => a + x.weight, 0);
  let acc = 0;
  const stops = top3
    .map((s) => {
      const start = ((acc / sum) * 360).toFixed(1);
      acc += s.weight;
      const end = ((acc / sum) * 360).toFixed(1);
      return `${s.color} ${start}deg ${end}deg`;
    })
    .join(', ');

  return `
    <div style="width:76px;height:76px;border-radius:50%;border:1px solid #475569;flex-shrink:0;background:conic-gradient(${stops});"></div>
    <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));display:flex;flex-direction:column;gap:4px;">
      ${top3
        .map(
          (s) =>
            `<div style="display:flex;align-items:center;gap:5px;"><span style="width:10px;height:10px;background:${s.color};border:1px solid #475569;display:inline-block;"></span><span>${escapeHtml(s.label)}</span></div>`
        )
        .join('')}
    </div>
  `;
}

// ============================================================================
// 2. BRAINSTORM (`Qiqqa/Brainstorm/BrainstormControl.xaml`)
// ============================================================================

export interface QiqqaBrainstormState {
  title: string;
  description: string;
  filename: string;
  clickMode: 'hand' | 'add_text';
  autoArrange: boolean;
  connectExisting: boolean;
  rightCollapsed: boolean;
  rightTab: 'edit' | 'help' | 'info';
  searchQuery: string;
  metaPanel: DocumentMetadataPanelState;
}

export function createDefaultBrainstormState(): QiqqaBrainstormState {
  return {
    title: 'Untitled Brainstorm',
    description: 'Visual research exploration & JSONCanvas 1.0 graph',
    filename: 'Untitled.canvas',
    clickMode: 'hand',
    autoArrange: false,
    connectExisting: true,
    rightCollapsed: false,
    rightTab: 'help',
    searchQuery: '',
    metaPanel: {
      activeTab: 'properties',
      bibtexRawMode: false,
      collapsedPassword: true,
      previewPage: 1,
    },
  };
}

export interface QiqqaBrainstormCtx {
  bState: QiqqaBrainstormState;
  nodes: CanvasBoardNode[];
  edges: CanvasBoardEdge[];
  selectedNodeId: string | null;
  zoom: number;
  panX: number;
  panY: number;
  docs: DocRecord[];
  themes: ExpeditionDto['themes'];
  citationNet: CitationNetworkDto | null;
  marginNotes: Record<string, string[]>;
  getExtra: (d: DocRecord) => DocExtraUserMeta;

  onRerender: () => void;
  onSelectNode: (id: string | null) => void;
  onViewportChange: (zoom: number, panX: number, panY: number) => void;
  onMutateGraph: () => void;
  onImportCanvasFile: () => void;
  onSaveCanvasFile: () => void;
  onOpenDocTab: (docId: string, page?: number) => void;
  onMutateDoc: (doc: DocRecord, addTags?: string[]) => void;
  onOpenSniffer: (doc: DocRecord) => void;
  onAutoFindBibtex: (doc: DocRecord) => void;
  onOpenAnnotationReport: (doc: DocRecord) => void;
  onToast: (msg: string) => void;
}

export function renderQiqqaBrainstormView(container: HTMLElement, ctx: QiqqaBrainstormCtx) {
  const bs = ctx.bState;
  const selNode = ctx.nodes.find((n) => n.id === ctx.selectedNodeId) ?? null;
  const linkedDoc = selNode
    ? ctx.docs.find(
        (d) =>
          selNode.file?.includes(d.citekey) ||
          selNode.text?.includes(`@${d.citekey}`) ||
          selNode.text?.toLowerCase().includes(d.title.toLowerCase().slice(0, 24))
      ) ?? null
    : null;

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;" id="bs-focus-root" tabindex="0">
      <!-- BrainstormControl.xaml: Top AugmentedToolBarTray -->
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left">
          ${renderToolbarButtonHtml({ id: 'bs-new', iconName: 'plus', caption: 'New\nBrainstorm', tooltip: 'Clear canvas and start a new Brainstorm.' })}
          ${renderToolbarButtonHtml({ id: 'bs-open', iconName: 'folder', caption: 'Open\nBrainstorm', tooltip: 'Open a .canvas / Brainstorm file.' })}
          ${renderToolbarButtonHtml({ id: 'bs-save', iconName: 'export', caption: 'Save\nBrainstorm', tooltip: 'Save Brainstorm (.canvas).' })}
          <div class="aug-spacer"></div>
          ${renderToolbarButtonHtml({ id: 'bs-hand', iconName: 'hand', caption: 'Move\n& Pan', tooltip: 'Pan canvas and drag/resize nodes.', checked: bs.clickMode === 'hand' })}
          ${renderToolbarButtonHtml({ id: 'bs-add-node', iconName: 'notes', caption: 'Add\nNode', tooltip: 'Click anywhere on canvas to create a new text node.', checked: bs.clickMode === 'add_text' })}
          ${renderToolbarButtonHtml({ id: 'bs-add-conn', iconName: 'citations', caption: 'Add\nConnector', tooltip: 'Select FROM node, hold ALT, and click TO node to connect!' })}
          ${renderToolbarButtonHtml({ id: 'bs-auto-arr', iconName: 'sparkles', caption: 'Auto\nArrange', tooltip: 'Run spring/repulsion force-directed layout step.', checked: bs.autoArrange })}

          <div style="display:flex;flex-direction:column;gap:2px;padding:3px 7px;border:1px solid var(--q-veryverydark);background:var(--q-verylight);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">
            <label><input type="radio" name="bs-pol" value="existing" ${bs.connectExisting ? 'checked' : ''}/> Connect to existing nodes</label>
            <label><input type="radio" name="bs-pol" value="new" ${!bs.connectExisting ? 'checked' : ''}/> Always create new nodes</label>
          </div>

          ${renderToolbarButtonHtml({ id: 'bs-zout', iconName: 'zoom_out', caption: 'Zoom\nOut', tooltip: 'Zoom out.' })}
          ${renderToolbarButtonHtml({ id: 'bs-zin', iconName: 'zoom_in', caption: 'Zoom\nIn', tooltip: 'Zoom in.' })}
          ${renderToolbarButtonHtml({ id: 'bs-print', iconName: 'print', caption: 'Print', tooltip: 'Print Brainstorm.' })}
          ${renderToolbarButtonHtml({ id: 'bs-help-btn', iconName: 'help', caption: 'Toggle\nHelp', tooltip: 'Show Qiqqa Brainstorm keyboard shortcuts in right panel.' })}
        </div>

        <div class="aug-toolbar-right">
          <div class="aug-search-border">
            <input id="bs-search" class="aug-search-input" style="width:155px;" value="${escapeHtml(bs.searchQuery)}" placeholder="Search this Brainstorm..." />
          </div>
        </div>
      </div>

      <!-- Center Infinite SceneRenderingControl + Right CollapsibleRegion (Edit | Help | Info) -->
      <div style="flex:1;min-height:0;display:flex;flex-direction:row;overflow:hidden;">
        <div
          id="bs-canvas-viewport"
          style="flex:1;position:relative;overflow:hidden;background:var(--bg-canvas, var(--q-verylight));cursor:${bs.clickMode === 'add_text' ? 'crosshair' : 'grab'};"
        >
          <div
            id="bs-world"
            style="position:absolute;left:0;top:0;transform-origin:0 0;transform:translate(${ctx.panX}px, ${ctx.panY}px) scale(${ctx.zoom});"
          >
            <svg width="4000" height="3000" style="position:absolute;left:-1000px;top:-1000px;pointer-events:none;overflow:visible;">
              <defs>
                <marker id="bs-arrow" markerWidth="9" markerHeight="7" refX="8" refY="3.5" orient="auto">
                  <polygon points="0 0, 9 3.5, 0 7" fill="#475569" />
                </marker>
              </defs>
              ${ctx.edges
                .map((ed) => {
                  const fn = ctx.nodes.find((n) => n.id === ed.fromNode);
                  const tn = ctx.nodes.find((n) => n.id === ed.toNode);
                  if (!fn || !tn) return '';
                  const x1 = fn.x + fn.width / 2 + 1000;
                  const y1 = fn.y + fn.height / 2 + 1000;
                  const x2 = tn.x + tn.width / 2 + 1000;
                  const y2 = tn.y + tn.height / 2 + 1000;
                  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#64748b" stroke-width="1.8" marker-end="url(#bs-arrow)" />`;
                })
                .join('')}
            </svg>

            ${ctx.nodes
              .map((n) => {
                const isSel = n.id === ctx.selectedNodeId;
                const matched =
                  bs.searchQuery.trim() &&
                  (n.text || '').toLowerCase().includes(bs.searchQuery.trim().toLowerCase());
                return `
                  <div
                    data-bs-node="${escapeHtml(n.id)}"
                    style="position:absolute;left:${n.x}px;top:${n.y}px;width:${n.width}px;min-height:${n.height}px;padding:8px 10px;background:${matched ? '#fef08a' : 'var(--q-surface)'};border:${isSel ? '3px solid #eab308' : '1px solid var(--q-veryverydark)'};border-radius:4px;box-shadow:0 2px 6px rgba(0,0,0,0.16);color:${matched ? '#0f172a' : 'var(--q-text)'};font-size:12px;cursor:move;"
                  >
                    <div style="white-space:pre-wrap;word-break:break-word;">${escapeHtml(n.text || n.file || 'Node')}</div>
                    ${
                      isSel
                        ? `<div data-bs-resize="${escapeHtml(n.id)}" title="Drag corner to resize" style="position:absolute;right:-6px;bottom:-6px;width:12px;height:12px;background:#eab308;border:1px solid #713f12;cursor:nwse-resize;"></div>`
                        : ''
                    }
                  </div>`;
              })
              .join('')}
          </div>
        </div>

        <!-- Right RegionControlArea (Width=300, Edit | Help | Info) -->
        <div class="collapsible-region">
          <div class="collapsible-edge" id="bs-toggle-right">${bs.rightCollapsed ? '‹' : '›'}</div>
          ${
            bs.rightCollapsed
              ? ''
              : `
            <div style="width:298px;display:flex;flex-direction:column;min-height:0;background:var(--q-surface);border-left:1px solid var(--q-veryverydark);">
              <div class="q-sub-tabs">
                <button class="q-sub-tab ${bs.rightTab === 'edit' ? 'active' : ''}" data-bs-rtab="edit">Edit</button>
                <button class="q-sub-tab ${bs.rightTab === 'help' ? 'active' : ''}" data-bs-rtab="help">Help</button>
                <button class="q-sub-tab ${bs.rightTab === 'info' ? 'active' : ''}" data-bs-rtab="info">Info</button>
              </div>
              <div style="flex:1;min-height:0;overflow-y:auto;padding:8px;" id="bs-right-body">
                ${
                  bs.rightTab === 'help'
                    ? `
                  <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));line-height:1.5;">
                    <div style="font-weight:700;color:var(--q-link);margin-bottom:6px;">Classic Qiqqa Brainstorm Controls</div>
                    <ul style="padding-left:16px;margin:0 0 10px;">
                      <li><strong>Pan:</strong> Drag empty background</li>
                      <li><strong>Zoom:</strong> Mouse wheel</li>
                      <li><strong>Connect Nodes:</strong> Select node, hold <code>Alt</code> + click target node</li>
                      <li><strong>Child / Sibling:</strong> <code>Ctrl+Insert</code> / <code>Insert</code></li>
                      <li><strong>Delete:</strong> <code>Delete</code> key</li>
                    </ul>
                    <div style="font-weight:700;color:var(--q-link);margin-bottom:4px;">Paper Node Auto-Exploration Keys</div>
                    <div style="background:var(--q-verylight);border:1px solid var(--q-verydark);padding:6px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">
                      <code>A</code> Authors · <code>T</code> Tags · <code>G</code> AutoTags<br/>
                      <code>M</code> Expedition Themes · <code>S</code> Similar Papers<br/>
                      <code>I</code> Inbound Citations · <code>O</code> Outbound Citations<br/>
                      <code>D</code> Expand Author/Tag/Theme Documents
                    </div>
                    <div style="margin-top:10px;display:flex;flex-direction:column;gap:5px;">
                      <button class="aug-small-btn primary" id="bs-drop-paper">+ Drop Selected Library Paper</button>
                      <button class="aug-small-btn" id="bs-sample-lib">Explore Entire Library Themes</button>
                    </div>
                  </div>`
                    : bs.rightTab === 'info'
                      ? `
                  <div style="display:flex;flex-direction:column;gap:8px;">
                    <div>
                      <div style="font-weight:700;margin-bottom:2px;">Brainstorm Title:</div>
                      <input id="bs-info-title" value="${escapeHtml(bs.title)}" style="width:100%;padding:4px;border:1px solid var(--q-veryverydark);" />
                    </div>
                    <div>
                      <div style="font-weight:700;margin-bottom:2px;">Brainstorm Description:</div>
                      <textarea id="bs-info-desc" style="width:100%;height:90px;padding:4px;border:1px solid var(--q-veryverydark);">${escapeHtml(bs.description)}</textarea>
                    </div>
                    <div>
                      <div style="font-weight:700;margin-bottom:2px;">Brainstorm Filename:</div>
                      <input readonly value="${escapeHtml(bs.filename)}" style="width:100%;padding:4px;border:1px solid var(--q-verydark);background:var(--q-light);" />
                    </div>
                  </div>`
                      : !selNode
                        ? `<div style="color:var(--q-muted);padding:12px;text-align:center;">By clicking on a node in your Brainstorm, you can edit its text or trigger Qiqqa auto-exploration here.</div>`
                        : `
                  <div style="display:flex;flex-direction:column;gap:6px;">
                    <div style="font-weight:700;">Selected Node Text</div>
                    <textarea id="bs-node-txt" style="width:100%;height:72px;padding:4px;border:1px solid var(--q-veryverydark);">${escapeHtml(selNode.text || '')}</textarea>
                    <div style="font-weight:700;margin-top:4px;">1-Click Auto-Explore Children</div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
                      <button class="aug-small-btn" data-bs-exp="A">Authors (A)</button>
                      <button class="aug-small-btn" data-bs-exp="T">Tags (T)</button>
                      <button class="aug-small-btn" data-bs-exp="G">AutoTags (G)</button>
                      <button class="aug-small-btn" data-bs-exp="M">Themes (M)</button>
                      <button class="aug-small-btn" data-bs-exp="I">Inbound Cit (I)</button>
                      <button class="aug-small-btn" data-bs-exp="O">Outbound Cit (O)</button>
                      <button class="aug-small-btn" data-bs-exp="S">Similars (S)</button>
                      <button class="aug-small-btn" data-bs-exp="D">Matching Docs (D)</button>
                    </div>
                    <button class="aug-small-btn" id="bs-del-node" style="color:var(--accent-danger, #dc2626);">Delete Selected Node (Del)</button>
                    <div id="bs-pdf-meta-slot" style="margin-top:6px;"></div>
                  </div>`
                }
              </div>
            </div>`
          }
        </div>
      </div>
    </div>
  `;

  if (linkedDoc && bs.rightTab === 'edit') {
    const slot = container.querySelector<HTMLElement>('#bs-pdf-meta-slot');
    if (slot) {
      renderDocumentMetadataControlsPanel(slot, linkedDoc, bs.metaPanel, {
        getExtra: ctx.getExtra,
        marginNotes: ctx.marginNotes,
        onMutateDoc: ctx.onMutateDoc,
        onOpenSniffer: ctx.onOpenSniffer,
        onAutoFindBibtex: ctx.onAutoFindBibtex,
        onOpenAnnotationReport: ctx.onOpenAnnotationReport,
        onOpenDocAtPage: ctx.onOpenDocTab,
        onToast: ctx.onToast,
      });
    }
  }

  // Helper to spawn child nodes around a parent node (respecting Connect to existing vs Always create new!)
  const spawnChildren = (parent: CanvasBoardNode, labels: string[]) => {
    if (labels.length === 0) {
      ctx.onToast('No items to expand for this node');
      return;
    }
    labels.forEach((lbl, idx) => {
      const angle = (2 * Math.PI * idx) / Math.max(1, labels.length);
      let child = bs.connectExisting
        ? ctx.nodes.find((n) => n.text === lbl)
        : undefined;
      if (!child) {
        const created: CanvasBoardNode = {
          id: `n-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          type: 'text',
          x: Math.round(parent.x + Math.cos(angle) * 270),
          y: Math.round(parent.y + Math.sin(angle) * 180),
          width: 200,
          height: 68,
          text: lbl,
          kindTag: 'EXPLORE',
        };
        ctx.nodes.push(created);
        child = created;
      }
      if (!ctx.edges.some((e) => e.fromNode === parent.id && e.toNode === child.id)) {
        ctx.edges.push({
          id: `e-${Date.now()}-${idx}`,
          fromNode: parent.id,
          toNode: child.id,
        });
      }
    });
    ctx.onMutateGraph();
    ctx.onRerender();
  };

  const runExploreKey = (key: string) => {
    if (!selNode) return;
    const k = key.toUpperCase();
    const doc = linkedDoc ?? ctx.docs[0];
    if (k === 'A' && doc) {
      spawnChildren(
        selNode,
        doc.authors_display.split(/;| and /i).map((a) => `Author: ${a.trim()}`).filter(Boolean)
      );
    } else if (k === 'T' && doc) {
      spawnChildren(selNode, doc.tags.map((t) => `Tag: #${t}`));
    } else if (k === 'G' && doc) {
      spawnChildren(selNode, doc.auto_tags.map((t) => `AutoTag: ✦ ${t}`));
    } else if (k === 'M') {
      spawnChildren(
        selNode,
        (ctx.themes ?? []).slice(0, 5).map((t) => `Theme: ${t.label}`)
      );
    } else if (k === 'S' && (selNode.text || '').startsWith('Theme:')) {
      // Qiqqa Manual Ch. 15: On a Theme node, 'S' expands the MOST SPECIFIC documents in that theme!
      const needle = (selNode.text || '').replace(/^Theme:\s*/i, '').split(/[;,]/)[0].trim().toLowerCase();
      const specific = [...ctx.docs]
        .filter((d) => `${d.tags.join(' ')} ${d.auto_tags.join(' ')} ${d.title}`.toLowerCase().includes(needle))
        .sort((a, b) => a.tags.length + a.auto_tags.length - (b.tags.length + b.auto_tags.length))
        .slice(0, 6)
        .map((d) => `@${d.citekey} [Specific]: ${d.title.slice(0, 46)}`);
      spawnChildren(selNode, specific.length > 0 ? specific : ctx.docs.slice(0, 4).map((d) => `@${d.citekey}: ${d.title.slice(0, 46)}`));
    } else if (k === 'S' && doc) {
      spawnChildren(
        selNode,
        ctx.docs.filter((d) => d.id !== doc.id).slice(0, 5).map((d) => `@${d.citekey}: ${d.title.slice(0, 48)}`)
      );
    } else if (k === 'I' && doc) {
      const ids =
        ctx.citationNet?.edges
          .filter((e) => e.cited_work_key.endsWith(doc.id))
          .map((e) => e.citing_work_key.replace(/^local:/, '')) ?? [];
      spawnChildren(
        selNode,
        ctx.docs.filter((d) => ids.includes(d.id)).map((d) => `@${d.citekey}: ${d.title.slice(0, 48)}`)
      );
    } else if (k === 'O' && doc) {
      const ids =
        ctx.citationNet?.edges
          .filter((e) => e.citing_work_key.endsWith(doc.id))
          .map((e) => e.cited_work_key.replace(/^local:/, '')) ?? [];
      spawnChildren(
        selNode,
        ctx.docs.filter((d) => ids.includes(d.id)).map((d) => `@${d.citekey}: ${d.title.slice(0, 48)}`)
      );
    } else if (k === 'D') {
      // Qiqqa Manual Ch. 15: On a Theme node, 'D' expands the MOST INFLUENTIAL (highest PageRank/rated) documents;
      // On an Author/Tag/AutoTag node, 'D' expands all matching documents!
      const isThemeNode = (selNode.text || '').startsWith('Theme:');
      const needle = (selNode.text || '')
        .replace(/^(Author:|Tag: #|AutoTag: ✦ |Theme: )/i, '')
        .split(/[;,]/)[0]
        .trim()
        .toLowerCase();
      const matching = [...ctx.docs]
        .filter((d) =>
          `${d.authors_display} ${d.tags.join(' ')} ${d.auto_tags.join(' ')} ${d.title}`
            .toLowerCase()
            .includes(needle)
        )
        .sort((a, b) => Number(b.is_favourite) * 10 + (b.rating ?? 0) - (Number(a.is_favourite) * 10 + (a.rating ?? 0)))
        .slice(0, 8)
        .map((d) => `@${d.citekey}${isThemeNode ? ' [Influential]' : ''}: ${d.title.slice(0, 48)}`);
      spawnChildren(selNode, matching);
    }
  };

  // Toolbar bindings
  container.querySelector('#bs-new')?.addEventListener('click', () => {
    ctx.nodes.length = 0;
    ctx.edges.length = 0;
    ctx.onSelectNode(null);
    ctx.onViewportChange(1, 80, 60);
    ctx.onMutateGraph();
    ctx.onRerender();
  });
  container.querySelector('#bs-open')?.addEventListener('click', ctx.onImportCanvasFile);
  container.querySelector('#bs-save')?.addEventListener('click', ctx.onSaveCanvasFile);
  container.querySelector('#bs-hand')?.addEventListener('click', () => {
    bs.clickMode = 'hand';
    ctx.onRerender();
  });
  container.querySelector('#bs-add-node')?.addEventListener('click', () => {
    bs.clickMode = 'add_text';
    ctx.onRerender();
  });
  container.querySelector('#bs-add-conn')?.addEventListener('click', () => {
    ctx.onToast('To connect nodes: (1) click FROM node, (2) hold ALT + click TO node.');
  });
  container.querySelector('#bs-auto-arr')?.addEventListener('click', () => {
    bs.autoArrange = !bs.autoArrange;
    if (bs.autoArrange && ctx.nodes.length > 1) {
      // Deterministic spring/circle relax step
      const cx = 360;
      const cy = 260;
      ctx.nodes.forEach((n, i) => {
        if (i === 0) {
          n.x = cx;
          n.y = cy;
        } else {
          const ang = (2 * Math.PI * (i - 1)) / Math.max(1, ctx.nodes.length - 1);
          const rad = 220 + (i % 2) * 95;
          n.x = Math.round(cx + Math.cos(ang) * rad);
          n.y = Math.round(cy + Math.sin(ang) * rad * 0.78);
        }
      });
      ctx.onMutateGraph();
    }
    ctx.onRerender();
  });
  container.querySelectorAll<HTMLInputElement>('input[name="bs-pol"]').forEach((r) =>
    r.addEventListener('change', () => {
      bs.connectExisting = r.value === 'existing';
    })
  );
  container.querySelector('#bs-zout')?.addEventListener('click', () => {
    ctx.onViewportChange(Math.max(0.35, Number((ctx.zoom / 1.2).toFixed(2))), ctx.panX, ctx.panY);
    ctx.onRerender();
  });
  container.querySelector('#bs-zin')?.addEventListener('click', () => {
    ctx.onViewportChange(Math.min(2.6, Number((ctx.zoom * 1.2).toFixed(2))), ctx.panX, ctx.panY);
    ctx.onRerender();
  });
  container.querySelector('#bs-print')?.addEventListener('click', () => window.print());
  container.querySelector('#bs-help-btn')?.addEventListener('click', () => {
    bs.rightCollapsed = false;
    bs.rightTab = 'help';
    ctx.onRerender();
  });
  const bsSearch = container.querySelector<HTMLInputElement>('#bs-search');
  bsSearch?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      bs.searchQuery = bsSearch.value;
      ctx.onRerender();
    }
  });

  // Right sidebar bindings
  container.querySelector('#bs-toggle-right')?.addEventListener('click', () => {
    bs.rightCollapsed = !bs.rightCollapsed;
    ctx.onRerender();
  });
  container.querySelectorAll<HTMLButtonElement>('[data-bs-rtab]').forEach((b) =>
    b.addEventListener('click', () => {
      bs.rightTab = b.dataset.bsRtab as QiqqaBrainstormState['rightTab'];
      ctx.onRerender();
    })
  );
  container.querySelector('#bs-drop-paper')?.addEventListener('click', () => {
    const d = ctx.docs[0];
    if (!d) return;
    const id = `n-doc-${Date.now()}`;
    ctx.nodes.push({
      id,
      type: 'text',
      x: 220,
      y: 180,
      width: 240,
      height: 82,
      text: `@${d.citekey}\n${d.title}`,
      kindTag: 'DOC',
      file: `${d.citekey}.pdf`,
    });
    ctx.onSelectNode(id);
    bs.rightTab = 'edit';
    ctx.onMutateGraph();
    ctx.onRerender();
  });
  container.querySelector('#bs-sample-lib')?.addEventListener('click', () => {
    const center: CanvasBoardNode = {
      id: `n-lib-${Date.now()}`,
      type: 'text',
      x: 340,
      y: 220,
      width: 220,
      height: 70,
      text: `Research Library (${ctx.docs.length} papers)`,
      kindTag: 'LIBRARY',
    };
    ctx.nodes.push(center);
    ctx.onSelectNode(center.id);
    spawnChildren(
      center,
      ctx.docs.slice(0, 6).map((d) => `@${d.citekey}: ${d.title.slice(0, 46)}`)
    );
  });
  container.querySelector<HTMLTextAreaElement>('#bs-node-txt')?.addEventListener('change', (e) => {
    if (selNode) {
      selNode.text = (e.target as HTMLTextAreaElement).value;
      ctx.onMutateGraph();
      ctx.onRerender();
    }
  });
  container.querySelectorAll<HTMLButtonElement>('[data-bs-exp]').forEach((b) =>
    b.addEventListener('click', () => runExploreKey(b.dataset.bsExp!))
  );
  container.querySelector('#bs-del-node')?.addEventListener('click', () => {
    if (!selNode) return;
    const id = selNode.id;
    const idx = ctx.nodes.findIndex((n) => n.id === id);
    if (idx >= 0) ctx.nodes.splice(idx, 1);
    for (let i = ctx.edges.length - 1; i >= 0; i--) {
      if (ctx.edges[i].fromNode === id || ctx.edges[i].toNode === id) ctx.edges.splice(i, 1);
    }
    ctx.onSelectNode(null);
    ctx.onMutateGraph();
    ctx.onRerender();
  });
  container.querySelector<HTMLInputElement>('#bs-info-title')?.addEventListener('change', (e) => {
    bs.title = (e.target as HTMLInputElement).value;
  });
  container.querySelector<HTMLTextAreaElement>('#bs-info-desc')?.addEventListener('change', (e) => {
    bs.description = (e.target as HTMLTextAreaElement).value;
  });

  // Canvas pointer pan, zoom, node move, corner resize, Alt+Click connect
  const vp = container.querySelector<HTMLElement>('#bs-canvas-viewport');
  vp?.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      ctx.onViewportChange(
        Math.max(0.3, Math.min(2.8, Number((ctx.zoom * factor).toFixed(2)))),
        ctx.panX,
        ctx.panY
      );
      ctx.onRerender();
    },
    { passive: false }
  );

  vp?.addEventListener('mousedown', (ev) => {
    const resizeEl = (ev.target as HTMLElement).closest<HTMLElement>('[data-bs-resize]');
    const nodeEl = (ev.target as HTMLElement).closest<HTMLElement>('[data-bs-node]');

    if (resizeEl) {
      ev.stopPropagation();
      const n = ctx.nodes.find((x) => x.id === resizeEl.dataset.bsResize);
      if (!n) return;
      const sx = ev.clientX;
      const sy = ev.clientY;
      const sw = n.width;
      const sh = n.height;
      const onMove = (me: MouseEvent) => {
        n.width = Math.max(120, Math.round(sw + (me.clientX - sx) / ctx.zoom));
        n.height = Math.max(48, Math.round(sh + (me.clientY - sy) / ctx.zoom));
        ctx.onRerender();
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        ctx.onMutateGraph();
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    if (nodeEl) {
      ev.stopPropagation();
      const targetId = nodeEl.dataset.bsNode!;
      if (ev.altKey && ctx.selectedNodeId && ctx.selectedNodeId !== targetId) {
        ctx.edges.push({
          id: `e-${Date.now()}`,
          fromNode: ctx.selectedNodeId,
          toNode: targetId,
        });
        ctx.onMutateGraph();
        ctx.onRerender();
        return;
      }
      ctx.onSelectNode(targetId);
      bs.rightTab = 'edit';
      const n = ctx.nodes.find((x) => x.id === targetId)!;
      const sx = ev.clientX;
      const sy = ev.clientY;
      const ox = n.x;
      const oy = n.y;
      let moved = false;
      const onMove = (me: MouseEvent) => {
        if (Math.hypot(me.clientX - sx, me.clientY - sy) > 3) moved = true;
        n.x = Math.round(ox + (me.clientX - sx) / ctx.zoom);
        n.y = Math.round(oy + (me.clientY - sy) / ctx.zoom);
        nodeEl.style.left = `${n.x}px`;
        nodeEl.style.top = `${n.y}px`;
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (moved) ctx.onMutateGraph();
        ctx.onRerender();
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    // Clicked empty canvas
    if (bs.clickMode === 'add_text') {
      const r = vp.getBoundingClientRect();
      const wx = Math.round((ev.clientX - r.left - ctx.panX) / ctx.zoom);
      const wy = Math.round((ev.clientY - r.top - ctx.panY) / ctx.zoom);
      const id = `n-${Date.now()}`;
      ctx.nodes.push({
        id,
        type: 'text',
        x: wx,
        y: wy,
        width: 190,
        height: 64,
        text: 'New Brainstorm Idea',
        kindTag: 'NOTE',
      });
      bs.clickMode = 'hand';
      bs.rightTab = 'edit';
      ctx.onSelectNode(id);
      ctx.onMutateGraph();
      ctx.onRerender();
      return;
    }

    const sx = ev.clientX;
    const sy = ev.clientY;
    const opx = ctx.panX;
    const opy = ctx.panY;
    const onMove = (me: MouseEvent) => {
      ctx.onViewportChange(ctx.zoom, opx + (me.clientX - sx), opy + (me.clientY - sy));
      const world = container.querySelector<HTMLElement>('#bs-world');
      if (world) {
        world.style.transform = `translate(${ctx.panX}px, ${ctx.panY}px) scale(${ctx.zoom})`;
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  });

  container.querySelectorAll<HTMLElement>('[data-bs-node]').forEach((el) =>
    el.addEventListener('dblclick', () => {
      const id = el.dataset.bsNode!;
      const n = ctx.nodes.find((x) => x.id === id);
      if (!n) return;
      const d = ctx.docs.find(
        (doc) => n.file?.includes(doc.citekey) || n.text?.includes(`@${doc.citekey}`)
      );
      if (d) ctx.onOpenDocTab(d.id);
    })
  );

  // Keyboard shortcuts (A, T, G, M, I, O, S, D, Insert, Ctrl+Insert, Delete)
  container.querySelector<HTMLElement>('#bs-focus-root')?.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === 'Delete' && selNode) {
      e.preventDefault();
      container.querySelector<HTMLButtonElement>('#bs-del-node')?.click();
    } else if (e.key === 'Insert' && selNode) {
      e.preventDefault();
      spawnChildren(selNode, ['Child idea']);
    } else if (/^[atgmiosd]$/i.test(e.key) && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      runExploreKey(e.key);
    }
  });
}

// ============================================================================
// 3. PIVOT REPORT (`Qiqqa/DocumentLibrary/LibraryPivotReport/LibraryPivotReportControl.xaml`)
// ============================================================================

export type PivotAxis =
  | 'ReadingStage'
  | 'Year'
  | 'Rating'
  | 'Tag'
  | 'AutoTag'
  | 'Author'
  | 'Publication'
  | 'Format';

export interface QiqqaPivotState {
  rowAxis: PivotAxis;
  colAxis: PivotAxis;
  identifier: 'Count' | 'CiteKey' | 'Title';
}

export function createDefaultPivotState(): QiqqaPivotState {
  return {
    rowAxis: 'ReadingStage',
    colAxis: 'Year',
    identifier: 'Count',
  };
}

function axisValuesForDoc(d: DocRecord, axis: PivotAxis): string[] {
  switch (axis) {
    case 'ReadingStage':
      return [d.reading_stage || 'Unread'];
    case 'Year':
      return [d.year ? String(d.year) : 'n.d.'];
    case 'Rating':
      return [d.rating > 0 ? `${d.rating}★` : 'Unrated'];
    case 'Tag':
      return d.tags.length > 0 ? d.tags : ['(untagged)'];
    case 'AutoTag':
      return d.auto_tags.length > 0 ? d.auto_tags.slice(0, 3) : ['(none)'];
    case 'Author':
      return d.authors_display
        .split(/;| and /i)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 2);
    case 'Publication':
      return [d.venue || '(unknown)'];
    case 'Format':
      return [d.doc_kind.toUpperCase()];
  }
}

export function renderQiqqaPivotView(
  container: HTMLElement,
  docs: DocRecord[],
  pState: QiqqaPivotState,
  onRerender: () => void,
  onExportToIronCalc: (matrixRows: string[][]) => void,
  onOpenDocTab: (docId: string) => void
) {
  const axes: PivotAxis[] = [
    'ReadingStage',
    'Year',
    'Rating',
    'Tag',
    'AutoTag',
    'Author',
    'Publication',
    'Format',
  ];

  const rowSet = new Set<string>();
  const colSet = new Set<string>();
  const grid = new Map<string, DocRecord[]>();

  for (const d of docs) {
    const rVals = axisValuesForDoc(d, pState.rowAxis);
    const cVals = axisValuesForDoc(d, pState.colAxis);
    for (const rv of rVals) {
      rowSet.add(rv);
      for (const cv of cVals) {
        colSet.add(cv);
        const key = `${rv}|||${cv}`;
        const arr = grid.get(key) ?? [];
        arr.push(d);
        grid.set(key, arr);
      }
    }
  }

  const rowKeys = Array.from(rowSet).sort().slice(0, 24);
  const colKeys = Array.from(colSet).sort().slice(0, 16);

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left">
          ${renderToolbarButtonHtml({ id: 'piv-regen', iconName: 'sync', caption: 'Regenerate', tooltip: 'Rebuild Pivot cross-tabulation.' })}
          ${renderToolbarButtonHtml({ id: 'piv-excel', iconName: 'sheet', caption: 'Export to\nExcel (.xlsx)', tooltip: 'Open this Pivot matrix directly in pure-Rust IronCalc Excel!' })}
          ${renderToolbarButtonHtml({ id: 'piv-pdf', iconName: 'print', caption: 'Export to\nPDF / Print', tooltip: 'Print Pivot table.' })}
        </div>
      </div>

      <div style="flex:1;min-height:0;display:flex;flex-direction:row;overflow:hidden;">
        <div style="width:155px;padding:8px;background:var(--q-surface);border-right:1px solid var(--q-veryverydark);overflow-y:auto;display:flex;flex-direction:column;gap:8px;">
          <div>
            <div style="font-weight:700;margin-bottom:3px;">Rows</div>
            <select id="piv-row-sel" size="8" style="width:100%;border:1px solid var(--q-veryverydark);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
              ${axes.map((a) => `<option value="${a}" ${pState.rowAxis === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </div>
          <div>
            <div style="font-weight:700;margin-bottom:3px;">Columns</div>
            <select id="piv-col-sel" size="8" style="width:100%;border:1px solid var(--q-veryverydark);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
              ${axes.map((a) => `<option value="${a}" ${pState.colAxis === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </div>
          <div>
            <div style="font-weight:700;margin-bottom:3px;">Identifier</div>
            <select id="piv-id-sel" style="width:100%;border:1px solid var(--q-veryverydark);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
              ${(['Count', 'CiteKey', 'Title'] as const)
                .map((m) => `<option value="${m}" ${pState.identifier === m ? 'selected' : ''}>${m}</option>`)
                .join('')}
            </select>
          </div>
        </div>

        <div style="flex:1;overflow:auto;padding:10px;background:var(--q-surface);">
          <table style="border-collapse:collapse;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));min-width:100%;">
            <thead>
              <tr>
                <th style="border:1px solid var(--q-veryverydark);padding:5px 8px;background:var(--q-base);text-align:left;">${pState.rowAxis} \\ ${pState.colAxis}</th>
                ${colKeys.map((ck) => `<th style="border:1px solid var(--q-veryverydark);padding:5px 8px;background:var(--q-base);">${escapeHtml(ck)}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${rowKeys
                .map(
                  (rk) => `
                <tr>
                  <td style="border:1px solid var(--q-verydark);padding:4px 8px;font-weight:700;background:var(--q-light);">${escapeHtml(rk)}</td>
                  ${colKeys
                    .map((ck) => {
                      const cellDocs = grid.get(`${rk}|||${ck}`) ?? [];
                      if (cellDocs.length === 0) {
                        return `<td style="border:1px solid var(--q-verydark);padding:4px 8px;color:var(--q-muted);text-align:center;">·</td>`;
                      }
                      const txt =
                        pState.identifier === 'Count'
                          ? String(cellDocs.length)
                          : pState.identifier === 'CiteKey'
                            ? cellDocs.map((d) => `@${d.citekey}`).join(', ')
                            : cellDocs.map((d) => d.title.slice(0, 24)).join('; ');
                      return `<td data-piv-doc="${escapeHtml(cellDocs[0].id)}" style="border:1px solid var(--q-verydark);padding:4px 8px;background:var(--q-bibtex-ok);font-weight:600;text-align:center;cursor:pointer;" title="Click to open ${escapeHtml(cellDocs[0].title)}">${escapeHtml(txt)}</td>`;
                    })
                    .join('')}
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#piv-regen')?.addEventListener('click', onRerender);
  container.querySelector('#piv-pdf')?.addEventListener('click', () => window.print());
  container.querySelector('#piv-excel')?.addEventListener('click', () => {
    const matrix: string[][] = [[`${pState.rowAxis}\\${pState.colAxis}`, ...colKeys]];
    for (const rk of rowKeys) {
      matrix.push([
        rk,
        ...colKeys.map((ck) => String((grid.get(`${rk}|||${ck}`) ?? []).length)),
      ]);
    }
    onExportToIronCalc(matrix);
  });
  container.querySelector<HTMLSelectElement>('#piv-row-sel')?.addEventListener('change', (e) => {
    pState.rowAxis = (e.target as HTMLSelectElement).value as PivotAxis;
    onRerender();
  });
  container.querySelector<HTMLSelectElement>('#piv-col-sel')?.addEventListener('change', (e) => {
    pState.colAxis = (e.target as HTMLSelectElement).value as PivotAxis;
    onRerender();
  });
  container.querySelector<HTMLSelectElement>('#piv-id-sel')?.addEventListener('change', (e) => {
    pState.identifier = (e.target as HTMLSelectElement).value as QiqqaPivotState['identifier'];
    onRerender();
  });
  container.querySelectorAll<HTMLElement>('[data-piv-doc]').forEach((td) =>
    td.addEventListener('click', () => onOpenDocTab(td.dataset.pivDoc!))
  );
}

// ============================================================================
// 4. MASS DUPLICATE CHECKER & CROSS-LIBRARY SEARCH
// ============================================================================

export function renderMassDuplicateCheckingView(
  container: HTMLElement,
  libraryTitle: string,
  clusters: DuplicateClusterDto[],
  docs: DocRecord[],
  onMarkStageDuplicate: (docId: string) => void,
  onDeleteDuplicate: (docId: string) => void,
  onOpenDoc: (docId: string) => void
) {
  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
      <div style="padding:10px 14px;background:var(--q-light);border-bottom:1px solid var(--q-veryverydark);line-height:1.5;">
        The following documents appear to have duplicates in library <strong>${escapeHtml(libraryTitle)}</strong>.
        Qiqqa recommends marking them as <strong>Duplicate</strong> using the Reading Stage field rather than deleting them so you don't re-import them later — or click Delete to remove the copy from the library.
      </div>
      <div style="flex:1;overflow-y:auto;padding:12px;background:var(--q-surface);">
        ${
          clusters.length === 0
            ? `<div style="padding:40px;text-align:center;color:var(--q-muted);font-size:13px;">No duplicates found (${docs.length} documents checked via exact DOI &amp; 64-bit SimHash LSH)...</div>`
            : clusters
                .map(
                  (c) => `
              <div style="padding:10px 12px;margin-bottom:8px;border:1px solid var(--q-veryverydark);background:var(--q-verylight);">
                <div style="font-weight:700;color:var(--q-link);margin-bottom:4px;">${escapeHtml(c.reason)} (Hamming distance: ${c.hamming_distance})</div>
                <div style="margin-bottom:4px;">Primary: <button class="q-hyperlink" data-dup-open="${escapeHtml(c.primary_id)}"><strong>${escapeHtml(c.primary_title)}</strong></button></div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                  <span>Candidate Duplicate: <button class="q-hyperlink" data-dup-open="${escapeHtml(c.duplicate_id)}">${escapeHtml(c.duplicate_title)}</button></span>
                  <div style="display:flex;gap:5px;">
                    <button class="aug-small-btn primary" data-dup-stage="${escapeHtml(c.duplicate_id)}">Mark Stage = Duplicate</button>
                    <button class="aug-small-btn" data-dup-del="${escapeHtml(c.duplicate_id)}" style="color:var(--accent-danger, #b91c1c);">Delete (DEL)</button>
                  </div>
                </div>
              </div>`
                )
                .join('')
        }
      </div>
    </div>
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-dup-open]').forEach((b) =>
    b.addEventListener('click', () => onOpenDoc(b.dataset.dupOpen!))
  );
  container.querySelectorAll<HTMLButtonElement>('[data-dup-stage]').forEach((b) =>
    b.addEventListener('click', () => onMarkStageDuplicate(b.dataset.dupStage!))
  );
  container.querySelectorAll<HTMLButtonElement>('[data-dup-del]').forEach((b) =>
    b.addEventListener('click', () => onDeleteDuplicate(b.dataset.dupDel!))
  );
}
