// InCite cluster editor and CSL style editor panels.

import { escapeHtml } from './qiqqa_widgets';
import type { QiqqaInCiteCtx } from './qiqqa_incite';
import {
  type CitationClusterItem,
  CSL_LOCATOR_TYPES,
  formatClusterPreview,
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
                          <button aria-label="Remove from cluster" class="aug-small-btn" data-clus-rm="${idx}" title="Remove from cluster">✕</button>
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

export function bindClusterEditorEvents(container: HTMLElement, st: QiqqaInCiteState, ctx: QiqqaInCiteCtx) {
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
