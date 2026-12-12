// Paper memberships and related links use the same live-catalog indices as Expedition.
import type { DocRecord, ExpeditionThemeDto } from './bridge';
import { html } from './html_util';
import { expeditionLinks } from './qiqqa_expedition_core';

export function readerExpeditionSections(
  paperId: string,
  docs: readonly Pick<DocRecord, 'id' | 'title' | 'citekey'>[],
  themes: ExpeditionThemeDto[] = [],
) {
  const selected = docs.findIndex(d => d.id === paperId);
  const { memberships, related } = expeditionLinks(themes, selected);
  const label = (i: number) => themes[i].label ||
    themes[i].top_terms.slice(0, 5).map(([term]) => term).join(', ') || `Theme ${i + 1}`;
  const unavailable = !themes.length
    ? 'Run Expedition on the desktop to see themes for this paper.'
    : 'No themes included this paper in the last run.';
  const open = html`<button class="aug-small-btn" data-reader-expedition>Open Expedition</button>`;
  const themesBody = html`<div class="exp-reader">
    ${memberships.length ? memberships.map(i => {
      const count = themes[i].doc_indices.length;
      return html`<div><strong>${label(i)}</strong>
        <span>${count} ${count === 1 ? 'paper' : 'papers'} in the library</span></div>`;
    }) : html`<span>${unavailable}</span>`}
    ${open}
  </div>`;
  const relatedBody = html`<div class="exp-reader">
    ${related.length ? related.slice(0, 6).map(([index, shared]) => {
      const other = docs[index];
      return html`<div>
        <button class="q-hyperlink" data-open-other="${other.id}">${other.title || other.citekey || other.id}</button>
        <span>${shared.map(label).join(' · ')}</span>
      </div>`;
    }) : html`<span>${memberships.length ? 'No other available papers share these themes.' : unavailable}</span>`}
    ${related.length > 6 ? html`<span>Showing 6 of ${related.length}. Open Expedition for all matches.</span>` : ''}
    ${open}
  </div>`;
  return {
    themesTitle: `Themes (${memberships.length})`,
    relatedTitle: `Related papers (${related.length})`,
    themesBody, relatedBody,
  };
}
