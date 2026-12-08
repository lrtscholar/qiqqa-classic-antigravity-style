// Notion-style research databases: table, kanban, calendar, gantt, gallery and list views.
import { html } from './html_util';
import { applyDbFiltersAndSorts, evaluateDbFormula } from './knowledge_db_engine';
import { saveSuiteState } from './knowledge_state';
import { setRelationUniverse, unlinkDeletedRow } from './knowledge_db_relations';
import { addDatabaseFromTemplate, renderNotionNoDatabases } from './knowledge_notion_empty';
import { renderRelationCellHtml, renderRollupCellHtml, wireNotionRelationsAndProps } from './knowledge_notion_props';
import type {
  DbCellValue,
  DbPropertyDef,
  DbRowRecord,
  KnowledgeSuiteCtx,
  PersistedKnowledgeSuitesState,
} from './knowledge_types';
import { escapeHtml, todayIsoDate, uid } from './knowledge_util';
import { renderNotionViewBodyHtml, renderNotionPeekDrawerHtml } from './knowledge_notion_views';
import { renderNotionFrame } from './knowledge_notion_frame';
import {
  wireNotionDbAndQueryControls,
  wireNotionCellEditors,
  wireNotionKanbanAndCalendar,
} from './knowledge_notion_wiring';
import { wireNotionPeekDrawer, wireNotionPropertyModal, wireNotionExportImport } from './knowledge_notion_peek';

// --- Notion Sub-Suite Renderer ---

export function renderNotionSubSuite(
  host: HTMLElement,
  state: PersistedKnowledgeSuitesState,
  ctx: KnowledgeSuiteCtx,
  rerender: () => void
): void {
  const notState = state.notion;
  if (notState.databases.length === 0) {
    renderNotionNoDatabases(host, state, ctx, rerender);
    return;
  }
  const db =
    notState.databases.find((d) => d.id === notState.activeDbId) ?? notState.databases[0];
  notState.activeDbId = db.id;
  setRelationUniverse(notState.databases);

  const visibleRows = applyDbFiltersAndSorts(db);
  const peekRow = notState.peekRowId
    ? db.rows.find((r) => r.id === notState.peekRowId) ?? null
    : null;

  const createBlankRow = (presetCells?: Record<string, DbCellValue>): DbRowRecord => {
    const cells: Record<string, DbCellValue> = { title: 'New Research Entry' };
    for (const p of db.properties) {
      if (p.id === 'title' || p.type === 'formula' || p.type === 'rollup') continue;
      if (p.type === 'relation') {
        cells[p.id] = [];
        continue;
      }
      if (p.type === 'status' || p.type === 'priority' || p.type === 'select') {
        cells[p.id] = p.options?.[0] ?? '';
      } else if (p.type === 'checkbox') {
        cells[p.id] = false;
      } else if (p.type === 'rating') {
        cells[p.id] = 0;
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
        ${matched ? `<button aria-label="Open Linked Paper PDF" class="fks-btn fks-btn-xs fks-btn-primary" data-fks-open-doc="${escapeHtml(matched.id)}" title="Open Linked Paper PDF">↗</button>` : ''}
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
    if (prop.type === 'text') {
      return html`<input class="fks-input" data-db-cell="${row.id}::${prop.id}" aria-label="${prop.name}" value="${String(val ?? '')}" title="${String(val ?? '')}" style="min-width:120px;" />`.toString();
    }
    if (prop.type === 'relation') return renderRelationCellHtml(row, prop).toString();
    if (prop.type === 'rollup') return renderRollupCellHtml(db, row, prop).toString();
    if (prop.type === 'tags') {
      const arr = Array.isArray(val) ? val : String(val ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      return `<input class="fks-input" data-db-tags="${rid}::${pid}" ${aria} value="${escapeHtml(arr.join(', '))}" placeholder="tag1, tag2" style="min-width:120px;" />`;
    }
    return `<span>${escapeHtml(String(val ?? ''))}</span>`;
  };
  const viewBodyHtml = renderNotionViewBodyHtml({ ctx, db, renderTableCellHtml, visibleRows });
  const peekDrawerHtml = renderNotionPeekDrawerHtml({ ctx, db, peekRow, renderTableCellHtml, state });
  renderNotionFrame({ db, host, notState, peekDrawerHtml, viewBodyHtml });
  wireNotionDbAndQueryControls({ ctx, db, host, notState, rerender, state });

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
      if (rid) unlinkDeletedRow(db.id, rid, notState.databases);
      if (notState.peekRowId === rid) notState.peekRowId = null;
      saveSuiteState(state);
      rerender();
    });
  });
  wireNotionCellEditors({ db, host, onToast: ctx.onToast, rerender, state });
  wireNotionRelationsAndProps({ ctx, db, host, rerender, state });
  host.querySelector<HTMLSelectElement>('#not-new-from-template')?.addEventListener('change', (ev) => {
    if (addDatabaseFromTemplate(state, (ev.target as HTMLSelectElement).value)) {
      ctx.onToast('Created an empty database from the template.');
      rerender();
    }
  });
  wireNotionKanbanAndCalendar({ addNewRowAndPeek, db, host, onToast: ctx.onToast, rerender, state });
  wireNotionPeekDrawer({ ctx, db, host, notState, peekRow, rerender, state });
  wireNotionPropertyModal({ ctx, db, host, rerender, state });
  wireNotionExportImport({ createBlankRow, ctx, db, host, notState, rerender, state, visibleRows });
}
