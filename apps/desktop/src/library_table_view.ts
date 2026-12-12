// Zotero-style table view of the library catalog: chosen columns in chosen order, click a header
// to sort (again to reverse), drag a header onto another to reorder, right-click a header to
// pick columns. Rows carry the same data-cat-* hooks as the Qiqqa card rows, so selection,
// checkboxes, double-click open, context menu, drag-to-tag and the keyboard all behave the same.

import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { html, rawHtml, type SafeHtml } from './html_util';
import { icon } from './icons';
import type { QiqqaSortField } from './qiqqa_library_filters';
import { LIBRARY_COLUMNS, type LibraryColumnId, type LibraryViewPrefs } from './library_view_prefs';
import { ITEM_COLUMNS, itemColumnText, type ItemColumnId } from './library_columns';
import { itemOf } from './csl_item';
import { tagDecorHtml } from './library_model_prefs';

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
  ...Object.fromEntries(ITEM_COLUMNS.map((c) => [c.id, c.id as QiqqaSortField])),
};

function cell(id: LibraryColumnId, d: DocRecord, ex: DocExtraUserMeta): SafeHtml {
  switch (id) {
    case 'title':
      return html`<span class="q-lib-cell-title" title="${d.title}">${tagDecorHtml(d.tags)}${d.title}</span>`;
    case 'authors':
      return html`<span title="${d.authors_display}">${d.authors_display}</span>`;
    case 'year':
      return html`${d.year ?? ''}`;
    case 'venue':
      return html`<span title="${d.venue}">${d.venue}</span>`;
    case 'stage':
      return html`<span title="${d.reading_stage || 'Unread'}">${d.reading_stage || 'Unread'}</span>`;
    case 'citekey':
      return html`<code title="${d.citekey}">${d.citekey}</code>`;
    case 'rating':
      return d.rating > 0 ? html`<span style="color:var(--q-star);" aria-label="${d.rating} stars">${'★'.repeat(d.rating)}</span>` : html``;
    case 'pages':
      return html`${d.page_or_spine_cnt > 0 ? d.page_or_spine_cnt : ''}`;
    case 'tags':
      return html`<span title="${d.tags.join('; ')}">${d.tags.join('; ')}</span>`;
    case 'added':
      return html`<span title="${ex.dateAdded}">${ex.dateAdded}</span>`;
    case 'doi':
      return html`<span title="${d.doi ?? ''}">${d.doi ?? ''}</span>`;
    case 'type':
      return html`${d.doc_kind === 'vanilla' ? 'Reference' : d.doc_kind.startsWith('epub') ? 'EPUB' : 'PDF'}`;
    case 'retracted': {
      const t = itemColumnText(id, d, ex);
      return t ? html`<span class="lm-flag" title="${t === 'Retracted' ? 'Retracted, withdrawn or removed (Crossref / Retraction Watch)' : 'Expression of concern'}">${icon('warning', 14)} ${t}</span>` : html``;
    }
    case 'attachment': {
      const t = itemColumnText(id, d, ex);
      return t ? html`<span role="img" class="lm-attach" title="${t} attached" aria-label="${t} attached">${icon(t === 'EPUB' ? 'epub' : 'pdf', 14)}</span>` : html``;
    }
    default: {
      const t = itemColumnText(id as ItemColumnId, d, ex, itemOf(d, ex));
      return html`<span title="${t}">${t}</span>`;
    }
  }
}

/** Rows rendered at once in the table; larger libraries render a sliding window of rows. */
export const TABLE_WINDOW_ROWS = 240;
/** Fixed row heights (px) per density, so off-window rows can be stood in for by spacers. */
const TABLE_ROW_HEIGHT: Record<LibraryViewPrefs['density'], number> = { compact: 24, comfortable: 28, spacious: 40 };

export function libraryRowHeight(density: LibraryViewPrefs['density'], touchMode: boolean): number {
  // A 44px tap target plus room for collapsed borders. Spacers and scroll
  // calculations must use the same distance as the visible table rows.
  return touchMode ? 46 : TABLE_ROW_HEIGHT[density];
}

/**
 * Which rows to render. Small lists render whole. Otherwise a requested start (kept while the
 * user scrolls) wins; without one the window centres on the selection.
 */
export function tableWindow(total: number, selectedIndex: number, requestedStart: number | null): { start: number; end: number } {
  if (total <= TABLE_WINDOW_ROWS) return { start: 0, end: total };
  const maxStart = total - TABLE_WINDOW_ROWS;
  let start = requestedStart ?? Math.max(0, selectedIndex - Math.floor(TABLE_WINDOW_ROWS / 4));
  start = Math.min(maxStart, Math.max(0, start));
  return { start, end: start + TABLE_WINDOW_ROWS };
}

/** The window start that keeps a scroll position comfortably inside the window, or null if it is. */
export function windowStartForScroll(
  scrollTop: number,
  viewportRows: number,
  rowHeight: number,
  current: { start: number; end: number },
  total: number
): number | null {
  if (total <= TABLE_WINDOW_ROWS) return null;
  const first = Math.max(0, Math.floor(scrollTop / rowHeight));
  const margin = Math.floor(TABLE_WINDOW_ROWS / 6);
  const tooHigh = current.start > 0 && first < current.start + margin;
  const tooLow = current.end < total && first + viewportRows > current.end - margin;
  if (!tooHigh && !tooLow) return null;
  return Math.min(total - TABLE_WINDOW_ROWS, Math.max(0, first - Math.floor((TABLE_WINDOW_ROWS - viewportRows) / 2)));
}

export function renderLibraryTableHtml(opts: {
  rows: { doc: DocRecord }[];
  view: LibraryViewPrefs;
  touchMode: boolean;
  selectedId: string | null;
  checked: Set<string>;
  sortField: QiqqaSortField;
  sortAsc: boolean;
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  window?: { start: number; end: number };
}): SafeHtml {
  const cols = opts.view.columns.map((id) => LIBRARY_COLUMNS.find((c) => c.id === id)!).filter(Boolean);
  const win = opts.window ?? { start: 0, end: opts.rows.length };
  const rowH = libraryRowHeight(opts.view.density, opts.touchMode);
  // Keep a useful title and body column for every field, with local scrolling in a narrow pane.
  const minWidthEm = 20 + 8 * (cols.length - 1);
  const spacer = (n: number) =>
    n > 0 ? html`<tr class="q-lib-spacer" aria-hidden="true" style="height:${n * rowH}px;"><td colspan="${cols.length + 1}"></td></tr>` : html``;
  return html`
    <table class="q-lib-table q-density-${opts.view.density}" aria-label="Library documents" aria-rowcount="${opts.rows.length + 1}"
      data-lib-window="${win.start}:${win.end}:${opts.rows.length}" style="--q-lib-row-h:${rowH}px;--q-lib-min-w:${minWidthEm}em;">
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
        ${spacer(win.start)}
        ${opts.rows.slice(win.start, win.end).map(({ doc: d }, i) => {
          const ex = opts.getExtra(d);
          const sel = d.id === opts.selectedId;
          return html`<tr class="q-cat-item q-lib-row ${sel ? 'selected' : ''}" data-cat-id="${d.id}" draggable="true" ${sel ? rawHtml('aria-current="true"') : ''} aria-rowindex="${win.start + i + 2}"
              style="${ex.colour ? `box-shadow: inset 4px 0 0 ${ex.colour};` : ''}">
            <td class="q-lib-td-chk"><label class="q-chk-hit"><input type="checkbox" data-cat-chk="${d.id}" ${opts.checked.has(d.id) ? 'checked' : ''} aria-label="Select ${d.title}" /></label></td>
            ${cols.map((c) => html`<td class="q-lib-td q-lib-td-${c.id}">${cell(c.id, d, ex)}</td>`)}
          </tr>`;
        })}
        ${spacer(opts.rows.length - win.end)}
      </tbody>
    </table>
  `;
}
