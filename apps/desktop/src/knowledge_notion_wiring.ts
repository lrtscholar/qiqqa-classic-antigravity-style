// Notion database wiring: database list, view switcher, filters, sorts, cell editing, kanban and calendar controls.

import { setWipLimit, wipBlockedMessage, wipBlocks, wipLimitFor } from './knowledge_db_wip';
import {
  bindKnowledgeField, commitFieldEdit, openBoardCellEditor, persistSuiteView, stageFieldEdit, type FieldEdit,
} from './knowledge_state';
import type {
  DbAggregationKind,
  DbCellValue,
  DbFilterOperator,
  KnowledgeSuiteCtx,
  NotionSuiteState,
  NotionViewKind,
  PersistedKnowledgeSuitesState,
  ResearchDatabase,
} from './knowledge_types';
import { currentMonthIso, todayIsoDate, uid } from './knowledge_util';
import { buildCustomDatabase } from './knowledge_db_templates';

export function wireNotionDbAndQueryControls({
  ctx,
  db,
  host,
  notState,
  rerender,
  state,
}: {
  ctx: KnowledgeSuiteCtx;
  db: ResearchDatabase;
  host: HTMLElement;
  notState: NotionSuiteState;
  rerender: () => void;
  state: PersistedKnowledgeSuitesState;
}) {
  // --- Wire Notion Event Handlers ---

  host.querySelectorAll<HTMLElement>('[data-not-select-db]').forEach((el) => {
    el.addEventListener('click', async () => {
      notState.activeDbId = el.dataset.notSelectDb || db.id;
      notState.peekRowId = null;
      if (!await persistSuiteView(state)) return;
      rerender();
    });
  });

  host.querySelector('#not-new-db')?.addEventListener('click', async () => {
    const name = window.prompt('New Custom Research Database Name:', 'Dataset & Replication Registry');
    if (!name?.trim()) return;
    const customDb = buildCustomDatabase(name);
    notState.peekRowId = null;
    notState.databases.push(customDb);
    notState.activeDbId = customDb.id;
    if (!await persistSuiteView(state)) return;
    ctx.onToast(`Created database "${customDb.name}"`);
    rerender();
  });

  // View switcher & GroupBy
  host.querySelectorAll<HTMLElement>('[data-not-view]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      db.activeView = btn.dataset.notView as NotionViewKind;
      if (!await persistSuiteView(state)) return;
      rerender();
    });
  });

  host.querySelector<HTMLSelectElement>('#not-groupby-select')?.addEventListener('change', async (ev) => {
    db.groupByPropId = (ev.target as HTMLSelectElement).value;
    if (!await persistSuiteView(state)) return;
    rerender();
  });

  // Search, Filters & Sorts
  const dbSearch = host.querySelector<HTMLInputElement>('#not-db-search');
  dbSearch?.addEventListener('input', async () => {
    db.searchQuery = dbSearch.value;
    if (!await persistSuiteView(state)) return;
    const pos = dbSearch.selectionStart ?? dbSearch.value.length;
    rerender();
    const next = host.querySelector<HTMLInputElement>('#not-db-search');
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  });

  host.querySelector('#not-add-filter')?.addEventListener('click', async () => {
    db.filters.push({
      id: uid('frule'),
      propId: db.properties[0]?.id || 'title',
      op: 'contains',
      value: '',
    });
    if (!await persistSuiteView(state)) return;
    rerender();
  });

  host.querySelector<HTMLSelectElement>('#not-filter-combine')?.addEventListener('change', async (ev) => {
    db.filterCombine = (ev.target as HTMLSelectElement).value as 'and' | 'or';
    if (!await persistSuiteView(state)) return;
    rerender();
  });

  host.querySelectorAll<HTMLSelectElement>('[data-frule-prop]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const rule = db.filters.find((r) => r.id === sel.dataset.fruleProp);
      if (rule) {
        rule.propId = sel.value;
        if (!await persistSuiteView(state)) return;
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLSelectElement>('[data-frule-op]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const rule = db.filters.find((r) => r.id === sel.dataset.fruleOp);
      if (rule) {
        rule.op = sel.value as DbFilterOperator;
        if (!await persistSuiteView(state)) return;
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLInputElement>('[data-frule-val]').forEach((inp) => {
    inp.addEventListener('change', async () => {
      const rule = db.filters.find((r) => r.id === inp.dataset.fruleVal);
      if (rule) {
        rule.value = inp.value;
        if (!await persistSuiteView(state)) return;
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-frule-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      db.filters = db.filters.filter((r) => r.id !== btn.dataset.fruleDel);
      if (!await persistSuiteView(state)) return;
      rerender();
    });
  });

  host.querySelector('#not-add-sort')?.addEventListener('click', async () => {
    db.sorts.push({
      id: uid('srule'),
      propId: db.properties[0]?.id || 'title',
      dir: 'asc',
    });
    if (!await persistSuiteView(state)) return;
    rerender();
  });

  host.querySelectorAll<HTMLSelectElement>('[data-srule-prop]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const s = db.sorts.find((r) => r.id === sel.dataset.sruleProp);
      if (s) {
        s.propId = sel.value;
        if (!await persistSuiteView(state)) return;
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLSelectElement>('[data-srule-dir]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const s = db.sorts.find((r) => r.id === sel.dataset.sruleDir);
      if (s) {
        s.dir = sel.value as 'asc' | 'desc';
        if (!await persistSuiteView(state)) return;
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-srule-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      db.sorts = db.sorts.filter((r) => r.id !== btn.dataset.sruleDel);
      if (!await persistSuiteView(state)) return;
      rerender();
    });
  });
}

export function wireNotionCellEditors({
  db,
  host,
  onToast,
  rerender,
  state,
}: {
  db: ResearchDatabase;
  host: HTMLElement;
  onToast?: (msg: string) => void;
  rerender: () => void;
  state: PersistedKnowledgeSuitesState;
}) {
  // Table and Side-Peek may display two different versions of the same
  // cell. Bind each control to its own rendered value, never a live row.
  const rows = new Map(db.rows.map((row) => [row.id, row]));
  const open = (rowId: string, property: string) => {
    const row = rows.get(rowId);
    if (row) return openBoardCellEditor(db, row, property);
  };
  host.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-db-cell], [data-db-tags]').forEach((input) => {
    const [rowId, property] = (input.dataset.dbCell ?? input.dataset.dbTags ?? '').split('::');
    if (property === 'title' && input instanceof HTMLInputElement) {
      bindKnowledgeField(input, db.id, rowId, 'title');
      return;
    }
    const view = open(rowId, property);
    if (!view) return;
    const checkbox = input instanceof HTMLInputElement && input.type === 'checkbox' ? input : null;
    if (view.draft !== undefined) {
      if (checkbox) checkbox.checked = view.draft === 'true';
      else input.value = view.draft;
    }
    const read = () => checkbox ? String(checkbox.checked) : input.value;
    let draft: FieldEdit | undefined;
    input.addEventListener('input', () => {
      draft = stageFieldEdit(view.editor, read());
    });
    const save = () => {
      const text = read();
      const edit = draft?.text === text ? draft : stageFieldEdit(view.editor, text);
      draft = undefined;
      void commitFieldEdit(edit).then(() => {
        if (edit.blocked) onToast?.(edit.blocked);
      });
    };
    input.addEventListener('change', save);
    // A browser may omit change after typing and restoring the original value.
    input.addEventListener('blur', () => { if (draft) save(); });
  });

  const ratings = new Map<string, NonNullable<ReturnType<typeof open>>>();
  const groups = [...host.querySelectorAll<HTMLElement>('[data-rating-row]')];
  groups.forEach((group) => {
    const { ratingRow: rowId, ratingProp: property } = group.dataset;
    if (!rowId || !property) return;
    const key = JSON.stringify([rowId, property]);
    const view = ratings.get(key) ?? open(rowId, property);
    if (!view) return;
    ratings.set(key, view);
    group.querySelectorAll<HTMLInputElement>('[data-db-star]').forEach((star) => {
      if (view.draft !== undefined) star.checked = star.value === view.draft;
      star.addEventListener('change', () => {
        if (!star.checked) return;
        for (const other of groups) {
          if (other !== group && other.dataset.ratingRow === rowId && other.dataset.ratingProp === property) {
            other.querySelectorAll<HTMLInputElement>('[data-db-star]').forEach((item) => item.checked = item.value === star.value);
          }
        }
        void commitFieldEdit(stageFieldEdit(view.editor, star.value));
      });
    });
  });

  host.querySelectorAll<HTMLSelectElement>('[data-db-agg]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const prop = db.properties.find((p) => p.id === sel.dataset.dbAgg);
      if (prop) {
        prop.aggregation = sel.value as DbAggregationKind;
        if (!await persistSuiteView(state)) return;
        rerender();
      }
    });
  });
}

export function wireNotionKanbanAndCalendar({
  addNewRowAndPeek,
  db,
  host,
  onToast,
  rerender,
  state,
}: {
  addNewRowAndPeek: (preset?: Record<string, DbCellValue> | undefined) => void;
  onToast: (msg: string) => void;
  db: ResearchDatabase;
  host: HTMLElement;
  rerender: () => void;
  state: PersistedKnowledgeSuitesState;
}) {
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

  const wipAllows = (column: string, rowId?: string): boolean => {
    if (!activeGroupProp) return true;
    const w = wipBlocks(db, activeGroupProp.id, column, rowId);
    if (w.blocked && w.limit !== undefined) {
      onToast(wipBlockedMessage(column, w.limit));
      return false;
    }
    return true;
  };

  host.querySelectorAll<HTMLElement>('[data-kanban-wip]').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      if (!activeGroupProp) return;
      const column = btn.dataset.kanbanWip || '';
      const cur = wipLimitFor(db, activeGroupProp.id, column);
      const answer = window.prompt(`WIP limit for "${column}" (a whole number; leave empty for no limit):`, cur ? String(cur) : '');
      if (answer === null) return;
      const n = parseInt(answer.trim(), 10);
      if (answer.trim() && (!Number.isFinite(n) || n < 1)) {
        onToast('A WIP limit is a whole number of 1 or more.');
        return;
      }
      setWipLimit(db, activeGroupProp.id, column, answer.trim() ? n : null);
      if (!await persistSuiteView(state)) return;
      rerender();
    });
  });

  host.querySelectorAll<HTMLElement>('[data-kanban-drop-col]').forEach((colEl) => {
    colEl.addEventListener('dragover', (ev) => {
      ev.preventDefault();
    });
    colEl.addEventListener('drop', async (ev) => {
      ev.preventDefault();
      const targetColVal = colEl.dataset.kanbanDropCol || '';
      const rid = draggedKanbanRowId || ev.dataTransfer?.getData('text/plain') || '';
      const row = db.rows.find((r) => r.id === rid);
      if (row && activeGroupProp) {
        if (!wipAllows(targetColVal, row.id)) return;
        row.cells[activeGroupProp.id] = targetColVal;
        if (!await persistSuiteView(state)) return;
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-kanban-move]').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const [rid, nextCol] = (btn.dataset.kanbanMove || '').split('::');
      const row = db.rows.find((r) => r.id === rid);
      if (row && activeGroupProp) {
        if (!wipAllows(nextCol, row.id)) return;
        row.cells[activeGroupProp.id] = nextCol;
        if (!await persistSuiteView(state)) return;
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-kanban-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const colVal = btn.dataset.kanbanAdd || '';
      if (!wipAllows(colVal)) return;
      const preset: Record<string, DbCellValue> = {};
      if (activeGroupProp) preset[activeGroupProp.id] = colVal;
      addNewRowAndPeek(preset);
    });
  });

  // Calendar & Gantt Controls
  host.querySelector('#not-cal-prev')?.addEventListener('click', async () => {
    const [y, m] = (db.calendarMonthIso || currentMonthIso()).split('-').map((x) => parseInt(x, 10));
    const d = new Date(y, m - 2, 1);
    db.calendarMonthIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (!await persistSuiteView(state)) return;
    rerender();
  });
  host.querySelector('#not-cal-today')?.addEventListener('click', async () => {
    db.calendarMonthIso = currentMonthIso();
    if (!await persistSuiteView(state)) return;
    rerender();
  });
  host.querySelector('#not-cal-next')?.addEventListener('click', async () => {
    const [y, m] = (db.calendarMonthIso || currentMonthIso()).split('-').map((x) => parseInt(x, 10));
    const d = new Date(y, m, 1);
    db.calendarMonthIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (!await persistSuiteView(state)) return;
    rerender();
  });
  host.querySelector<HTMLSelectElement>('#not-cal-prop')?.addEventListener('change', async (ev) => {
    db.calendarDatePropId = (ev.target as HTMLSelectElement).value;
    if (!await persistSuiteView(state)) return;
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
    btn.addEventListener('click', async () => {
      db.ganttScale = btn.dataset.ganttScale as 'weeks' | 'months' | 'quarter';
      if (!await persistSuiteView(state)) return;
      rerender();
    });
  });
}
