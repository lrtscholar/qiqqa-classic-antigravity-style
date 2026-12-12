// Expedition theme index, paper, related papers and AutoTag rules.
import type { DocRecord, ExpeditionDto } from './bridge';
import type { AutoTagRuleState } from './settings';
import {
  renderDocumentMetadataControlsPanel,
  renderToolbarButtonHtml,
  type DocExtraUserMeta,
} from './qiqqa_widgets';
import { copyTextReporting } from './copy_text';
import { html, rawHtml, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';
import { catalogThemes, expeditionLinks, normalizeAutoTagRules, type QiqqaExpeditionState } from './qiqqa_expedition_core';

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
  const normalized = normalizeAutoTagRules(rules);
  openStudioModal({
    id: 'qiqqa-bwl-modal',
    title: 'AutoTag rules',
    width: '680px',
    render: (body, modal) => {
      setHtml(body, html`
        <p>Use one term per line. Expedition prefers terms found in the title or abstract, with up to five automatic tags per paper. Ignoring an exact term takes priority and leaves stored tags in place. Rules last for this session.</p>
        <div class="exp-rule-lists">
          <label>Prefer when matched<textarea id="bwl-white" rows="10">${normalized.whitelist.join('\n')}</textarea></label>
          <label>Ignore on future runs<textarea id="bwl-black" rows="10">${normalized.blacklist.join('\n')}</textarea></label>
        </div>
        <div class="exp-actions">
          <button class="aug-small-btn" id="bwl-cancel">Cancel</button>
          <button class="aug-small-btn primary" id="bwl-save">Apply and refresh</button>
        </div>
      `);
      body.querySelector('#bwl-cancel')?.addEventListener('click', modal.close);
      body.querySelector('#bwl-save')?.addEventListener('click', () => {
        const terms = (id: string) => body.querySelector<HTMLTextAreaElement>(id)!.value
          .split('\n').map(line => line.trim()).filter(Boolean);
        const next = { whitelist: terms('#bwl-white'), blacklist: terms('#bwl-black') };
        modal.close();
        onSave(normalizeAutoTagRules(next));
      });
    },
  });
}

export function renderQiqqaExpeditionView(container: HTMLElement, ctx: QiqqaExpeditionCtx) {
  const es = ctx.eState;
  const docs = ctx.docs.slice();
  const themes = catalogThemes(ctx.expedition, docs) ?? [];
  const analyzed = ctx.expedition?.doc_order.length ?? 0;
  const present = new Set(themes.flatMap(theme => theme.doc_indices));
  const requested = docs.findIndex(d => d.id === es.selectedDocId);
  const selected = requested >= 0 ? requested : (themes.find(t => t.doc_indices.length)?.doc_indices[0] ?? 0);
  const selDoc = docs[selected];
  const { memberships, related } = expeditionLinks(themes, selected);
  const label = (index: number) => themes[index].top_terms.slice(0, 5).map(([term]) => term).join(', ') ||
    themes[index].label || `Theme ${index + 1}`;
  const paperLink = (i: number) => html`
    <button class="exp-link" data-exp-pick-doc="${docs[i].id}" aria-current="${String(i === selected)}">
      ${docs[i].title || docs[i].citekey || docs[i].id}
      ${docs[i].year ? html`<span>(${docs[i].year})</span>` : ''}
    </button>`;

  setHtml(container, html`
    <section class="exp-workspace" aria-label="Expedition">
      <div class="aug-toolbar-tray exp-tools">
        <div class="exp-library"><span>Expedition</span><strong>${ctx.libraryTitle}</strong></div>
        <label class="exp-count">Number of themes
          <input id="exp-num-themes" type="number" min="2" max="30" required value="${es.numThemes}" />
        </label>
        ${rawHtml(renderToolbarButtonHtml({
          id: 'exp-btn-refresh', iconName: 'expedition', caption: 'Refresh',
          tooltip: 'Group up to 1,000 papers and update automatic tags locally.',
        }))}
        ${rawHtml(renderToolbarButtonHtml({
          id: 'exp-btn-at-manage', iconName: 'filter', caption: 'Tag rules',
          tooltip: 'Choose terms to include or ignore when updating automatic tags.',
        }))}
        ${rawHtml(renderToolbarButtonHtml({
          id: 'exp-btn-export', iconName: 'export', caption: 'Copy themes',
          tooltip: 'Copy numbered theme descriptions to the clipboard.',
        }))}
        <div class="exp-actions">
          <button class="aug-small-btn" id="exp-toggle-left" aria-expanded="${String(!es.leftCollapsed)}">
            ${es.leftCollapsed ? 'Show themes' : 'Hide themes'}
          </button>
          <button class="aug-small-btn" id="exp-toggle-right" aria-expanded="${String(!es.rightCollapsed)}">
            ${es.rightCollapsed ? 'Show metadata' : 'Hide metadata'}
          </button>
        </div>
      </div>
      <div class="exp-body">
        ${!es.leftCollapsed ? html`
          <aside class="exp-index" aria-label="Theme index">
            <h2>Theme index</h2>
            ${themes.length ? html`
              <p>${present.size} papers in view · ${analyzed} analyzed</p>
              <div class="exp-actions">
                <button class="aug-small-btn" id="exp-collapse-all">Collapse all</button>
                <button class="aug-small-btn" id="exp-expand-all">Expand all</button>
              </div>
              ${themes.map((topic, i) => {
                const count = topic.doc_indices.length;
                const open = !es.collapsedTopics[i];
                const more = es.expandedMoreTopics[i];
                return html`
                  <div class="exp-topic" data-exp-topic="${i}">
                    <button class="exp-topic-toggle" data-exp-topic-hdr="${i}" aria-expanded="${String(open)}">
                      <span>${i + 1}. ${label(i)}</span>
                      <span>${count} ${count === 1 ? 'paper' : 'papers'} ${open ? '−' : '+'}</span>
                      <svg viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true">
                        <rect width="${100 * count / Math.max(1, present.size)}" height="4" fill="currentColor"/>
                      </svg>
                    </button>
                    ${open && count > 0 ? html`
                      ${topic.doc_indices.slice(0, more ? count : 10).map(paperLink)}
                      <div class="exp-actions">
                        ${count > 10 ? html`
                          <button class="aug-small-btn" data-exp-more="${i}" aria-expanded="${String(Boolean(more))}">
                            ${more ? 'Show fewer' : `Show all ${count}`}
                          </button>` : ''}
                        <button class="aug-small-btn" data-exp-bs="${i}" title="Add this theme and its first six available papers to Brainstorm">
                          Brainstorm (${Math.min(count, 6)})
                        </button>
                      </div>` : ''}
                  </div>`;
              })}` : html`
                <p>Group up to 1,000 papers by topic. Expedition runs on your desktop and updates automatic tags.</p>
                <button class="aug-small-btn primary" id="exp-banner-run">Run Expedition</button>`}
          </aside>` : ''}
        <article class="exp-paper">
          ${selDoc ? html`
            <h2><button id="exp-open-sel-pdf" class="exp-title" title="Open in the reader">${selDoc.title || selDoc.citekey || selDoc.id}</button></h2>
            <p>${[selDoc.year, selDoc.authors_display, selDoc.venue].filter(Boolean).join(' · ')}</p>
            <h3>Abstract</h3>
            <p class="exp-summary">${selDoc.abstract_text || 'This paper has no abstract in the library.'}</p>
            <h3>Themes in this paper</h3>
            ${memberships.length ? html`
              <div class="exp-actions">
                ${memberships.map(i => html`
                  <button class="exp-theme" data-exp-reveal="${i}">${i + 1}. ${label(i)}</button>`)}
              </div>
              <h3>Papers sharing a theme</h3>
              ${related.length ? related.map(([other, shared]) => html`
                <div class="exp-related">
                  ${paperLink(other)}
                  <span>${shared.map(i => label(i)).join(' · ')}</span>
                </div>`) : html`<p>No other available papers share these themes.</p>`}` : html`
              <p>${themes.length
                ? 'This paper did not appear in a theme in the last run.'
                : 'Choose Refresh to see themes and the papers that share them.'}</p>`}` : html`
            <h2>Explore your library</h2>
            <p>Add a paper to this library to get started.</p>`}
        </article>
        ${!es.rightCollapsed ? html`<div class="exp-metadata" id="exp-right-meta"></div>` : ''}
      </div>
    </section>
  `);

  const rightMeta = container.querySelector<HTMLElement>('#exp-right-meta');
  if (rightMeta) {
    renderDocumentMetadataControlsPanel(rightMeta, selDoc ?? null, es.metaPanel, {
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

  const countInput = container.querySelector<HTMLInputElement>('#exp-num-themes')!;
  const updateCount = () => {
    if (countInput.validity.valid) es.numThemes = countInput.valueAsNumber;
  };
  const runRefresh = () => {
    if (!countInput.reportValidity()) return;
    updateCount();
    ctx.onRefreshExpedition(es.numThemes);
  };
  countInput.addEventListener('input', updateCount);
  countInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') runRefresh();
  });
  container.querySelector('#exp-btn-refresh')?.addEventListener('click', runRefresh);
  container.querySelector('#exp-banner-run')?.addEventListener('click', runRefresh);
  container.querySelector('#exp-btn-at-manage')?.addEventListener('click', () =>
    openAutoTagBlackWhiteListModal(ctx.autoTagRules, ctx.onSaveAutoTagRules)
  );
  container.querySelector('#exp-btn-export')?.addEventListener('click', () => {
    const txt = themes
      .map((t, i) => `${i + 1}. ${t.top_terms.map(([w]) => w).join('; ') || label(i)}`)
      .join('\n');
    if (!txt) {
      ctx.onToast('No Expedition themes to copy yet. Run Expedition first.');
      return;
    }
    void copyTextReporting(txt, 'Copied Expedition theme descriptions to clipboard', ctx.onToast);
  });

  const redraw = (target: string) => {
    ctx.onRerender();
    const root = container.isConnected && container.querySelector('.exp-workspace') ? container : document;
    root.querySelector<HTMLElement>(`.exp-workspace ${target}`)?.focus();
  };
  container.querySelector('#exp-toggle-left')?.addEventListener('click', () => {
    es.leftCollapsed = !es.leftCollapsed;
    redraw('#exp-toggle-left');
  });
  container.querySelector('#exp-toggle-right')?.addEventListener('click', () => {
    es.rightCollapsed = !es.rightCollapsed;
    redraw('#exp-toggle-right');
  });
  container.querySelector('#exp-collapse-all')?.addEventListener('click', () => {
    themes.forEach((_, i) => (es.collapsedTopics[i] = true));
    redraw('#exp-collapse-all');
  });
  container.querySelector('#exp-expand-all')?.addEventListener('click', () => {
    es.collapsedTopics = {};
    redraw('#exp-expand-all');
  });
  container.querySelectorAll<HTMLButtonElement>('[data-exp-topic-hdr]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = Number(b.dataset.expTopicHdr);
      es.collapsedTopics[i] = !es.collapsedTopics[i];
      redraw(`[data-exp-topic-hdr="${i}"]`);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-exp-reveal]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = Number(b.dataset.expReveal);
      es.leftCollapsed = false;
      es.collapsedTopics[i] = false;
      es.expandedMoreTopics[i] = themes[i].doc_indices.indexOf(selected) >= 10;
      redraw(`.exp-index [data-exp-topic="${i}"] [aria-current=true]`);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-exp-more]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = Number(b.dataset.expMore);
      es.expandedMoreTopics[i] = !es.expandedMoreTopics[i];
      redraw(`[data-exp-more="${i}"]`);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-exp-bs]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = Number(b.dataset.expBs);
      const t = themes[i];
      if (!t) return;
      ctx.onShowTopicInBrainstorm(i, t.label || label(i), t.doc_indices.map(index => docs[index]));
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-exp-pick-doc]').forEach((b) =>
    b.addEventListener('click', () => {
      es.selectedDocId = b.dataset.expPickDoc!;
      redraw('#exp-open-sel-pdf');
    })
  );
  container.querySelector('#exp-open-sel-pdf')?.addEventListener('click', () => {
    if (selDoc) ctx.onOpenDocTab(selDoc.id);
  });
}
