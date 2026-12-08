// Notion database side-peek page editor, typed property modal and CSV/Markdown/JSON export and import.

import { evaluateDbFormula, exportDbToCsv, exportDbToMarkdownTable, parseRfc4180Csv } from './knowledge_db_engine';
import { saveSuiteState } from './knowledge_state';
import type {
  DbCellValue,
  DbPropertyType,
  DbRowRecord,
  KnowledgeSuiteCtx,
  NotionSuiteState,
  PersistedKnowledgeSuitesState,
  ResearchDatabase,
  VaultNote,
} from './knowledge_types';
import { escapeHtml, triggerTextDownload, uid } from './knowledge_util';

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
    peekTitle?.addEventListener('change', () => {
      if (rowGone()) return;
      peekRow.cells.title = peekTitle.value;
      saveSuiteState(state);
      rerender();
    });

    const peekMd = host.querySelector<HTMLTextAreaElement>('#not-peek-md');
    peekMd?.addEventListener('change', () => {
      if (rowGone()) return;
      peekRow.notesMd = peekMd.value;
      saveSuiteState(state);
      rerender();
    });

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
