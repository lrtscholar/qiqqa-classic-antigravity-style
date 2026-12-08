// Zotero-style table view of the library catalog: chosen columns in chosen order, click a header
// to sort (again to reverse), drag a header onto another to reorder, right-click a header to
// pick columns. Rows carry the same data-cat-* hooks as the Qiqqa card rows, so selection,
// checkboxes, double-click open, context menu, drag-to-tag and the keyboard all behave the same.

import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { html, type SafeHtml } from './html_util';
import type { QiqqaSortField } from './qiqqa_library_filters';
import { LIBRARY_COLUMNS, type LibraryColumnId, type LibraryViewPrefs } from './library_view_prefs';

export const COLUMN_SORT_FIELD: Partial<Record<LibraryColumnId, QiqqaSortField>> = {
  title: 'title',
  authors: 'author',
  year: 'year',
  venue: 'venue',
  stage: 'stage',
  citekey: 'citekey',
  rating: 'rating',
  pages: 'pages',
  added: 'added',
};

function cell(id: LibraryColumnId, d: DocRecord, ex: DocExtraUserMeta): SafeHtml {
  switch (id) {
    case 'title':
      return html`<span class="q-lib-cell-title" title="${d.title}">${d.title}</span>`;
    case 'authors':
      return html`<span title="${d.authors_display}">${d.authors_display}</span>`;
    case 'year':
      return html`${d.year ?? ''}`;
    case 'venue':
      return html`<span title="${d.venue}">${d.venue}</span>`;
    case 'stage':
      return html`${d.reading_stage || 'Unread'}`;
    case 'citekey':
      return html`<code>${d.citekey}</code>`;
    case 'rating':
      return d.rating > 0 ? html`<span style="color:var(--q-star);" aria-label="${d.rating} stars">${'★'.repeat(d.rating)}</span>` : html``;
    case 'pages':
      return html`${d.page_or_spine_cnt > 0 ? d.page_or_spine_cnt : ''}`;
    case 'tags':
      return html`<span title="${d.tags.join('; ')}">${d.tags.join('; ')}</span>`;
    case 'added':
      return html`${ex.dateAdded}`;
    case 'doi':
      return html`<span title="${d.doi ?? ''}">${d.doi ?? ''}</span>`;
    case 'type':
      return html`${d.doc_kind === 'vanilla' ? 'Reference' : d.doc_kind.startsWith('epub') ? 'EPUB' : 'PDF'}`;
  }
}

export function renderLibraryTableHtml(opts: {
  rows: { doc: DocRecord }[];
  view: LibraryViewPrefs;
  selectedId: string | null;
  checked: Set<string>;
  sortField: QiqqaSortField;
  sortAsc: boolean;
  getExtra: (d: DocRecord) => DocExtraUserMeta;
}): SafeHtml {
  const cols = opts.view.columns.map((id) => LIBRARY_COLUMNS.find((c) => c.id === id)!).filter(Boolean);
  return html`
    <table class="q-lib-table q-density-${opts.view.density}" aria-label="Library documents" aria-rowcount="${opts.rows.length + 1}">
      <thead>
        <tr>
          <th class="q-lib-th-chk" scope="col"><span class="sr-only">Selected</span></th>
          ${cols.map((c) => {
            const sf = COLUMN_SORT_FIELD[c.id];
            const active = sf && sf === opts.sortField;
            return html`<th scope="col" class="q-lib-th" data-lib-col="${c.id}" draggable="true"
              aria-sort="${active ? (opts.sortAsc ? 'ascending' : 'descending') : 'none'}">
              ${sf
                ? html`<button type="button" class="q-lib-th-btn" data-lib-sort="${c.id}" title="Sort by ${c.label} (click again to reverse); drag to reorder; right-click to choose columns">${c.label}${active ? (opts.sortAsc ? ' ▲' : ' ▼') : ''}</button>`
                : html`<span class="q-lib-th-btn" title="Drag to reorder; right-click to choose columns">${c.label}</span>`}
            </th>`;
          })}
        </tr>
      </thead>
      <tbody>
        ${opts.rows.map(({ doc: d }) => {
          const ex = opts.getExtra(d);
          const sel = d.id === opts.selectedId;
          return html`<tr class="q-cat-item q-lib-row ${sel ? 'selected' : ''}" data-cat-id="${d.id}" draggable="true" aria-selected="${sel ? 'true' : 'false'}"
              style="${ex.colour ? `box-shadow: inset 4px 0 0 ${ex.colour};` : ''}">
            <td class="q-lib-td-chk"><label class="q-chk-hit"><input type="checkbox" data-cat-chk="${d.id}" ${opts.checked.has(d.id) ? 'checked' : ''} aria-label="Select ${d.title}" /></label></td>
            ${cols.map((c) => html`<td class="q-lib-td q-lib-td-${c.id}">${cell(c.id, d, ex)}</td>`)}
          </tr>`;
        })}
      </tbody>
    </table>
  `;
}
