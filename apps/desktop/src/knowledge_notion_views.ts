// Notion database view markup: table, kanban, calendar, gantt, gallery and list bodies, plus the side-peek drawer.

import { computeColumnAggregation, evaluateDbFormula } from './knowledge_db_engine';
import { wipCount, wipLimitFor } from './knowledge_db_wip';
import { renderObsidianMarkdownToHtml } from './knowledge_markdown';
import type {
  DbAggregationKind,
  DbPropertyDef,
  DbRowRecord,
  KnowledgeSuiteCtx,
  PersistedKnowledgeSuitesState,
  ResearchDatabase,
} from './knowledge_types';
import { currentMonthIso, escapeHtml, offsetIsoDate, todayIsoDate } from './knowledge_util';

/** Builds the body of the active database view. */
export function renderNotionViewBodyHtml({
  ctx,
  db,
  renderTableCellHtml,
  visibleRows,
}: {
  ctx: KnowledgeSuiteCtx;
  db: ResearchDatabase;
  renderTableCellHtml: (row: DbRowRecord, prop: DbPropertyDef) => string;
  visibleRows: DbRowRecord[];
}): string {
  // --- Build Active View Markup (6 Live Views) ---
  let viewBodyHtml = '';

  if (db.activeView === 'table') {
    const aggOptions: { k: DbAggregationKind; label: string }[] = [
      { k: 'none', label: 'Agg: None' },
      { k: 'count', label: 'Count' },
      { k: 'sum', label: 'Sum' },
      { k: 'avg', label: 'Avg' },
      { k: 'min', label: 'Min' },
      { k: 'max', label: 'Max' },
      { k: 'percent_done', label: '% Done' },
    ];
    viewBodyHtml = `<div class="fks-table-scroll" style="flex:1;overflow:auto;padding:10px 12px;">
      <table class="fks-table">
        <thead>
          <tr>
            ${db.properties.map((p) => `<th>${escapeHtml(p.name)} <span style="font-weight:400;font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--q-muted);">(${p.type})</span>${p.id === 'title' ? '' : ` <button class="fks-btn fks-btn-xs" data-db-prop-menu="${escapeHtml(p.id)}" aria-label="Rename or delete ${escapeHtml(p.name)}" title="Rename or delete this property">⋯</button>`}</th>`).join('')}
            <th style="width:42px;"></th>
          </tr>
        </thead>
        <tbody>
          ${
            visibleRows.length === 0
              ? `<tr><td colspan="${db.properties.length + 1}" style="color:var(--q-muted);text-align:center;padding:18px;">${db.rows.length === 0 ? 'No rows yet. Click <b>+ Row</b> to add the first one.' : 'No rows match the active filters.'}</td></tr>`
              : visibleRows
                  .map(
                    (r) => `<tr>
                      ${db.properties.map((p) => `<td>${renderTableCellHtml(r, p)}</td>`).join('')}
                      <td><button aria-label="Delete Row" class="fks-btn fks-btn-xs" data-db-del-row="${escapeHtml(r.id)}" title="Delete Row">×</button></td>
                    </tr>`
                  )
                  .join('')
          }
        </tbody>
        <tfoot>
          <tr>
            ${db.properties
              .map((p) => {
                const summary = computeColumnAggregation(db, visibleRows, p);
                return `<td>
                  <div style="display:flex;flex-direction:column;gap:3px;">
                    <select class="fks-select" data-db-agg="${escapeHtml(p.id)}" style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));padding:1px 4px;">
                      ${aggOptions.map((ao) => `<option value="${ao.k}" ${(p.aggregation || 'none') === ao.k ? 'selected' : ''}>${ao.label}</option>`).join('')}
                    </select>
                    ${summary ? `<span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-link);">${escapeHtml(summary)}</span>` : ''}
                  </div>
                </td>`;
              })
              .join('')}
            <td></td>
          </tr>
        </tfoot>
      </table>
      <div style="margin-top:8px;display:flex;gap:8px;">
        <button class="fks-btn fks-btn-primary" id="not-table-add-row">+ New Row</button>
        <button class="fks-btn" id="not-add-prop-btn">+ Add Property Column</button>
      </div>
    </div>`;
  } else if (db.activeView === 'kanban') {
    const groupProp =
      db.properties.find((p) => p.id === db.groupByPropId) ??
      db.properties.find((p) => p.type === 'status' || p.type === 'priority' || p.type === 'select');
    const columns = groupProp?.options?.length ? groupProp.options : ['Uncategorized'];
    const prioProp = db.properties.find((p) => p.type === 'priority');
    const formulaProp = db.properties.find((p) => p.type === 'formula');
    const paperProp = db.properties.find((p) => p.type === 'paper_relation');

    viewBodyHtml = `<div class="fks-kanban-wrap">
      ${columns
        .map((colVal, colIdx) => {
          const cards = visibleRows.filter((r) =>
            groupProp ? String(r.cells[groupProp.id] ?? '') === colVal : true
          );
          const total = groupProp ? wipCount(db, groupProp.id, colVal) : cards.length;
          const limit = groupProp ? wipLimitFor(db, groupProp.id, colVal) : undefined;
          const wipCls = limit === undefined ? '' : total > limit ? 'is-over-wip' : total === limit ? 'is-at-wip' : '';
          return `<div class="fks-kanban-col ${wipCls}" data-kanban-drop-col="${escapeHtml(colVal)}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;font-weight:700;font-size:12px;">
              <span>${escapeHtml(colVal)}</span>
              <span style="display:inline-flex;gap:3px;align-items:center;">
                <span class="fks-badge ${limit !== undefined && total > limit ? 'fks-badge-danger' : limit !== undefined && total === limit ? 'fks-badge-warn' : ''}" title="${limit === undefined ? 'Cards in this column (no WIP limit)' : `Cards in this column / WIP limit${total > limit ? ' (over the limit)' : ''}`}" data-kanban-wip-count="${escapeHtml(colVal)}">${total}${limit === undefined ? '' : ` / ${limit}`}</span>
                ${groupProp ? `<button class="fks-btn fks-btn-xs" data-kanban-wip="${escapeHtml(colVal)}" aria-label="Set the WIP limit for ${escapeHtml(colVal)}" title="Set the WIP limit for ${escapeHtml(colVal)}">⚙</button>` : ''}
              </span>
            </div>
            ${cards
              .map((r) => {
                const doneChk = r.checklist.filter((c) => c.done).length;
                const fBadge = formulaProp ? evaluateDbFormula(db, r, formulaProp) : null;
                const docId = paperProp ? String(r.cells[paperProp.id] ?? '') : '';
                const matchedDoc = docId ? ctx.docs.find((d) => d.id === docId) : undefined;
                return `<div class="fks-kanban-card" draggable="true" data-kanban-drag-row="${escapeHtml(r.id)}">
                  <div style="font-weight:700;font-size:12px;cursor:pointer;" data-db-peek="${escapeHtml(r.id)}">${escapeHtml(String(r.cells.title ?? 'Untitled'))}</div>
                  <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;">
                    ${prioProp && r.cells[prioProp.id] ? `<span class="fks-badge">${escapeHtml(String(r.cells[prioProp.id]))}</span>` : ''}
                    ${fBadge ? `<span class="fks-badge ${fBadge.tone === 'danger' ? 'fks-badge-danger' : fBadge.tone === 'warn' ? 'fks-badge-warn' : 'fks-badge-ok'}">${escapeHtml(fBadge.display)}</span>` : ''}
                    ${r.checklist.length > 0 ? `<span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">☑ ${doneChk}/${r.checklist.length}</span>` : ''}
                    ${matchedDoc ? `<button class="fks-btn fks-btn-xs" data-fks-open-doc="${escapeHtml(matchedDoc.id)}">↗ @${escapeHtml(matchedDoc.citekey || matchedDoc.id.slice(0, 6))}</button>` : ''}
                  </div>
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:2px;">
                    <div style="display:inline-flex;gap:3px;">
                      ${colIdx > 0 ? `<button aria-label="Move Left" class="fks-btn fks-btn-xs" data-kanban-move="${escapeHtml(r.id)}::${escapeHtml(columns[colIdx - 1])}" title="Move Left">←</button>` : ''}
                      ${colIdx < columns.length - 1 ? `<button aria-label="Move Right" class="fks-btn fks-btn-xs" data-kanban-move="${escapeHtml(r.id)}::${escapeHtml(columns[colIdx + 1])}" title="Move Right">→</button>` : ''}
                    </div>
                    <button class="fks-btn fks-btn-xs" data-db-peek="${escapeHtml(r.id)}">Peek</button>
                  </div>
                </div>`;
              })
              .join('')}
            <button class="fks-btn fks-btn-xs" data-kanban-add="${escapeHtml(colVal)}">+ Add Card</button>
          </div>`;
        })
        .join('')}
    </div>`;
  } else if (db.activeView === 'calendar') {
    const dateProps = db.properties.filter((p) => p.type === 'date');
    const activeDateProp =
      dateProps.find((p) => p.id === db.calendarDatePropId) ?? dateProps[0];
    const [yrStr, moStr] = (db.calendarMonthIso || currentMonthIso()).split('-');
    const yr = parseInt(yrStr, 10) || new Date().getFullYear();
    const mo = (parseInt(moStr, 10) || new Date().getMonth() + 1) - 1;
    const first = new Date(yr, mo, 1);
    const offset = (first.getDay() + 6) % 7;
    const totalDays = new Date(yr, mo + 1, 0).getDate();
    const statusProp = db.properties.find((p) => p.type === 'status');

    let dayCells = '';
    for (let pad = 0; pad < offset; pad++) {
      dayCells += `<div class="fks-cal-cell" style="opacity:0.38;"></div>`;
    }
    for (let day = 1; day <= totalDays; day++) {
      const iso = `${yr}-${String(mo + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayRows = activeDateProp
        ? visibleRows.filter((r) => String(r.cells[activeDateProp.id] ?? '').slice(0, 10) === iso)
        : [];
      const isToday = iso === todayIsoDate();
      dayCells += `<div class="fks-cal-cell" style="${isToday ? 'border-color:var(--q-link);box-shadow:inset 0 0 0 1px var(--q-link);' : ''}">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;">
          <span>${day} ${isToday ? '· Today' : ''}</span>
          <button aria-label="Add entry on ${escapeHtml(iso)}" class="fks-btn fks-btn-xs" data-cal-add-date="${iso}" title="Add Entry on ${iso}">+</button>
        </div>
        ${dayRows
          .map(
            (r) => `<div data-db-peek="${escapeHtml(r.id)}" style="cursor:pointer;padding:3px 5px;border-radius:4px;font-size:max(11px, calc(11px * var(--q-fs, 1)));background:color-mix(in srgb,var(--q-link) 14%,var(--q-surface));border-left:3px solid var(--q-link);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(String(r.cells.title ?? ''))}">
              ${escapeHtml(String(r.cells.title ?? 'Untitled'))}${statusProp && r.cells[statusProp.id] ? ` · ${escapeHtml(String(r.cells[statusProp.id]))}` : ''}
            </div>`
          )
          .join('')}
      </div>`;
    }

    viewBodyHtml = `<div style="display:flex;flex-direction:column;flex:1;min-height:0;overflow:auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-bottom:1px solid color-mix(in srgb,var(--q-veryverydark) 16%,transparent);">
        <div style="display:flex;gap:6px;align-items:center;">
          <button class="fks-btn fks-btn-xs" id="not-cal-prev">‹ Prev Month</button>
          <strong>🗓️ ${yr}-${String(mo + 1).padStart(2, '0')}</strong>
          <button class="fks-btn fks-btn-xs" id="not-cal-today">Today</button>
          <button class="fks-btn fks-btn-xs" id="not-cal-next">Next Month ›</button>
        </div>
        <div style="display:flex;gap:6px;align-items:center;font-size:12px;">
          <span>Date Property:</span>
          <select class="fks-select" id="not-cal-prop">
            ${dateProps.map((dp) => `<option value="${escapeHtml(dp.id)}" ${dp.id === activeDateProp?.id ? 'selected' : ''}>${escapeHtml(dp.name)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(7,minmax(110px,1fr));gap:6px;padding:8px 12px 0;font-weight:700;font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">
        <span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span>
      </div>
      <div class="fks-cal-grid">${dayCells}</div>
    </div>`;
  } else if (db.activeView === 'gantt') {
    const dateProps = db.properties.filter((p) => p.type === 'date');
    const startProp = dateProps.find((p) => p.id === db.ganttStartPropId) ?? dateProps[0];
    const endProp =
      dateProps.find((p) => p.id === db.ganttEndPropId) ??
      dateProps[dateProps.length - 1] ??
      startProp;

    const spanDays = db.ganttScale === 'weeks' ? 28 : db.ganttScale === 'quarter' ? 90 : 56;
    const halfBefore = Math.floor(spanDays * 0.35);
    const windowStartMs = new Date(`${offsetIsoDate(-halfBefore)}T00:00:00`).getTime();
    const windowEndMs = windowStartMs + spanDays * 86_400_000;
    const todayMs = new Date(`${todayIsoDate()}T00:00:00`).getTime();
    const todayPct = Math.max(0, Math.min(100, ((todayMs - windowStartMs) / (windowEndMs - windowStartMs)) * 100));

    const statusProp = db.properties.find((p) => p.type === 'status');

    const ganttRowsHtml = visibleRows
      .map((r) => {
        const sIso = startProp ? String(r.cells[startProp.id] ?? '').slice(0, 10) : '';
        const eIso = endProp ? String(r.cells[endProp.id] ?? '').slice(0, 10) : '';
        const sMs = /^\d{4}-\d{2}-\d{2}$/.test(sIso)
          ? new Date(`${sIso}T00:00:00`).getTime()
          : /^\d{4}-\d{2}-\d{2}$/.test(eIso)
            ? new Date(`${eIso}T00:00:00`).getTime() - 7 * 86_400_000
            : todayMs;
        const eMs = /^\d{4}-\d{2}-\d{2}$/.test(eIso)
          ? Math.max(sMs + 86_400_000, new Date(`${eIso}T00:00:00`).getTime())
          : sMs + 7 * 86_400_000;

        const leftPct = Math.max(0, Math.min(96, ((sMs - windowStartMs) / (windowEndMs - windowStartMs)) * 100));
        const rightPct = Math.max(leftPct + 3, Math.min(100, ((eMs - windowStartMs) / (windowEndMs - windowStartMs)) * 100));
        const widthPct = Math.max(3, rightPct - leftPct);
        const chkPct =
          r.checklist.length > 0
            ? Math.round((r.checklist.filter((c) => c.done).length / r.checklist.length) * 100)
            : 50;

        return `<div style="display:grid;grid-template-columns:240px 1fr;align-items:center;border-bottom:1px solid color-mix(in srgb,var(--q-veryverydark) 14%,transparent);min-height:36px;">
          <div style="padding:4px 10px;font-weight:600;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer;" data-db-peek="${escapeHtml(r.id)}">
            ${escapeHtml(String(r.cells.title ?? 'Untitled'))}
          </div>
          <div style="position:relative;height:28px;background:color-mix(in srgb,var(--q-light) 35%,transparent);border-radius:4px;margin:3px 10px;">
            <div style="position:absolute;left:${todayPct.toFixed(1)}%;top:0;bottom:0;width:2px;background:#dc2626;z-index:2;" title="Today (${todayIsoDate()})"></div>
            <div data-db-peek="${escapeHtml(r.id)}" style="position:absolute;left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%;top:4px;height:20px;border-radius:5px;background:color-mix(in srgb,var(--q-link) 28%,var(--q-surface));border:1px solid var(--q-link);cursor:pointer;overflow:hidden;display:flex;align-items:center;padding:0 6px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:600;white-space:nowrap;" title="${sIso || '?'} → ${eIso || '?'}">
              <div style="position:absolute;left:0;top:0;bottom:0;width:${chkPct}%;background:color-mix(in srgb,var(--q-link) 25%,transparent);"></div>
              <span style="position:relative;z-index:1;">${statusProp ? escapeHtml(String(r.cells[statusProp.id] ?? '')) : ''} (${eIso || sIso || 'milestone'})</span>
            </div>
          </div>
        </div>`;
      })
      .join('');

    viewBodyHtml = `<div style="display:flex;flex-direction:column;flex:1;min-height:0;overflow:auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-bottom:1px solid color-mix(in srgb,var(--q-veryverydark) 18%,transparent);">
        <div style="display:flex;gap:6px;align-items:center;">
          <strong>📊 Gantt / Timeline Roadmap</strong>
          <span class="fks-badge fks-badge-danger">┃ Today: ${todayIsoDate()}</span>
          <span style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">Window: ${offsetIsoDate(-halfBefore)} → ${offsetIsoDate(spanDays - halfBefore)}</span>
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
          <button class="fks-btn fks-btn-xs ${db.ganttScale === 'weeks' ? 'fks-btn-primary' : ''}" data-gantt-scale="weeks">4 Weeks</button>
          <button class="fks-btn fks-btn-xs ${db.ganttScale === 'months' ? 'fks-btn-primary' : ''}" data-gantt-scale="months">8 Weeks</button>
          <button class="fks-btn fks-btn-xs ${db.ganttScale === 'quarter' ? 'fks-btn-primary' : ''}" data-gantt-scale="quarter">Quarter (90d)</button>
        </div>
      </div>
      <div style="flex:1;overflow:auto;">${ganttRowsHtml || '<div style="padding:20px;color:var(--q-muted);">No timeline rows to display.</div>'}</div>
    </div>`;
  } else if (db.activeView === 'gallery') {
    const statusProp = db.properties.find((p) => p.type === 'status');
    const prioProp = db.properties.find((p) => p.type === 'priority');
    const formulaProp = db.properties.find((p) => p.type === 'formula');
    const paperProp = db.properties.find((p) => p.type === 'paper_relation');
    const ratingProp = db.properties.find((p) => p.type === 'rating');

    viewBodyHtml = `<div class="fks-gallery-grid">
      ${visibleRows
        .map((r) => {
          const f = formulaProp ? evaluateDbFormula(db, r, formulaProp) : null;
          const docId = paperProp ? String(r.cells[paperProp.id] ?? '') : '';
          const matchedDoc = docId ? ctx.docs.find((d) => d.id === docId) : undefined;
          const doneCnt = r.checklist.filter((c) => c.done).length;
          return `<div class="fks-gallery-card">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;">
              <strong style="font-size:13px;cursor:pointer;" data-db-peek="${escapeHtml(r.id)}">${escapeHtml(String(r.cells.title ?? 'Untitled'))}</strong>
              ${ratingProp ? `<span style="color:var(--q-star);font-size:12px;">${'★'.repeat(Math.max(0, Math.min(5, Number(r.cells[ratingProp.id]) || 0)))}</span>` : ''}
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              ${statusProp && r.cells[statusProp.id] ? `<span class="fks-badge">${escapeHtml(String(r.cells[statusProp.id]))}</span>` : ''}
              ${prioProp && r.cells[prioProp.id] ? `<span class="fks-badge fks-badge-warn">${escapeHtml(String(r.cells[prioProp.id]))}</span>` : ''}
              ${f ? `<span class="fks-badge ${f.tone === 'danger' ? 'fks-badge-danger' : 'fks-badge-ok'}">ƒ ${escapeHtml(f.display)}</span>` : ''}
            </div>
            <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);min-height:32px;">
              ${escapeHtml((r.notesMd || 'Click Peek to write structured research notes & checklists.').replace(/[#*`]/g, '').slice(0, 125))}
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:6px;border-top:1px solid color-mix(in srgb,var(--q-veryverydark) 15%,transparent);">
              <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">Checklist: ${doneCnt}/${r.checklist.length}</span>
              <div style="display:flex;gap:4px;">
                ${matchedDoc ? `<button class="fks-btn fks-btn-xs" data-fks-open-doc="${escapeHtml(matchedDoc.id)}">↗ PDF</button>` : ''}
                <button class="fks-btn fks-btn-xs fks-btn-primary" data-db-peek="${escapeHtml(r.id)}">◧ Open Page</button>
              </div>
            </div>
          </div>`;
        })
        .join('')}
    </div>`;
  } else {
    // Grouped List View ('list')
    const groupProp =
      db.properties.find((p) => p.id === db.groupByPropId) ??
      db.properties.find((p) => p.type === 'status' || p.type === 'priority' || p.type === 'select');
    const groups = groupProp?.options?.length ? groupProp.options : ['All Records'];
    const formulaProp = db.properties.find((p) => p.type === 'formula');

    viewBodyHtml = `<div style="flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:12px;">
      ${groups
        .map((grp) => {
          const items = visibleRows.filter((r) =>
            groupProp ? String(r.cells[groupProp.id] ?? '') === grp : true
          );
          return `<div style="border:1px solid color-mix(in srgb,var(--q-veryverydark) 20%,transparent);border-radius:7px;overflow:hidden;background:var(--q-surface);">
            <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 12px;background:color-mix(in srgb,var(--q-light) 65%,var(--q-surface));font-weight:700;">
              <span>▾ ${escapeHtml(grp)} <span class="fks-badge" style="margin-left:6px;">${items.length}</span></span>
              <button class="fks-btn fks-btn-xs" data-kanban-add="${escapeHtml(grp)}">+ Add in ${escapeHtml(grp)}</button>
            </div>
            ${
              items.length === 0
                ? `<div style="padding:8px 12px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">Empty group.</div>`
                : items
                    .map((r) => {
                      const f = formulaProp ? evaluateDbFormula(db, r, formulaProp) : null;
                      return `<div style="display:flex;justify-content:space-between;align-items:center;padding:7px 12px;border-top:1px solid color-mix(in srgb,var(--q-veryverydark) 12%,transparent);">
                        <strong style="cursor:pointer;" data-db-peek="${escapeHtml(r.id)}">${escapeHtml(String(r.cells.title ?? 'Untitled'))}</strong>
                        <div style="display:flex;gap:6px;align-items:center;">
                          ${f ? `<span class="fks-badge">${escapeHtml(f.display)}</span>` : ''}
                          <button class="fks-btn fks-btn-xs" data-db-peek="${escapeHtml(r.id)}">◧ Peek</button>
                        </div>
                      </div>`;
                    })
                    .join('')
            }
          </div>`;
        })
        .join('')}
    </div>`;
  }
  return viewBodyHtml;
}

/** Builds the side-peek drawer for the open row, or an empty string. */
export function renderNotionPeekDrawerHtml({
  ctx,
  db,
  peekRow,
  renderTableCellHtml,
  state,
}: {
  ctx: KnowledgeSuiteCtx;
  db: ResearchDatabase;
  peekRow: DbRowRecord | null;
  renderTableCellHtml: (row: DbRowRecord, prop: DbPropertyDef) => string;
  state: PersistedKnowledgeSuitesState;
}): string {
  // --- Side-Peek Rich Page Drawer HTML ---
  let peekDrawerHtml = '';
  if (peekRow) {
    const renderedMemo = renderObsidianMarkdownToHtml(
      peekRow.notesMd || '*Write markdown research memos, equations ($\\alpha$), or `[[WikiLinks]]` below…*',
      state.obsidian.notes,
      ctx.docs,
      0
    );
    peekDrawerHtml = `<aside class="fks-peek-drawer">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
        <span class="fks-section-title">◧ Row Side-Peek Page</span>
        <div style="display:flex;gap:4px;">
          <button class="fks-btn fks-btn-xs" id="not-peek-to-obsidian" title="Send Row & Memo to Obsidian Vault">↗ To Vault</button>
          <button class="fks-btn fks-btn-xs" id="not-peek-close">Close ×</button>
        </div>
      </div>
      <input class="fks-input" id="not-peek-title" aria-label="Page title" value="${escapeHtml(String(peekRow.cells.title ?? ''))}" style="font-size:14px;font-weight:700;" />

      <div style="display:grid;grid-template-columns:125px 1fr;gap:6px;align-items:center;font-size:12px;">
        ${db.properties
          .filter((p) => p.id !== 'title')
          .map((p) => `<div style="color:var(--q-muted);font-weight:600;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.name)}</div><div>${renderTableCellHtml(peekRow, p)}</div>`)
          .join('')}
      </div>

      <div style="border-top:1px solid color-mix(in srgb,var(--q-veryverydark) 18%,transparent);padding-top:8px;">
        <div class="fks-section-title"><span>☑ Action Sub-Checklist</span><span>${peekRow.checklist.filter((c) => c.done).length}/${peekRow.checklist.length}</span></div>
        <div style="display:flex;flex-direction:column;gap:4px;margin-top:6px;">
          ${peekRow.checklist
            .map(
              (item) => `<div style="display:flex;align-items:center;gap:6px;font-size:12px;">
                <input type="checkbox" data-peek-chk="${escapeHtml(item.id)}" ${item.done ? 'checked' : ''} />
                <span style="flex:1;${item.done ? 'text-decoration:line-through;opacity:0.7;' : ''}">${escapeHtml(item.text)}</span>
                <button class="fks-btn fks-btn-xs" data-peek-del-chk="${escapeHtml(item.id)}" aria-label="Remove checklist item" title="Remove checklist item">×</button>
              </div>`
            )
            .join('')}
          <div style="display:flex;gap:4px;margin-top:4px;">
            <input class="fks-input" id="not-peek-new-chk" placeholder="Add action step…" style="flex:1;" />
            <button class="fks-btn fks-btn-xs fks-btn-primary" id="not-peek-add-chk">+ Step</button>
          </div>
        </div>
      </div>

      <div style="border-top:1px solid color-mix(in srgb,var(--q-veryverydark) 18%,transparent);padding-top:8px;display:flex;flex-direction:column;gap:6px;">
        <div class="fks-section-title"><span>📝 Rich Page Markdown &amp; KaTeX Memo</span></div>
        <textarea class="fks-textarea" id="not-peek-md" rows="5" placeholder="Markdown notes, equations, [[WikiLinks]]…">${escapeHtml(peekRow.notesMd)}</textarea>
        <div style="padding:8px 10px;border-radius:6px;background:color-mix(in srgb,var(--q-verylight) 65%,var(--q-surface));border:1px solid color-mix(in srgb,var(--q-veryverydark) 16%,transparent);font-size:12px;">
          ${renderedMemo}
        </div>
      </div>
    </aside>`;
  }
  return peekDrawerHtml;
}
