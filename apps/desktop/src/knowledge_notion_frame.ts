// Notion database frame markup: sidebar, toolbar, filter and sort bars.

import type { NotionSuiteState, ResearchDatabase } from './knowledge_types';
import { escapeHtml } from './knowledge_util';
import { DB_TEMPLATE_CHOICES } from './knowledge_db_templates';
import { markHorizontalOverflow } from './scroll_cue';
import { html } from './html_util';
import { icon } from './icons';

/** Writes the Notion database frame into the host. */
export function renderNotionFrame({
  db,
  host,
  notState,
  peekDrawerHtml,
  viewBodyHtml,
}: {
  db: ResearchDatabase;
  host: HTMLElement;
  notState: NotionSuiteState;
  peekDrawerHtml: string;
  viewBodyHtml: string;
}) {
  // Filter & Sort Builder Bars
  const filterBarHtml =
    db.filters.length > 0
      ? `<div class="is-ddda179 fks-subbar">
          <select class="is-e3ec02a fks-select" id="not-filter-combine">
            <option value="and" ${db.filterCombine === 'and' ? 'selected' : ''}>Match ALL (AND)</option>
            <option value="or" ${db.filterCombine === 'or' ? 'selected' : ''}>Match ANY (OR)</option>
          </select>
          ${db.filters
            .map(
              (f) => `<div class="is-8b28768">
                <select class="is-b267e4c fks-select" data-frule-prop="${escapeHtml(f.id)}">
                  ${db.properties.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === f.propId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                </select>
                <select class="is-b267e4c fks-select" data-frule-op="${escapeHtml(f.id)}">
                  <option value="contains" ${f.op === 'contains' ? 'selected' : ''}>contains</option>
                  <option value="equals" ${f.op === 'equals' ? 'selected' : ''}>=</option>
                  <option value="not_equals" ${f.op === 'not_equals' ? 'selected' : ''}>!=</option>
                  <option value="gt" ${f.op === 'gt' ? 'selected' : ''}>&gt;</option>
                  <option value="lt" ${f.op === 'lt' ? 'selected' : ''}>&lt;</option>
                  <option value="is_checked" ${f.op === 'is_checked' ? 'selected' : ''}>is checked</option>
                  <option value="is_unchecked" ${f.op === 'is_unchecked' ? 'selected' : ''}>unchecked</option>
                  <option value="is_empty" ${f.op === 'is_empty' ? 'selected' : ''}>is empty</option>
                </select>
                ${
                  ['is_checked', 'is_unchecked', 'is_empty'].includes(f.op)
                    ? ''
                    : `<input class="is-fbaf436 fks-input" data-frule-val="${escapeHtml(f.id)}" value="${escapeHtml(f.value)}" placeholder="value" />`
                }
                <button class="fks-btn fks-btn-xs" data-frule-del="${escapeHtml(f.id)}" aria-label="Remove filter rule" title="Remove filter rule">×</button>
              </div>`
            )
            .join('')}
        </div>`
      : '';

  const sortBarHtml =
    db.sorts.length > 0
      ? `<div class="is-ddda179 fks-subbar">
          <span class="is-7f8800b">↕ Sorts:</span>
          ${db.sorts
            .map(
              (s) => `<div class="is-8b28768">
                <select class="is-b267e4c fks-select" data-srule-prop="${escapeHtml(s.id)}">
                  ${db.properties.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === s.propId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                </select>
                <select class="is-b267e4c fks-select" data-srule-dir="${escapeHtml(s.id)}">
                  <option value="asc" ${s.dir === 'asc' ? 'selected' : ''}>↑ ASC</option>
                  <option value="desc" ${s.dir === 'desc' ? 'selected' : ''}>↓ DESC</option>
                </select>
                <button class="fks-btn fks-btn-xs" data-srule-del="${escapeHtml(s.id)}" aria-label="Remove sort rule" title="Remove sort rule">×</button>
              </div>`
            )
            .join('')}
        </div>`
      : '';

  const groupableProps = db.properties.filter(
    (p) => p.type === 'status' || p.type === 'priority' || p.type === 'select'
  );

  host.innerHTML = `
    <!-- Left Database Catalog Sidebar -->
    <aside class="is-9dc5b59 fks-sidebar">
      <div class="fks-section-title">
        <span>Databases</span>
        <button class="fks-btn fks-btn-xs fks-btn-primary" id="not-new-db">+ Custom DB</button>
      </div>
      <select class="fks-select" id="not-new-from-template" aria-label="New database from a template">
        <option value="">+ New from template…</option>
        ${DB_TEMPLATE_CHOICES.map((t) => `<option value="${escapeHtml(t.key)}">${escapeHtml(t.icon)} ${escapeHtml(t.name)}</option>`).join('')}
      </select>
      <div style="display:flex;flex-direction:column;gap:3px;">
        ${notState.databases
          .map(
            (d) => html`<button type="button" class="fks-note-item ${d.id === db.id ? 'is-active' : ''}"
                data-not-select-db="${d.id}" aria-pressed="${String(d.id === db.id)}">
              <span class="is-fb7680b" title="${d.name}">${d.icon} ${d.name}</span>
              <span class="fks-badge">${d.rows.length}</span>
            </button>`
          )
          .join('')}
      </div>

      <div class="is-7d61866">
        <div class="is-a848666">${escapeHtml(db.icon)} ${escapeHtml(db.name)}</div>
        <div class="is-8159b37">${escapeHtml(db.description)}</div>
        <div class="is-a681341">
          <button class="fks-btn fks-btn-xs" id="not-open-prop-modal">${icon('plus', 14)} Add property</button>
          <button class="fks-btn fks-btn-xs" id="not-export-csv">${icon('export', 14)} Export CSV</button>
          <button class="fks-btn fks-btn-xs" id="not-export-md">${icon('export', 14)} Export Markdown</button>
          <button class="fks-btn fks-btn-xs" id="not-export-json" title="Export JSON schema and rows">${icon('export', 14)} Export JSON</button>
          <button class="fks-btn fks-btn-xs" id="not-import-data">${icon('import', 14)} Import CSV / JSON</button>
        </div>
      </div>
    </aside>

    <!-- Center Multi-View Relational Workspace -->
    <section class="fks-main">
      <div class="fks-subbar">
        <div class="fks-view-options" role="group" aria-label="Database view">
          ${([
            ['table', 'sheet', 'Table'],
            ['kanban', 'split', 'Kanban'],
            ['calendar', 'calendar', 'Calendar'],
            ['gantt', 'chart', 'Gantt'],
            ['gallery', 'matrix', 'Gallery'],
            ['list', 'todo', 'Grouped list'],
          ] as const).map(([view, glyph, label]) => html`<button class="fks-btn fks-btn-xs ${db.activeView === view ? 'fks-btn-primary' : ''}"
            data-not-view="${view}" aria-pressed="${String(db.activeView === view)}">${icon(glyph, 14)} ${label}</button>`).join('')}
        </div>
        <div class="is-a720e0b">
          ${
            (db.activeView === 'kanban' || db.activeView === 'list') && groupableProps.length > 0
              ? `<select class="fks-select" id="not-groupby-select" title="Group By Property">
                  ${groupableProps.map((gp) => `<option value="${escapeHtml(gp.id)}" ${gp.id === db.groupByPropId ? 'selected' : ''}>Group: ${escapeHtml(gp.name)}</option>`).join('')}
                </select>`
              : ''
          }
          <input class="is-c6fffdf fks-input" id="not-db-search" aria-label="Filter database rows" value="${escapeHtml(db.searchQuery)}" placeholder="Filter rows…" />
          <button class="fks-btn fks-btn-xs" id="not-add-filter">▽ + Filter (${db.filters.length})</button>
          <button class="fks-btn fks-btn-xs" id="not-add-sort">↕ + Sort (${db.sorts.length})</button>
          <button class="fks-btn fks-btn-xs fks-btn-primary" id="not-quick-new-row">+ Row</button>
        </div>
      </div>
      ${filterBarHtml}
      ${sortBarHtml}
      ${viewBodyHtml}
    </section>

    ${peekDrawerHtml}
  `;
  host.querySelectorAll<HTMLElement>('.fks-table-scroll').forEach(markHorizontalOverflow);
}
