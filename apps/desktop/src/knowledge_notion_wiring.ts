// Notion database wiring: database list, view switcher, filters, sorts, cell editing, kanban and calendar controls.

import { setWipLimit, wipBlockedMessage, wipBlocks, wipLimitFor } from './knowledge_db_wip';
import { bindKnowledgeField, saveSuiteState } from './knowledge_state';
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
import { currentMonthIso, offsetIsoDate, todayIsoDate, uid } from './knowledge_util';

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
  // Inline Cell Editing (Table & Side-Peek)
  host.querySelectorAll<HTMLElement>('[data-db-cell]').forEach((el) => {
    const [rowId, property] = (el.dataset.dbCell || '').split('::');
    if (property === 'title' && el instanceof HTMLInputElement) {
      bindKnowledgeField(el, db.id, rowId, 'title');
      return;
    }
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
        const value = (el as HTMLInputElement | HTMLSelectElement).value;
        // Work-in-progress limits hold in every view (table, peek), not only on the board.
        const wip = wipBlocks(db, pid, value, row.id);
        if (wip.blocked && wip.limit !== undefined && row.cells[pid] !== value) {
          onToast?.(wipBlockedMessage(value, wip.limit));
          rerender();
          return;
        }
        row.cells[pid] = value;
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
    btn.addEventListener('click', (ev) => {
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
      saveSuiteState(state);
      rerender();
    });
  });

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
        if (!wipAllows(targetColVal, row.id)) return;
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
        if (!wipAllows(nextCol, row.id)) return;
        row.cells[activeGroupProp.id] = nextCol;
        saveSuiteState(state);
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
}
