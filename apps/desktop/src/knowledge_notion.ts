// Notion-style research databases: table, kanban, calendar, gantt, gallery and list views.
import {
  applyDbFiltersAndSorts,
  computeColumnAggregation,
  evaluateDbFormula,
  exportDbToCsv,
  exportDbToMarkdownTable,
  parseRfc4180Csv,
} from './knowledge_db_engine';
import { renderObsidianMarkdownToHtml } from './knowledge_markdown';
import { saveSuiteState } from './knowledge_state';
import type {
  DbAggregationKind,
  DbCellValue,
  DbFilterOperator,
  DbPropertyDef,
  DbPropertyType,
  DbRowRecord,
  KnowledgeSuiteCtx,
  NotionViewKind,
  PersistedKnowledgeSuitesState,
  ResearchDatabase,
  VaultNote,
} from './knowledge_types';
import {
  currentMonthIso,
  escapeHtml,
  offsetIsoDate,
  todayIsoDate,
  triggerTextDownload,
  uid,
} from './knowledge_util';
import { markHorizontalOverflow } from './scroll_cue';

// --- Notion Sub-Suite Renderer ---

export function renderNotionSubSuite(
  host: HTMLElement,
  state: PersistedKnowledgeSuitesState,
  ctx: KnowledgeSuiteCtx,
  rerender: () => void
): void {
  const notState = state.notion;
  const db =
    notState.databases.find((d) => d.id === notState.activeDbId) ?? notState.databases[0];
  notState.activeDbId = db.id;

  const visibleRows = applyDbFiltersAndSorts(db);
  const peekRow = notState.peekRowId
    ? db.rows.find((r) => r.id === notState.peekRowId) ?? null
    : null;

  const createBlankRow = (presetCells?: Record<string, DbCellValue>): DbRowRecord => {
    const cells: Record<string, DbCellValue> = { title: 'New Research Entry' };
    for (const p of db.properties) {
      if (p.id === 'title' || p.type === 'formula') continue;
      if (p.type === 'status' || p.type === 'priority' || p.type === 'select') {
        cells[p.id] = p.options?.[0] ?? '';
      } else if (p.type === 'checkbox') {
        cells[p.id] = false;
      } else if (p.type === 'rating') {
        cells[p.id] = 3;
      } else if (p.type === 'number') {
        cells[p.id] = 0;
      } else if (p.type === 'date') {
        cells[p.id] = todayIsoDate();
      } else if (p.type === 'tags') {
        cells[p.id] = [];
      } else {
        cells[p.id] = '';
      }
    }
    if (presetCells) Object.assign(cells, presetCells);
    return {
      id: uid('dbrow'),
      cells,
      notesMd: '',
      checklist: [],
      createdAt: new Date().toISOString(),
    };
  };

  // Render inline cell editor HTML for Table Grid
  const renderTableCellHtml = (row: DbRowRecord, prop: DbPropertyDef): string => {
    const val = row.cells[prop.id];
    const rid = escapeHtml(row.id);
    const pid = escapeHtml(prop.id);
    const aria = `aria-label="${escapeHtml(prop.name)}"`;

    if (prop.type === 'title') {
      return `<div style="display:flex;align-items:center;gap:5px;min-width:210px;">
        <input class="fks-input" data-db-cell="${rid}::${pid}" ${aria} value="${escapeHtml(String(val ?? ''))}" title="${escapeHtml(String(val ?? ''))}" style="flex:1;min-width:0;font-weight:600;border-color:transparent;background:transparent;text-overflow:ellipsis;" />
        <button class="fks-btn fks-btn-xs" data-db-peek="${rid}" title="Open Side-Peek Page" style="flex:0 0 auto;">◧ Peek</button>
      </div>`;
    }
    if (prop.type === 'status' || prop.type === 'priority' || prop.type === 'select') {
      const opts = prop.options || [];
      const current = String(val ?? '');
      return `<select class="fks-select" data-db-cell="${rid}::${pid}" ${aria} style="min-width:115px;">
        <option value="">—</option>
        ${opts.map((o) => `<option value="${escapeHtml(o)}" ${o === current ? 'selected' : ''}>${escapeHtml(o)}</option>`).join('')}
      </select>`;
    }
    if (prop.type === 'date') {
      return `<input type="date" class="fks-input" data-db-cell="${rid}::${pid}" ${aria} value="${escapeHtml(String(val ?? '').slice(0, 10))}" style="width:128px;" />`;
    }
    if (prop.type === 'number') {
      return `<input type="number" step="any" class="fks-input" data-db-cell="${rid}::${pid}" ${aria} value="${escapeHtml(String(val ?? 0))}" style="width:86px;" />`;
    }
    if (prop.type === 'checkbox') {
      return `<div style="text-align:center;"><input type="checkbox" data-db-cell="${rid}::${pid}" ${aria} ${val === true ? 'checked' : ''} style="cursor:pointer;width:15px;height:15px;" /></div>`;
    }
    if (prop.type === 'rating') {
      const stars = Math.max(0, Math.min(5, Number(val) || 0));
      return `<div style="white-space:nowrap;">${[1, 2, 3, 4, 5]
        .map(
          (n) =>
            `<span data-db-star="${rid}::${pid}::${n}" style="cursor:pointer;font-size:14px;color:${n <= stars ? 'var(--q-star)' : 'var(--q-muted)'};">★</span>`
        )
        .join('')}</div>`;
    }
    if (prop.type === 'paper_relation') {
      const docId = String(val ?? '');
      const matched = ctx.docs.find((d) => d.id === docId);
      return `<div style="display:flex;align-items:center;gap:4px;min-width:150px;">
        <select class="fks-select" data-db-cell="${rid}::${pid}" style="max-width:135px;">
          <option value="">Link @Paper…</option>
          ${ctx.docs.map((d) => `<option value="${escapeHtml(d.id)}" ${d.id === docId ? 'selected' : ''}>@${escapeHtml(d.citekey || d.id.slice(0, 8))} — ${escapeHtml(d.title.slice(0, 26))}</option>`).join('')}
        </select>
        ${matched ? `<button class="fks-btn fks-btn-xs fks-btn-primary" data-fks-open-doc="${escapeHtml(matched.id)}" title="Open Linked Paper PDF">↗</button>` : ''}
      </div>`;
    }
    if (prop.type === 'formula') {
      const f = evaluateDbFormula(db, row, prop);
      const toneCls =
        f.tone === 'danger'
          ? 'fks-badge-danger'
          : f.tone === 'warn'
            ? 'fks-badge-warn'
            : f.tone === 'ok'
              ? 'fks-badge-ok'
              : '';
      return `<span class="fks-badge ${toneCls}" title="Formula: ${escapeHtml(prop.formulaExpr || '')}">ƒ ${escapeHtml(f.display)}</span>`;
    }
    if (prop.type === 'tags') {
      const arr = Array.isArray(val) ? val : String(val ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      return `<input class="fks-input" data-db-tags="${rid}::${pid}" ${aria} value="${escapeHtml(arr.join(', '))}" placeholder="tag1, tag2" style="min-width:120px;" />`;
    }
    return `<span>${escapeHtml(String(val ?? ''))}</span>`;
  };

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
            ${db.properties.map((p) => `<th>${escapeHtml(p.name)} <span style="font-weight:400;font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--q-muted);">(${p.type})</span></th>`).join('')}
            <th style="width:42px;"></th>
          </tr>
        </thead>
        <tbody>
          ${
            visibleRows.length === 0
              ? `<tr><td colspan="${db.properties.length + 1}" style="color:var(--q-muted);text-align:center;padding:18px;">No rows match active filters. Click <b>+ New Row</b> to add one.</td></tr>`
              : visibleRows
                  .map(
                    (r) => `<tr>
                      ${db.properties.map((p) => `<td>${renderTableCellHtml(r, p)}</td>`).join('')}
                      <td><button class="fks-btn fks-btn-xs" data-db-del-row="${escapeHtml(r.id)}" title="Delete Row">×</button></td>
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
          return `<div class="fks-kanban-col" data-kanban-drop-col="${escapeHtml(colVal)}">
            <div style="display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:12px;">
              <span>${escapeHtml(colVal)}</span>
              <span class="fks-badge" title="Work-In-Progress Count">WIP ${cards.length}</span>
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
                      ${colIdx > 0 ? `<button class="fks-btn fks-btn-xs" data-kanban-move="${escapeHtml(r.id)}::${escapeHtml(columns[colIdx - 1])}" title="Move Left">←</button>` : ''}
                      ${colIdx < columns.length - 1 ? `<button class="fks-btn fks-btn-xs" data-kanban-move="${escapeHtml(r.id)}::${escapeHtml(columns[colIdx + 1])}" title="Move Right">→</button>` : ''}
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
          <button class="fks-btn fks-btn-xs" data-cal-add-date="${iso}" title="Add Entry on ${iso}">+</button>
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
                <button class="fks-btn fks-btn-xs" data-peek-del-chk="${escapeHtml(item.id)}">×</button>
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
                <button class="fks-btn fks-btn-xs" data-frule-del="${escapeHtml(f.id)}">×</button>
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
                <button class="fks-btn fks-btn-xs" data-srule-del="${escapeHtml(s.id)}">×</button>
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

  // --- Wire Notion Event Handlers ---

  host.querySelectorAll<HTMLElement>('[data-not-select-db]').forEach((el) => {
    el.addEventListener('click', () => {
      notState.activeDbId = el.dataset.notSelectDb || db.id;
      notState.peekRowId = null;
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelector('#not-new-db')?.addEventListener('click', () => {
    const name = window.prompt('New Custom Research Database Name:', 'Dataset & Replication Registry');
    if (!name?.trim()) return;
    const customDb: ResearchDatabase = {
      id: uid('customdb'),
      name: name.trim(),
      icon: '🗂️',
      description: 'Custom relational research database with typed schema, formulas, and 6 synchronized views.',
      properties: [
        { id: 'title', name: 'Title', type: 'title', aggregation: 'count' },
        { id: 'status', name: 'Status', type: 'status', options: ['Backlog', 'In Progress', 'Review', 'Done'], aggregation: 'none' },
        { id: 'priority', name: 'Priority', type: 'priority', options: ['Critical', 'High', 'Medium', 'Low'], aggregation: 'none' },
        { id: 'start_date', name: 'Start Date', type: 'date', aggregation: 'min' },
        { id: 'deadline', name: 'Deadline', type: 'date', aggregation: 'min' },
        { id: 'score', name: 'Score', type: 'number', aggregation: 'avg' },
        { id: 'verified', name: 'Verified', type: 'checkbox', aggregation: 'percent_done' },
        { id: 'rating', name: 'Rating', type: 'rating', aggregation: 'avg' },
        { id: 'paper_rel', name: 'Linked @Paper', type: 'paper_relation', aggregation: 'none' },
        { id: 'days_left', name: 'Days Left', type: 'formula', formulaExpr: 'daysUntil(Deadline)', aggregation: 'min' },
      ],
      rows: [
        {
          id: uid('dbrow'),
          cells: {
            title: 'Initial Scholarly Milestone',
            status: 'In Progress',
            priority: 'High',
            start_date: todayIsoDate(),
            deadline: offsetIsoDate(14),
            score: 90,
            verified: false,
            rating: 4,
            paper_rel: '',
          },
          notesMd: 'Created in custom relational database.',
          checklist: [{ id: uid('chk'), text: 'Define evaluation criteria', done: false }],
          createdAt: new Date().toISOString(),
        },
      ],
      activeView: 'table',
      groupByPropId: 'status',
      calendarDatePropId: 'deadline',
      ganttStartPropId: 'start_date',
      ganttEndPropId: 'deadline',
      ganttScale: 'months',
      calendarMonthIso: currentMonthIso(),
      filterCombine: 'and',
      filters: [],
      sorts: [],
      searchQuery: '',
    };
    notState.databases.push(customDb);
    notState.activeDbId = customDb.id;
    saveSuiteState(state);
    ctx.onToast(`Created database "${customDb.name}"`);
    rerender();
  });

  // View switcher & GroupBy
  host.querySelectorAll<HTMLElement>('[data-not-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      db.activeView = btn.dataset.notView as NotionViewKind;
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelector<HTMLSelectElement>('#not-groupby-select')?.addEventListener('change', (ev) => {
    db.groupByPropId = (ev.target as HTMLSelectElement).value;
    saveSuiteState(state);
    rerender();
  });

  // Search, Filters & Sorts
  const dbSearch = host.querySelector<HTMLInputElement>('#not-db-search');
  dbSearch?.addEventListener('input', () => {
    db.searchQuery = dbSearch.value;
    saveSuiteState(state);
    const pos = dbSearch.selectionStart ?? dbSearch.value.length;
    rerender();
    const next = host.querySelector<HTMLInputElement>('#not-db-search');
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  });

  host.querySelector('#not-add-filter')?.addEventListener('click', () => {
    db.filters.push({
      id: uid('frule'),
      propId: db.properties[0]?.id || 'title',
      op: 'contains',
      value: '',
    });
    saveSuiteState(state);
    rerender();
  });

  host.querySelector<HTMLSelectElement>('#not-filter-combine')?.addEventListener('change', (ev) => {
    db.filterCombine = (ev.target as HTMLSelectElement).value as 'and' | 'or';
    saveSuiteState(state);
    rerender();
  });

  host.querySelectorAll<HTMLSelectElement>('[data-frule-prop]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const rule = db.filters.find((r) => r.id === sel.dataset.fruleProp);
      if (rule) {
        rule.propId = sel.value;
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLSelectElement>('[data-frule-op]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const rule = db.filters.find((r) => r.id === sel.dataset.fruleOp);
      if (rule) {
        rule.op = sel.value as DbFilterOperator;
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLInputElement>('[data-frule-val]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const rule = db.filters.find((r) => r.id === inp.dataset.fruleVal);
      if (rule) {
        rule.value = inp.value;
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-frule-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      db.filters = db.filters.filter((r) => r.id !== btn.dataset.fruleDel);
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelector('#not-add-sort')?.addEventListener('click', () => {
    db.sorts.push({
      id: uid('srule'),
      propId: db.properties[0]?.id || 'title',
      dir: 'asc',
    });
    saveSuiteState(state);
    rerender();
  });

  host.querySelectorAll<HTMLSelectElement>('[data-srule-prop]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const s = db.sorts.find((r) => r.id === sel.dataset.sruleProp);
      if (s) {
        s.propId = sel.value;
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLSelectElement>('[data-srule-dir]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const s = db.sorts.find((r) => r.id === sel.dataset.sruleDir);
      if (s) {
        s.dir = sel.value as 'asc' | 'desc';
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-srule-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      db.sorts = db.sorts.filter((r) => r.id !== btn.dataset.sruleDel);
      saveSuiteState(state);
      rerender();
    });
  });

  // Add Row & Delete Row
  const addNewRowAndPeek = (preset?: Record<string, DbCellValue>) => {
    const row = createBlankRow(preset);
    db.rows.unshift(row);
    notState.peekRowId = row.id;
    saveSuiteState(state);
    rerender();
  };

  host.querySelector('#not-quick-new-row')?.addEventListener('click', () => addNewRowAndPeek());
  host.querySelector('#not-table-add-row')?.addEventListener('click', () => addNewRowAndPeek());

  host.querySelectorAll<HTMLElement>('[data-db-del-row]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rid = btn.dataset.dbDelRow;
      db.rows = db.rows.filter((r) => r.id !== rid);
      if (notState.peekRowId === rid) notState.peekRowId = null;
      saveSuiteState(state);
      rerender();
    });
  });

  // Inline Cell Editing (Table & Side-Peek)
  host.querySelectorAll<HTMLElement>('[data-db-cell]').forEach((el) => {
    el.addEventListener('change', () => {
      const [rid, pid] = (el.dataset.dbCell || '').split('::');
      const row = db.rows.find((r) => r.id === rid);
      const prop = db.properties.find((p) => p.id === pid);
      if (!row || !prop) return;
      if (prop.type === 'checkbox') {
        row.cells[pid] = (el as HTMLInputElement).checked;
      } else if (prop.type === 'number') {
        row.cells[pid] = parseFloat((el as HTMLInputElement).value) || 0;
      } else {
        row.cells[pid] = (el as HTMLInputElement | HTMLSelectElement).value;
      }
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelectorAll<HTMLInputElement>('[data-db-tags]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const [rid, pid] = (inp.dataset.dbTags || '').split('::');
      const row = db.rows.find((r) => r.id === rid);
      if (!row) return;
      row.cells[pid] = inp.value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelectorAll<HTMLElement>('[data-db-star]').forEach((star) => {
    star.addEventListener('click', () => {
      const [rid, pid, nStr] = (star.dataset.dbStar || '').split('::');
      const row = db.rows.find((r) => r.id === rid);
      if (!row) return;
      row.cells[pid] = parseInt(nStr, 10) || 0;
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelectorAll<HTMLSelectElement>('[data-db-agg]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const prop = db.properties.find((p) => p.id === sel.dataset.dbAgg);
      if (prop) {
        prop.aggregation = sel.value as DbAggregationKind;
        saveSuiteState(state);
        rerender();
      }
    });
  });

  // Kanban Drag-and-Drop + 1-Click Move + Column Quick-Add
  let draggedKanbanRowId: string | null = null;
  host.querySelectorAll<HTMLElement>('[data-kanban-drag-row]').forEach((card) => {
    card.addEventListener('dragstart', (ev) => {
      draggedKanbanRowId = card.dataset.kanbanDragRow || null;
      ev.dataTransfer?.setData('text/plain', draggedKanbanRowId || '');
    });
  });

  const activeGroupProp =
    db.properties.find((p) => p.id === db.groupByPropId) ??
    db.properties.find((p) => p.type === 'status' || p.type === 'priority' || p.type === 'select');

  host.querySelectorAll<HTMLElement>('[data-kanban-drop-col]').forEach((colEl) => {
    colEl.addEventListener('dragover', (ev) => {
      ev.preventDefault();
    });
    colEl.addEventListener('drop', (ev) => {
      ev.preventDefault();
      const targetColVal = colEl.dataset.kanbanDropCol || '';
      const rid = draggedKanbanRowId || ev.dataTransfer?.getData('text/plain') || '';
      const row = db.rows.find((r) => r.id === rid);
      if (row && activeGroupProp) {
        row.cells[activeGroupProp.id] = targetColVal;
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-kanban-move]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const [rid, nextCol] = (btn.dataset.kanbanMove || '').split('::');
      const row = db.rows.find((r) => r.id === rid);
      if (row && activeGroupProp) {
        row.cells[activeGroupProp.id] = nextCol;
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-kanban-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const colVal = btn.dataset.kanbanAdd || '';
      const preset: Record<string, DbCellValue> = {};
      if (activeGroupProp) preset[activeGroupProp.id] = colVal;
      addNewRowAndPeek(preset);
    });
  });

  // Calendar & Gantt Controls
  host.querySelector('#not-cal-prev')?.addEventListener('click', () => {
    const [y, m] = (db.calendarMonthIso || currentMonthIso()).split('-').map((x) => parseInt(x, 10));
    const d = new Date(y, m - 2, 1);
    db.calendarMonthIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    saveSuiteState(state);
    rerender();
  });
  host.querySelector('#not-cal-today')?.addEventListener('click', () => {
    db.calendarMonthIso = currentMonthIso();
    saveSuiteState(state);
    rerender();
  });
  host.querySelector('#not-cal-next')?.addEventListener('click', () => {
    const [y, m] = (db.calendarMonthIso || currentMonthIso()).split('-').map((x) => parseInt(x, 10));
    const d = new Date(y, m, 1);
    db.calendarMonthIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    saveSuiteState(state);
    rerender();
  });
  host.querySelector<HTMLSelectElement>('#not-cal-prop')?.addEventListener('change', (ev) => {
    db.calendarDatePropId = (ev.target as HTMLSelectElement).value;
    saveSuiteState(state);
    rerender();
  });
  host.querySelectorAll<HTMLElement>('[data-cal-add-date]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const iso = btn.dataset.calAddDate || todayIsoDate();
      const dateProp =
        db.properties.find((p) => p.id === db.calendarDatePropId) ??
        db.properties.find((p) => p.type === 'date');
      const preset: Record<string, DbCellValue> = {};
      if (dateProp) preset[dateProp.id] = iso;
      addNewRowAndPeek(preset);
    });
  });

  host.querySelectorAll<HTMLElement>('[data-gantt-scale]').forEach((btn) => {
    btn.addEventListener('click', () => {
      db.ganttScale = btn.dataset.ganttScale as 'weeks' | 'months' | 'quarter';
      saveSuiteState(state);
      rerender();
    });
  });

  // Side-Peek Drawer Open / Close / Edit
  host.querySelectorAll<HTMLElement>('[data-db-peek]').forEach((el) => {
    el.addEventListener('click', () => {
      notState.peekRowId = el.dataset.dbPeek || null;
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelector('#not-peek-close')?.addEventListener('click', () => {
    notState.peekRowId = null;
    saveSuiteState(state);
    rerender();
  });

  if (peekRow) {
    const peekTitle = host.querySelector<HTMLInputElement>('#not-peek-title');
    peekTitle?.addEventListener('change', () => {
      peekRow.cells.title = peekTitle.value;
      saveSuiteState(state);
      rerender();
    });

    const peekMd = host.querySelector<HTMLTextAreaElement>('#not-peek-md');
    peekMd?.addEventListener('change', () => {
      peekRow.notesMd = peekMd.value;
      saveSuiteState(state);
      rerender();
    });

    host.querySelector('#not-peek-add-chk')?.addEventListener('click', () => {
      const inp = host.querySelector<HTMLInputElement>('#not-peek-new-chk');
      if (inp && inp.value.trim()) {
        peekRow.checklist.push({ id: uid('chk'), text: inp.value.trim(), done: false });
        saveSuiteState(state);
        rerender();
      }
    });

    host.querySelectorAll<HTMLInputElement>('[data-peek-chk]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const item = peekRow.checklist.find((c) => c.id === chk.dataset.peekChk);
        if (item) {
          item.done = chk.checked;
          saveSuiteState(state);
          rerender();
        }
      });
    });

    host.querySelectorAll<HTMLElement>('[data-peek-del-chk]').forEach((btn) => {
      btn.addEventListener('click', () => {
        peekRow.checklist = peekRow.checklist.filter((c) => c.id !== btn.dataset.peekDelChk);
        saveSuiteState(state);
        rerender();
      });
    });

    host.querySelector('#not-peek-to-obsidian')?.addEventListener('click', () => {
      const rowTitle = String(peekRow.cells.title ?? 'Database Record');
      const propsBullets = db.properties
        .map((p) => {
          const val =
            p.type === 'formula'
              ? evaluateDbFormula(db, peekRow, p).display
              : Array.isArray(peekRow.cells[p.id])
                ? (peekRow.cells[p.id] as string[]).join(', ')
                : String(peekRow.cells[p.id] ?? '');
          return `- **${p.name}**: ${val || '—'}`;
        })
        .join('\n');
      const chkMd = peekRow.checklist.map((c) => `- [${c.done ? 'x' : ' '}] ${c.text}`).join('\n');
      const note: VaultNote = {
        id: uid('dbnote'),
        title: `${db.name} — ${rowTitle.slice(0, 42)}`,
        folder: '20 Permanent Zettels',
        pinned: false,
        frontmatter: {
          tags: ['database-record', db.id.replace(/^db-/, '')],
          aliases: [rowTitle],
          status: 'budding',
          citekey: '',
        },
        body: `# ${rowTitle}\n\n> [!note] Promoted from Relational Database: ${db.name}\n${propsBullets}\n\n${chkMd ? `## Action Checklist\n${chkMd}\n\n` : ''}## Research Notes\n${peekRow.notesMd || ''}\n`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      state.obsidian.notes.unshift(note);
      state.obsidian.activeNoteId = note.id;
      state.activeSubSuite = 'obsidian';
      saveSuiteState(state);
      ctx.onToast(`Promoted "${rowTitle}" to Obsidian Vault.`);
      rerender();
    });
  }

  // Open Linked @Paper PDF from any Notion view
  host.querySelectorAll<HTMLElement>('[data-fks-open-doc]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const docId = btn.dataset.fksOpenDoc;
      if (docId) ctx.onOpenDoc(docId);
    });
  });

  // + Add Typed Property Modal
  const openAddPropertyModal = () => {
    const backdrop = document.createElement('div');
    backdrop.className = 'fks-modal-backdrop';
    backdrop.innerHTML = `<div class="fks-modal" style="max-width:460px;">
      <h3 style="margin-top:0;">⚙️ Add Typed Property to "${escapeHtml(db.name)}"</h3>
      <div style="display:flex;flex-direction:column;gap:8px;">
        <label>Property Name<br/><input class="fks-input" id="modal-prop-name" placeholder="e.g. Reviewer Score, ArXiv URL, Days Left" style="width:100%;box-sizing:border-box;" /></label>
        <label>Property Type<br/>
          <select class="fks-select" id="modal-prop-type" style="width:100%;">
            <option value="select">Select (Single Option)</option>
            <option value="status">Status</option>
            <option value="priority">Priority</option>
            <option value="tags">Multi-Tags</option>
            <option value="date">Date</option>
            <option value="number">Number</option>
            <option value="checkbox">Checkbox</option>
            <option value="rating">Star Rating (1..5)</option>
            <option value="paper_relation">@Paper Relation (links to ctx.docs)</option>
            <option value="formula">Formula (daysUntil(...) or math)</option>
          </select>
        </label>
        <label>Select Options (comma-separated, for Select/Status/Priority)<br/>
          <input class="fks-input" id="modal-prop-opts" aria-label="Options, comma separated" value="Option A, Option B, Option C" style="width:100%;box-sizing:border-box;" />
        </label>
        <label>Formula Expression (when Type = Formula)<br/>
          <input class="fks-input" id="modal-prop-formula" aria-label="Formula" value="daysUntil(Deadline)" style="width:100%;box-sizing:border-box;" />
        </label>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
          <button class="fks-btn" id="modal-prop-cancel">Cancel</button>
          <button class="fks-btn fks-btn-primary" id="modal-prop-save">Add Property</button>
        </div>
      </div>
    </div>`;
    document.body.appendChild(backdrop);

    backdrop.querySelector('#modal-prop-cancel')?.addEventListener('click', () => backdrop.remove());
    backdrop.querySelector('#modal-prop-save')?.addEventListener('click', () => {
      const name = (backdrop.querySelector<HTMLInputElement>('#modal-prop-name')?.value || '').trim();
      const type = (backdrop.querySelector<HTMLSelectElement>('#modal-prop-type')?.value || 'select') as DbPropertyType;
      const opts = (backdrop.querySelector<HTMLInputElement>('#modal-prop-opts')?.value || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const formulaExpr = (backdrop.querySelector<HTMLInputElement>('#modal-prop-formula')?.value || '').trim();

      if (!name) return;
      const propId = uid('prop');
      db.properties.push({
        id: propId,
        name,
        type,
        options: ['select', 'status', 'priority'].includes(type) ? opts : undefined,
        formulaExpr: type === 'formula' ? formulaExpr : undefined,
        aggregation: type === 'number' ? 'avg' : type === 'checkbox' ? 'percent_done' : 'none',
      });
      for (const r of db.rows) {
        r.cells[propId] = type === 'checkbox' ? false : type === 'number' || type === 'rating' ? 0 : '';
      }
      saveSuiteState(state);
      backdrop.remove();
      ctx.onToast(`Added ${type} property "${name}"`);
      rerender();
    });
  };

  host.querySelector('#not-open-prop-modal')?.addEventListener('click', openAddPropertyModal);
  host.querySelector('#not-add-prop-btn')?.addEventListener('click', openAddPropertyModal);

  // CSV / Markdown / JSON Export & Import
  host.querySelector('#not-export-csv')?.addEventListener('click', () => {
    const safe = db.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    triggerTextDownload(`${safe}.csv`, exportDbToCsv(db, visibleRows), 'text/csv;charset=utf-8');
    ctx.onToast(`Exported ${visibleRows.length} rows to ${safe}.csv`);
  });

  host.querySelector('#not-export-md')?.addEventListener('click', () => {
    const safe = db.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    triggerTextDownload(`${safe}.md`, exportDbToMarkdownTable(db, visibleRows), 'text/markdown');
    ctx.onToast(`Exported Markdown table ${safe}.md`);
  });

  host.querySelector('#not-export-json')?.addEventListener('click', () => {
    const safe = db.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    triggerTextDownload(`${safe}.json`, JSON.stringify(db, null, 2), 'application/json');
    ctx.onToast(`Exported database JSON ${safe}.json`);
  });

  host.querySelector('#not-import-data')?.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,.json';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      const raw = await file.text();
      if (file.name.toLowerCase().endsWith('.json')) {
        try {
          const parsed = JSON.parse(raw) as Partial<ResearchDatabase> | Record<string, DbCellValue>[];
          if (Array.isArray(parsed)) {
            for (const obj of parsed) {
              db.rows.push(createBlankRow(obj));
            }
            ctx.onToast(`Imported ${parsed.length} JSON rows into "${db.name}".`);
          } else if (parsed.properties && parsed.rows) {
            const importedDb: ResearchDatabase = {
              ...(db as ResearchDatabase),
              ...parsed,
              id: uid('importdb'),
              name: parsed.name || file.name.replace(/\.json$/i, ''),
            };
            notState.databases.push(importedDb);
            notState.activeDbId = importedDb.id;
            ctx.onToast(`Imported database "${importedDb.name}"`);
          }
          saveSuiteState(state);
          rerender();
        } catch {
          ctx.onToast('Failed to parse JSON file.');
        }
        return;
      }

      // CSV Import
      const matrix = parseRfc4180Csv(raw);
      if (matrix.length < 2) {
        ctx.onToast('CSV file requires a header row and at least 1 data row.');
        return;
      }
      const headers = matrix[0].map((h) => h.trim().toLowerCase());
      let added = 0;
      for (let rIdx = 1; rIdx < matrix.length; rIdx++) {
        const vals = matrix[rIdx];
        const preset: Record<string, DbCellValue> = {};
        headers.forEach((h, cIdx) => {
          const prop = db.properties.find(
            (p) => p.name.toLowerCase() === h || p.id.toLowerCase() === h
          );
          if (!prop || prop.type === 'formula') return;
          const cellStr = (vals[cIdx] ?? '').trim();
          if (prop.type === 'number' || prop.type === 'rating') {
            preset[prop.id] = parseFloat(cellStr) || 0;
          } else if (prop.type === 'checkbox') {
            preset[prop.id] = /^(true|1|yes|x)$/i.test(cellStr);
          } else if (prop.type === 'tags') {
            preset[prop.id] = cellStr.split(/[;,]/).map((s) => s.trim()).filter(Boolean);
          } else {
            preset[prop.id] = cellStr;
          }
        });
        db.rows.push(createBlankRow(preset));
        added++;
      }
      saveSuiteState(state);
      ctx.onToast(`Imported ${added} CSV rows into "${db.name}".`);
      rerender();
    });
    input.click();
  });
}
