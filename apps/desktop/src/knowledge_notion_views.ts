// Notion database view markup: table, kanban, calendar, gantt, gallery and list bodies, plus the side-peek drawer.

import { computeColumnAggregation, evaluateDbFormula } from './knowledge_db_engine';
import { wipCount, wipLimitFor } from './knowledge_db_wip';
import { memoSources } from './knowledge_memo_sources';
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
    viewBodyHtml = `<div class="is-3ae2b2e fks-table-scroll">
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
                  <div class="is-5db90ce">
                    <select class="is-13bb896 fks-select" data-db-agg="${escapeHtml(p.id)}" aria-label="Summary for ${escapeHtml(p.name)}">
                      ${aggOptions.map((ao) => `<option value="${ao.k}" ${(p.aggregation || 'none') === ao.k ? 'selected' : ''}>${ao.label}</option>`).join('')}
                    </select>
                    ${summary ? `<span class="is-b30ef68">${escapeHtml(summary)}</span>` : ''}
                  </div>
                </td>`;
              })
              .join('')}
            <td></td>
          </tr>
        </tfoot>
      </table>
      <div class="is-17461db">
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
                  <div class="is-d3ec3f0" data-db-peek="${escapeHtml(r.id)}">${escapeHtml(String(r.cells.title ?? 'Untitled'))}</div>
                  <div class="is-1207ac1">
                    ${prioProp && r.cells[prioProp.id] ? `<span class="fks-badge">${escapeHtml(String(r.cells[prioProp.id]))}</span>` : ''}
                    ${fBadge ? `<span class="fks-badge ${fBadge.tone === 'danger' ? 'fks-badge-danger' : fBadge.tone === 'warn' ? 'fks-badge-warn' : 'fks-badge-ok'}">${escapeHtml(fBadge.display)}</span>` : ''}
                    ${r.checklist.length > 0 ? `<span class="is-bffffa7">☑ ${doneChk}/${r.checklist.length}</span>` : ''}
                    ${matchedDoc ? `<button class="fks-btn fks-btn-xs" data-fks-open-doc="${escapeHtml(matchedDoc.id)}">↗ @${escapeHtml(matchedDoc.citekey || matchedDoc.id.slice(0, 6))}</button>` : ''}
                  </div>
                  <div class="is-d0a6d5f">
                    <div class="is-5c61fea">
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
      dayCells += `<div class="is-7ca58a7 fks-cal-cell"></div>`;
    }
    for (let day = 1; day <= totalDays; day++) {
      const iso = `${yr}-${String(mo + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayRows = activeDateProp
        ? visibleRows.filter((r) => String(r.cells[activeDateProp.id] ?? '').slice(0, 10) === iso)
        : [];
      const isToday = iso === todayIsoDate();
      dayCells += `<div class="fks-cal-cell${isToday ? ' is-today' : ''}">
        <div class="is-2a0d861">
          <span>${day} ${isToday ? '· Today' : ''}</span>
          <button aria-label="Add entry on ${escapeHtml(iso)}" class="fks-btn fks-btn-xs" data-cal-add-date="${iso}" title="Add Entry on ${iso}">+</button>
        </div>
        ${dayRows
          .map(
            (r) => `<div data-db-peek="${escapeHtml(r.id)}" class="is-be4a2f6" title="${escapeHtml(String(r.cells.title ?? ''))}">
              ${escapeHtml(String(r.cells.title ?? 'Untitled'))}${statusProp && r.cells[statusProp.id] ? ` · ${escapeHtml(String(r.cells[statusProp.id]))}` : ''}
            </div>`
          )
          .join('')}
      </div>`;
    }

    viewBodyHtml = `<div class="is-6a3e363">
      <div class="is-efbb326">
        <div class="is-25b5288">
          <button class="fks-btn fks-btn-xs" id="not-cal-prev">‹ Prev Month</button>
          <strong>🗓️ ${yr}-${String(mo + 1).padStart(2, '0')}</strong>
          <button class="fks-btn fks-btn-xs" id="not-cal-today">Today</button>
          <button class="fks-btn fks-btn-xs" id="not-cal-next">Next Month ›</button>
        </div>
        <div class="is-cb3c13f">
          <span>Date Property:</span>
          <select class="fks-select" id="not-cal-prop">
            ${dateProps.map((dp) => `<option value="${escapeHtml(dp.id)}" ${dp.id === activeDateProp?.id ? 'selected' : ''}>${escapeHtml(dp.name)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="is-e5867f7">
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

        return `<div class="is-f6074ad">
          <div class="is-b32995c" data-db-peek="${escapeHtml(r.id)}">
            ${escapeHtml(String(r.cells.title ?? 'Untitled'))}
          </div>
          <div class="is-3eed11e">
            <div style="position:absolute;left:${todayPct.toFixed(1)}%;top:0;bottom:0;width:2px;background:#dc2626;z-index:2;" title="Today (${todayIsoDate()})"></div>
            <div data-db-peek="${escapeHtml(r.id)}" style="position:absolute;left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%;top:4px;height:20px;border-radius:5px;background:color-mix(in srgb,var(--q-link) 28%,var(--q-surface));border:1px solid var(--q-link);cursor:pointer;overflow:hidden;display:flex;align-items:center;padding:0 6px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:600;white-space:nowrap;" title="${sIso || '?'} → ${eIso || '?'}">
              <div style="position:absolute;left:0;top:0;bottom:0;width:${chkPct}%;background:color-mix(in srgb,var(--q-link) 25%,transparent);"></div>
              <span class="is-ce1f2eb">${statusProp ? escapeHtml(String(r.cells[statusProp.id] ?? '')) : ''} (${eIso || sIso || 'milestone'})</span>
            </div>
          </div>
        </div>`;
      })
      .join('');

    viewBodyHtml = `<div class="is-6a3e363">
      <div class="is-914f637">
        <div class="is-25b5288">
          <strong>📊 Gantt / Timeline Roadmap</strong>
          <span class="fks-badge fks-badge-danger">┃ Today: ${todayIsoDate()}</span>
          <span class="is-d85a8c0">Window: ${offsetIsoDate(-halfBefore)} → ${offsetIsoDate(spanDays - halfBefore)}</span>
        </div>
        <div class="is-25b5288">
          <button class="fks-btn fks-btn-xs ${db.ganttScale === 'weeks' ? 'fks-btn-primary' : ''}" data-gantt-scale="weeks">4 Weeks</button>
          <button class="fks-btn fks-btn-xs ${db.ganttScale === 'months' ? 'fks-btn-primary' : ''}" data-gantt-scale="months">8 Weeks</button>
          <button class="fks-btn fks-btn-xs ${db.ganttScale === 'quarter' ? 'fks-btn-primary' : ''}" data-gantt-scale="quarter">Quarter (90d)</button>
        </div>
      </div>
      <div class="is-f4a1045">${ganttRowsHtml || '<div class="is-f14a9dc">No timeline rows to display.</div>'}</div>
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
            <div class="is-78abdcf">
              <strong class="is-fcdcd06" data-db-peek="${escapeHtml(r.id)}">${escapeHtml(String(r.cells.title ?? 'Untitled'))}</strong>
              ${ratingProp ? `<span class="is-c09a298">${'★'.repeat(Math.max(0, Math.min(5, Number(r.cells[ratingProp.id]) || 0)))}</span>` : ''}
            </div>
            <div class="is-19c3646">
              ${statusProp && r.cells[statusProp.id] ? `<span class="fks-badge">${escapeHtml(String(r.cells[statusProp.id]))}</span>` : ''}
              ${prioProp && r.cells[prioProp.id] ? `<span class="fks-badge fks-badge-warn">${escapeHtml(String(r.cells[prioProp.id]))}</span>` : ''}
              ${f ? `<span class="fks-badge ${f.tone === 'danger' ? 'fks-badge-danger' : 'fks-badge-ok'}">ƒ ${escapeHtml(f.display)}</span>` : ''}
            </div>
            <div class="is-7615870">
              ${escapeHtml((r.notesMd || 'Click Peek to write structured research notes & checklists.').replace(/[#*`]/g, '').slice(0, 125))}
            </div>
            <div class="is-900e5ce">
              <span class="is-775ec20">Checklist: ${doneCnt}/${r.checklist.length}</span>
              <div class="is-74cac98">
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

    viewBodyHtml = `<div class="is-aee87ec">
      ${groups
        .map((grp) => {
          const items = visibleRows.filter((r) =>
            groupProp ? String(r.cells[groupProp.id] ?? '') === grp : true
          );
          return `<div class="is-bb152fc">
            <div class="is-f00b143">
              <span>▾ ${escapeHtml(grp)} <span class="is-391ef12 fks-badge">${items.length}</span></span>
              <button class="fks-btn fks-btn-xs" data-kanban-add="${escapeHtml(grp)}">+ Add in ${escapeHtml(grp)}</button>
            </div>
            ${
              items.length === 0
                ? `<div class="is-bbff13d">Empty group.</div>`
                : items
                    .map((r) => {
                      const f = formulaProp ? evaluateDbFormula(db, r, formulaProp) : null;
                      return `<div class="is-712739b">
                        <strong class="is-3b6a3a6" data-db-peek="${escapeHtml(r.id)}">${escapeHtml(String(r.cells.title ?? 'Untitled'))}</strong>
                        <div class="is-25b5288">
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
    const source = memoSources(peekRow);
    const unlinked = source && (!ctx.libraryId || ctx.libraryId !== source.citationLibraryId);
    const renderedMemo = renderObsidianMarkdownToHtml(
      peekRow.notesMd || '*Write markdown research memos, equations ($\\alpha$), or `[[WikiLinks]]` below…*',
      state.obsidian.notes,
      unlinked ? [] : ctx.docs,
      0, source?.citationLibraryId,
      { libraryId: ctx.libraryId, note: source },
    );
    peekDrawerHtml = `<aside class="fks-peek-drawer">
      <div class="is-533ebe2">
        <span class="fks-section-title">◧ Row Side-Peek Page</span>
        <div class="is-74cac98">
          <button class="fks-btn fks-btn-xs" id="not-peek-to-obsidian" title="Send Row & Memo to Obsidian Vault">↗ To Vault</button>
          <button class="fks-btn fks-btn-xs" id="not-peek-close">Close ×</button>
        </div>
      </div>
      <input class="is-a1b26d5 fks-input" id="not-peek-title" aria-label="Page title" value="${escapeHtml(String(peekRow.cells.title ?? ''))}" />

      <div class="is-c5105a7">
        ${db.properties
          .filter((p) => p.id !== 'title')
          .map((p) => `<div class="is-47ae40d">${escapeHtml(p.name)}</div><div>${renderTableCellHtml(peekRow, p)}</div>`)
          .join('')}
      </div>

      <div class="is-666e672">
        <div class="fks-section-title"><span>☑ Action Sub-Checklist</span><span>${peekRow.checklist.filter((c) => c.done).length}/${peekRow.checklist.length}</span></div>
        <div class="is-b0aac82">
          ${peekRow.checklist
            .map(
              (item) => `<div class="is-ae4c434">
                <input type="checkbox" data-peek-chk="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.text)}" ${item.done ? 'checked' : ''} />
                <span class="fks-chk-text${item.done ? ' is-done' : ''}">${escapeHtml(item.text)}</span>
                <button class="fks-btn fks-btn-xs" data-peek-del-chk="${escapeHtml(item.id)}" aria-label="Remove checklist item" title="Remove checklist item">×</button>
              </div>`
            )
            .join('')}
          <div class="is-18c18b3">
            <input class="is-97445a8 fks-input" id="not-peek-new-chk" aria-label="New action step" placeholder="Add action step…" />
            <button class="fks-btn fks-btn-xs fks-btn-primary" id="not-peek-add-chk">+ Step</button>
            <button class="fks-btn fks-btn-xs" id="not-peek-discard-chk" aria-label="Discard checklist draft">Discard</button>
          </div>
        </div>
      </div>

      <div class="is-44becf7">
        <div class="fks-section-title"><span>📝 Rich Page Markdown &amp; KaTeX Memo</span></div>
        <textarea class="fks-textarea" id="not-peek-md" rows="5" aria-label="Page memo" placeholder="Markdown notes, equations, [[WikiLinks]]…">${escapeHtml(peekRow.notesMd)}</textarea>
        <div class="is-e770dc0">
          ${unlinked ? 'Source library unverified. Paper links in this memo are inactive.' : ''}
          ${renderedMemo}
        </div>
      </div>
    </aside>`;
  }
  return peekDrawerHtml;
}
