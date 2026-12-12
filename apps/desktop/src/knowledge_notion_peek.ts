// Notion database side-peek page editor, typed property modal and CSV/Markdown/JSON export and import.

import { cellDisplayText, exportDbToCsv, exportDbToMarkdownTable, parseRfc4180Csv } from './knowledge_db_engine';
import { commitSuiteState, saveSuiteState, withKnowledgeWrite } from './knowledge_state';
import { bindKnowledgeText, hasPendingBoardEdit } from './knowledge_text_drafts';
import { memoSources } from './knowledge_memo_sources';
import { openAddPropertyModal } from './knowledge_notion_props';
import type {
  DbCellValue,
  DbRowRecord,
  KnowledgeSuiteCtx,
  NotionSuiteState,
  PersistedKnowledgeSuitesState,
  ResearchDatabase,
  VaultNote,
} from './knowledge_types';
import { triggerTextDownload, uid } from './knowledge_util';

export function wireNotionPeekDrawer({
  ctx,
  db,
  host,
  notState,
  peekRow,
  rerender,
  state,
}: {
  ctx: KnowledgeSuiteCtx;
  db: ResearchDatabase;
  host: HTMLElement;
  notState: NotionSuiteState;
  peekRow: DbRowRecord | null;
  rerender: () => void;
  state: PersistedKnowledgeSuitesState;
}) {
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
    // Home's to-do sync can remove this row while the drawer is open. Saving then would write to a
    // row that is no longer stored, so say so and keep what was typed in the field.
    const rowGone = (): boolean => {
      if (db.rows.includes(peekRow)) return false;
      ctx.onToast('This row was removed by to-do sync; restore it from Home → Removed by sync. Your edit was not saved.');
      return true;
    };
    const peekTitle = host.querySelector<HTMLInputElement>('#not-peek-title');
    if (peekTitle) bindKnowledgeText(peekTitle, state, { dbId: db.id, id: peekRow.id, kind: 'rowTitle' });
    const peekMd = host.querySelector<HTMLTextAreaElement>('#not-peek-md');
    if (peekMd) bindKnowledgeText(peekMd, state, { dbId: db.id, id: peekRow.id, kind: 'memo' });

    host.querySelector('#not-peek-add-chk')?.addEventListener('click', () => {
      if (rowGone()) return;
      const inp = host.querySelector<HTMLInputElement>('#not-peek-new-chk');
      if (inp && inp.value.trim()) {
        peekRow.checklist.push({ id: uid('chk'), text: inp.value.trim(), done: false });
        saveSuiteState(state);
        rerender();
      }
    });

    host.querySelectorAll<HTMLInputElement>('[data-peek-chk]').forEach((chk) => {
      chk.addEventListener('change', () => {
        if (rowGone()) return;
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
        if (rowGone()) return;
        peekRow.checklist = peekRow.checklist.filter((c) => c.id !== btn.dataset.peekDelChk);
        saveSuiteState(state);
        rerender();
      });
    });

    const promote = host.querySelector<HTMLButtonElement>('#not-peek-to-obsidian');
    promote?.addEventListener('click', async () => {
      if (promote.disabled) return;
      promote.disabled = true;
      const saved = await withKnowledgeWrite((fresh) => promoteBoardRow(fresh, db.id, peekRow.id), null);
      promote.disabled = false;
      if (saved === null) {
        ctx.onToast('Note not saved. Check the row and any pending edits, then retry.');
        return;
      }
      ctx.onToast(`Promoted "${saved}" to Obsidian Vault.`);
      if (host.isConnected) rerender();
    });
  }
}

function promoteBoardRow(state: PersistedKnowledgeSuitesState, dbId: string, rowId: string): string | null {
  if (hasPendingBoardEdit(dbId, rowId)) return null;
  const dbs = state.notion.databases.filter((item) => item.id === dbId);
  if (dbs.length !== 1) return null;
  const db = dbs[0];
  const rows = db.rows.filter((item) => item.id === rowId);
  if (rows.length !== 1) return null;
  const peekRow = rows[0];
  const rowTitle = String(peekRow.cells.title ?? 'Database Record');
  const propsBullets = db.properties
    .map((p) => {
      const val = cellDisplayText(db, peekRow, p);
      return `- **${p.name}**: ${val || '—'}`;
    })
    .join('\n');
  const chkMd = peekRow.checklist.map((c) => `- [${c.done ? 'x' : ' '}] ${c.text}`).join('\n');
  const note: VaultNote = {
    id: uid('dbnote'),
    ...memoSources(peekRow),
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
  return commitSuiteState(state) ? rowTitle : null;
}

export function wireNotionPropertyModal({
  ctx,
  db,
  host,
  rerender,
  state,
}: {
  ctx: KnowledgeSuiteCtx;
  db: ResearchDatabase;
  host: HTMLElement;
  rerender: () => void;
  state: PersistedKnowledgeSuitesState;
}) {
  // Open Linked @Paper PDF from any Notion view
  host.querySelectorAll<HTMLElement>('[data-fks-open-doc]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const docId = btn.dataset.fksOpenDoc;
      if (docId) ctx.onOpenDoc(docId);
    });
  });

  // + Add Typed Property dialog (relations and rollups included)
  const openPropModal = () => openAddPropertyModal({ ctx, db, rerender, state });
  host.querySelector('#not-open-prop-modal')?.addEventListener('click', openPropModal);
  host.querySelector('#not-add-prop-btn')?.addEventListener('click', openPropModal);
}

export function wireNotionExportImport({
  createBlankRow,
  ctx,
  db,
  host,
  notState,
  rerender,
  state,
  visibleRows,
}: {
  createBlankRow: (presetCells?: Record<string, DbCellValue> | undefined) => DbRowRecord;
  ctx: KnowledgeSuiteCtx;
  db: ResearchDatabase;
  host: HTMLElement;
  notState: NotionSuiteState;
  rerender: () => void;
  state: PersistedKnowledgeSuitesState;
  visibleRows: DbRowRecord[];
}) {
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
          if (!prop || prop.type === 'formula' || prop.type === 'rollup' || prop.type === 'relation') return;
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
