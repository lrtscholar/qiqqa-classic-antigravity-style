// Classic Qiqqa ExpeditionControl: toolbar, black/whitelist modal, topic accordions, paper theme pie and metadata.

import type { DocRecord, ExpeditionDto } from './bridge';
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
        <button class="aug-small-btn" id="bwl-close" aria-label="Close dialog" title="Close dialog">✕</button>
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
