// Notion database frame markup: sidebar, toolbar, filter and sort bars.

import type { NotionSuiteState, ResearchDatabase } from './knowledge_types';
import { escapeHtml } from './knowledge_util';
import { DB_TEMPLATE_CHOICES } from './knowledge_db_templates';
import { markHorizontalOverflow } from './scroll_cue';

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
      ? `<div class="fks-subbar" style="gap:6px;justify-content:flex-start;">
          <select class="fks-select" id="not-filter-combine" style="font-weight:700;">
            <option value="and" ${db.filterCombine === 'and' ? 'selected' : ''}>Match ALL (AND)</option>
            <option value="or" ${db.filterCombine === 'or' ? 'selected' : ''}>Match ANY (OR)</option>
          </select>
          ${db.filters
            .map(
              (f) => `<div style="display:inline-flex;gap:3px;align-items:center;background:var(--q-surface);padding:2px 6px;border-radius:5px;border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);">
                <select class="fks-select" data-frule-prop="${escapeHtml(f.id)}" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));padding:2px 4px;">
                  ${db.properties.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === f.propId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                </select>
                <select class="fks-select" data-frule-op="${escapeHtml(f.id)}" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));padding:2px 4px;">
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
                    : `<input class="fks-input" data-frule-val="${escapeHtml(f.id)}" value="${escapeHtml(f.value)}" placeholder="value" style="width:82px;font-size:max(11px, calc(11px * var(--q-fs, 1)));padding:2px 5px;" />`
                }
                <button class="fks-btn fks-btn-xs" data-frule-del="${escapeHtml(f.id)}" aria-label="Remove filter rule" title="Remove filter rule">×</button>
              </div>`
            )
            .join('')}
        </div>`
      : '';

  const sortBarHtml =
    db.sorts.length > 0
      ? `<div class="fks-subbar" style="gap:6px;justify-content:flex-start;">
          <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;color:var(--q-muted);">↕ Sorts:</span>
          ${db.sorts
            .map(
              (s) => `<div style="display:inline-flex;gap:3px;align-items:center;background:var(--q-surface);padding:2px 6px;border-radius:5px;border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);">
                <select class="fks-select" data-srule-prop="${escapeHtml(s.id)}" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));padding:2px 4px;">
                  ${db.properties.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === s.propId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                </select>
                <select class="fks-select" data-srule-dir="${escapeHtml(s.id)}" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));padding:2px 4px;">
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
    <aside class="fks-sidebar" style="width:238px;min-width:205px;">
      <div class="fks-section-title">
        <span>🗄️ Research Databases</span>
        <button class="fks-btn fks-btn-xs fks-btn-primary" id="not-new-db">+ Custom DB</button>
      </div>
      <select class="fks-select" id="not-new-from-template" aria-label="New database from a template">
        <option value="">+ New from template…</option>
        ${DB_TEMPLATE_CHOICES.map((t) => `<option value="${escapeHtml(t.key)}">${escapeHtml(t.icon)} ${escapeHtml(t.name)}</option>`).join('')}
      </select>
      <div style="display:flex;flex-direction:column;gap:3px;">
        ${notState.databases
          .map(
            (d) => `<div class="fks-note-item ${d.id === db.id ? 'is-active' : ''}" data-not-select-db="${escapeHtml(d.id)}">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(d.name)}">${escapeHtml(d.icon)} ${escapeHtml(d.name)}</span>
              <span class="fks-badge">${d.rows.length}</span>
            </div>`
          )
          .join('')}
      </div>

      <div style="margin-top:8px;padding:8px;border-radius:6px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 18%,transparent);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
        <div style="font-weight:700;margin-bottom:4px;">${escapeHtml(db.icon)} ${escapeHtml(db.name)}</div>
        <div style="color:var(--q-muted);font-size:max(11px, calc(11px * var(--q-fs, 1)));">${escapeHtml(db.description)}</div>
        <div style="margin-top:8px;display:flex;flex-direction:column;gap:4px;">
          <button class="fks-btn fks-btn-xs" id="not-open-prop-modal">⚙️ + Add Typed Property</button>
          <button class="fks-btn fks-btn-xs" id="not-export-csv">⬇ Export CSV</button>
          <button class="fks-btn fks-btn-xs" id="not-export-md">⬇ Export Markdown Table</button>
          <button class="fks-btn fks-btn-xs" id="not-export-json">⬇ Export JSON Schema+Rows</button>
          <button class="fks-btn fks-btn-xs" id="not-import-data">⬆ Import CSV / JSON</button>
        </div>
      </div>
    </aside>

    <!-- Center Multi-View Relational Workspace -->
    <section class="fks-main">
      <div class="fks-subbar">
        <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
          <button class="fks-btn fks-btn-xs ${db.activeView === 'table' ? 'fks-btn-primary' : ''}" data-not-view="table">⊞ Table Grid</button>
          <button class="fks-btn fks-btn-xs ${db.activeView === 'kanban' ? 'fks-btn-primary' : ''}" data-not-view="kanban">Column Kanban</button>
          <button class="fks-btn fks-btn-xs ${db.activeView === 'calendar' ? 'fks-btn-primary' : ''}" data-not-view="calendar">🗓️ Calendar</button>
          <button class="fks-btn fks-btn-xs ${db.activeView === 'gantt' ? 'fks-btn-primary' : ''}" data-not-view="gantt">📊 Gantt Roadmap</button>
          <button class="fks-btn fks-btn-xs ${db.activeView === 'gallery' ? 'fks-btn-primary' : ''}" data-not-view="gallery">❖ Gallery</button>
          <button class="fks-btn fks-btn-xs ${db.activeView === 'list' ? 'fks-btn-primary' : ''}" data-not-view="list">☰ Grouped List</button>
        </div>
        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
          ${
            (db.activeView === 'kanban' || db.activeView === 'list') && groupableProps.length > 0
              ? `<select class="fks-select" id="not-groupby-select" title="Group By Property">
                  ${groupableProps.map((gp) => `<option value="${escapeHtml(gp.id)}" ${gp.id === db.groupByPropId ? 'selected' : ''}>Group: ${escapeHtml(gp.name)}</option>`).join('')}
                </select>`
              : ''
          }
          <input class="fks-input" id="not-db-search" aria-label="Filter database rows" value="${escapeHtml(db.searchQuery)}" placeholder="Filter rows…" style="width:130px;" />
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
