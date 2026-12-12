// InCite cluster editor and CSL style editor panels.

import { escapeHtml } from './qiqqa_widgets';
import type { QiqqaInCiteCtx } from './qiqqa_incite';
import {
  type CitationClusterItem,
  CSL_LOCATOR_TYPES,
  formatClusterPreview, keepClusterLabel,
  type QiqqaInCiteState,
} from './qiqqa_incite_state';
import { doiUrl } from './doi_url';

export function renderClusterEditorHtml(
  st: QiqqaInCiteState,
  ctx: QiqqaInCiteCtx,
  items: CitationClusterItem[]
): string {
  st.clusterItems = items;
  st.activeClusterIdx = Math.min(Math.max(0, st.activeClusterIdx), Math.max(0, items.length - 1));
  const cur = items[st.activeClusterIdx] ?? null;
  const preview = formatClusterPreview(items, ctx.docs, ctx.cslStyle, st.separateAuthorDate, ctx.preceding);

  return `
    <div class="is-079a3e3">
      <div class="is-213a089">
        <div>
          <div class="is-775ec20">Live Formatted Citation Cluster Preview:</div>
          <div id="clus-live-preview" class="is-faa8c78">${escapeHtml(preview)}</div>
        </div>
        <div class="is-49cd092">
          <button class="aug-small-btn primary" id="clus-apply-btn">Insert / Apply Cluster</button>
          <button class="aug-small-btn" id="clus-revert-btn">Reset Cluster</button>
        </div>
      </div>

      <div class="is-ce8c0a8">
        <!-- Left: Papers in Cluster -->
        <div class="is-74ce607">
          <div class="is-e3ec02a">Papers in Citation Cluster (${items.length})</div>
          <div class="is-5db90ce">
            ${
              items.length === 0
                ? `<div class="is-3553bca">No papers in cluster yet. Add one below:</div>`
                : items
                    .map((it, idx) => {
                      const d = ctx.docs.find((x) => x.id === it.docId);
                      return `
                        <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 6px;border:1px solid var(--q-verydark);background:${idx === st.activeClusterIdx ? 'var(--q-surface)' : 'transparent'};cursor:pointer;" data-clus-sel="${idx}">
                          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:${idx === st.activeClusterIdx ? '700' : '400'};">@${escapeHtml(it.citekey)} (${d?.year ?? 'n.d.'})</span>
                          <button aria-label="Remove from cluster" class="aug-small-btn" data-clus-rm="${idx}" title="Remove from cluster">✕</button>
                        </div>`;
                    })
                    .join('')
            }
          </div>
          <select id="clus-add-paper" class="is-9041a02">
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
        <div class="is-43b7386">
          <div class="is-83967ea">
            Cluster Item Options ${cur ? `(@${escapeHtml(cur.citekey)})` : ''}
          </div>
          ${
            cur
              ? `
            <div class="is-9da8d1e bibtex-grid-row">
              <label>Locator Type:</label>
              <select id="clus-loc-type">
                ${CSL_LOCATOR_TYPES.map((lt) => `<option value="${lt}" ${cur.locatorType === lt ? 'selected' : ''}>${lt}</option>`).join('')}
              </select>
            </div>
            <div class="is-9da8d1e bibtex-grid-row">
              <label>Location (e.g. 42-45):</label>
              <input id="clus-loc-val" type="text" value="${escapeHtml(cur.locatorValue)}" placeholder="e.g. 14-18" />
            </div>
            <div class="is-9da8d1e bibtex-grid-row">
              <label>Prefix (before):</label>
              <input id="clus-prefix" type="text" value="${escapeHtml(cur.prefix)}" placeholder="e.g. see also" />
            </div>
            <div class="is-9da8d1e bibtex-grid-row">
              <label>Suffix (after):</label>
              <input id="clus-suffix" type="text" value="${escapeHtml(cur.suffix)}" placeholder="e.g. , emphasis added" />
            </div>
            <label class="is-ec327bb">
              <input type="checkbox" id="clus-suppress-author" ${cur.suppressAuthor ? 'checked' : ''} />
              Suppress Author (render year &amp; page only)
            </label>
            <label class="is-9152757">
              <input type="checkbox" id="clus-sep-author-date" ${st.separateAuthorDate ? 'checked' : ''} />
              Separate Author and Date — <em>Author (Year)</em>
            </label>`
              : `<div class="is-81b933e">Select or add a reference on the left to edit page numbers, prefixes, and suffixes.</div>`
          }
        </div>
      </div>
    </div>
  `;
}

export function bindClusterEditorEvents(container: HTMLElement, st: QiqqaInCiteState, ctx: QiqqaInCiteCtx) {
  const refreshLivePreviewOnly = () => {
    const pv = container.querySelector<HTMLElement>('#clus-live-preview');
    if (pv) {
      pv.textContent = formatClusterPreview(
        st.clusterItems,
        ctx.docs,
        ctx.cslStyle,
        st.separateAuthorDate, ctx.preceding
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
      st.separateAuthorDate, ctx.preceding
    );
    ctx.onInsertCitationIntoWord(
      formatted,
      st.clusterItems.map((i) => i.citekey), keepClusterLabel(st.clusterItems, st.separateAuthorDate)
    );
  });
  container.querySelector('#clus-revert-btn')?.addEventListener('click', () => {
    st.clusterItems = [];
    ctx.onRerender();
  });
}

export function renderCslEditorHtml(st: QiqqaInCiteState, ctx: QiqqaInCiteCtx): string {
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
              `${d.authors_display} (${d.year ?? 'n.d.'}). ${d.title}. ${d.venue}.${d.doi ? ` ${doiUrl(d.doi)}` : ''}`
          )
          .join('\n\n');

  return `
    <div class="is-bff37b7">
      <div class="is-14b4b58">
        <div class="is-13313b1">
          <strong>CSL 1.0.2 XML Style Definition (Citationberg / Hayagriva)</strong>
          <button class="aug-small-btn primary" id="csl-apply-xml">Apply Custom Style</button>
        </div>
        <textarea id="csl-xml-area" spellcheck="false" class="is-35e55b0">${escapeHtml(st.customCslXml)}</textarea>
      </div>
      <div class="is-7560611">
        <div class="is-e3ec02a">Live Sample In-Text Citation:</div>
        <div class="is-2e4e251">
          Recent local-first studies confirm sub-millisecond retrieval ${escapeHtml(sampleInText)}.
        </div>
        <div class="is-0244cca">Live Sample Formatted Bibliography:</div>
        <div class="is-c7f5f88">${escapeHtml(sampleBib)}</div>
      </div>
    </div>
  `;
}

export function bindCslEditorEvents(container: HTMLElement, st: QiqqaInCiteState, ctx: QiqqaInCiteCtx) {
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
