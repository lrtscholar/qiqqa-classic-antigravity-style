// Notion database property tools: the "Add property" dialog (including relations to other
// databases and rollups over them), the relation cell and its row picker, and the property menu.
import { evaluateRollup } from './knowledge_db_engine';
import { relatedRows, relationIds, relationTargetDb, removeDbProperty, ROLLUP_FNS, rowTitle, setRelationLinks } from './knowledge_db_relations';
import { saveSuiteState } from './knowledge_state';
import type {
  DbPropertyDef,
  DbPropertyType,
  DbRollupFn,
  DbRowRecord,
  KnowledgeSuiteCtx,
  PersistedKnowledgeSuitesState,
  ResearchDatabase,
} from './knowledge_types';
import { escapeHtml } from './knowledge_util';
import { html, setHtml } from './html_util';
import { newId } from './new_id';

const TYPE_LABELS: [DbPropertyType, string][] = [
  ['text', 'Text'],
  ['select', 'Select (one option)'],
  ['status', 'Status'],
  ['priority', 'Priority'],
  ['tags', 'Multi-select tags'],
  ['date', 'Date'],
  ['number', 'Number'],
  ['checkbox', 'Checkbox'],
  ['rating', 'Star rating (1–5)'],
  ['paper_relation', '@Paper (library link)'],
  ['relation', 'Relation to another database'],
  ['rollup', 'Rollup over a relation'],
  ['formula', 'Formula'],
];

/** Table/peek cell for a relation: chips for the linked rows plus an edit button. */
export function renderRelationCellHtml(row: DbRowRecord, prop: DbPropertyDef): string {
  const target = relationTargetDb(prop);
  const linked = relatedRows(prop, row);
  const rid = escapeHtml(row.id);
  const pid = escapeHtml(prop.id);
  const chips = linked
    .map(
      (r) =>
        `<button class="fks-badge fks-rel-chip" data-db-rel-open="${escapeHtml(target?.id ?? '')}::${escapeHtml(r.id)}" title="Open in ${escapeHtml(target?.name ?? '')}">↗ ${escapeHtml(rowTitle(r))}</button>`
    )
    .join('');
  return `<div class="fks-rel-cell">
    ${chips || `<span class="fks-muted">${target ? 'No links' : 'Related database deleted'}</span>`}
    ${target ? `<button class="fks-btn fks-btn-xs" data-db-rel-edit="${rid}::${pid}" aria-label="Edit ${escapeHtml(prop.name)} links" title="Link rows from ${escapeHtml(target.name)}">＋</button>` : ''}
  </div>`;
}

export function renderRollupCellHtml(db: ResearchDatabase, row: DbRowRecord, prop: DbPropertyDef): string {
  const r = evaluateRollup(db, row, prop);
  const fn = ROLLUP_FNS.find((x) => x.fn === (prop.rollupFn ?? 'count'))?.label ?? '';
  return `<span class="fks-badge" title="Rollup: ${escapeHtml(fn)}">∑ ${escapeHtml(r.display)}</span>`;
}

/** Dialog that adds a typed property; relation and rollup show their own settings. */
export function openAddPropertyModal({
  ctx,
  db,
  rerender,
  state,
}: {
  ctx: KnowledgeSuiteCtx;
  db: ResearchDatabase;
  rerender: () => void;
  state: PersistedKnowledgeSuitesState;
}): void {
  const dbs = state.notion.databases;
  const relations = db.properties.filter((p) => p.type === 'relation');
  const backdrop = document.createElement('div');
  backdrop.className = 'fks-modal-backdrop';
  setHtml(
    backdrop,
    html`<div class="fks-modal" style="max-width:480px;" role="dialog" aria-modal="true" aria-labelledby="modal-prop-title">
      <h3 id="modal-prop-title" style="margin-top:0;">Add a property to "${db.name}"</h3>
      <div style="display:flex;flex-direction:column;gap:8px;">
        <label>Name<br /><input class="fks-input" id="modal-prop-name" placeholder="e.g. Reviewer score, Linked runs" style="width:100%;box-sizing:border-box;" /></label>
        <label>Type<br />
          <select class="fks-select" id="modal-prop-type" style="width:100%;">
            ${TYPE_LABELS.map(([t, l]) => html`<option value="${t}">${l}</option>`)}
          </select>
        </label>
        <label data-prop-for="select status priority">Options (comma-separated)<br />
          <input class="fks-input" id="modal-prop-opts" value="" placeholder="To do, Doing, Done" style="width:100%;box-sizing:border-box;" />
        </label>
        <label data-prop-for="formula">Formula (math over other columns, or daysUntil(Date column))<br />
          <input class="fks-input" id="modal-prop-formula" value="" placeholder="round(Score * 2, 1)" style="width:100%;box-sizing:border-box;" />
        </label>
        <div data-prop-for="relation" style="display:flex;flex-direction:column;gap:6px;">
          <label>Related database<br />
            <select class="fks-select" id="modal-rel-db" style="width:100%;">
              ${dbs.map((d) => html`<option value="${d.id}">${d.icon} ${d.name}${d.id === db.id ? ' (this database)' : ''}</option>`)}
            </select>
          </label>
          <label class="fks-check-row"><input type="checkbox" id="modal-rel-twoway" checked /> Show on the related database too (two-way)</label>
          <label>Name there<br /><input class="fks-input" id="modal-rel-reverse" value="${db.name}" style="width:100%;box-sizing:border-box;" /></label>
        </div>
        <div data-prop-for="rollup" style="display:flex;flex-direction:column;gap:6px;">
          ${relations.length === 0
            ? html`<p class="fks-muted" style="margin:0;">Add a relation property first; a rollup summarises the rows a relation links to.</p>`
            : html`<label>Relation<br />
                  <select class="fks-select" id="modal-roll-rel" style="width:100%;">
                    ${relations.map((r) => html`<option value="${r.id}">${r.name}</option>`)}
                  </select>
                </label>
                <label>Property to roll up<br /><select class="fks-select" id="modal-roll-target" style="width:100%;"></select></label>
                <label>Calculate<br />
                  <select class="fks-select" id="modal-roll-fn" style="width:100%;">
                    ${ROLLUP_FNS.map((f) => html`<option value="${f.fn}">${f.label}</option>`)}
                  </select>
                </label>`}
        </div>
        <p id="modal-prop-error" class="fks-muted" role="alert" style="margin:0;color:#b91c1c;"></p>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
          <button class="fks-btn" id="modal-prop-cancel">Cancel</button>
          <button class="fks-btn fks-btn-primary" id="modal-prop-save">Add property</button>
        </div>
      </div>
    </div>`
  );
  document.body.appendChild(backdrop);
  const q = <T extends Element>(sel: string) => backdrop.querySelector<T>(sel);
  const typeSel = q<HTMLSelectElement>('#modal-prop-type')!;
  const syncVisible = () => {
    backdrop.querySelectorAll<HTMLElement>('[data-prop-for]').forEach((el) => {
      el.hidden = !(el.dataset.propFor ?? '').split(' ').includes(typeSel.value);
    });
  };
  const fillRollupTargets = () => {
    const rel = relations.find((r) => r.id === q<HTMLSelectElement>('#modal-roll-rel')?.value);
    const target = rel ? relationTargetDb(rel, dbs) : undefined;
    const sel = q<HTMLSelectElement>('#modal-roll-target');
    if (!sel) return;
    setHtml(sel, html`${(target?.properties ?? []).map((p) => html`<option value="${p.id}">${p.name}</option>`)}`);
  };
  typeSel.addEventListener('change', syncVisible);
  q('#modal-roll-rel')?.addEventListener('change', fillRollupTargets);
  syncVisible();
  fillRollupTargets();
  q<HTMLInputElement>('#modal-prop-name')?.focus();

  const close = () => backdrop.remove();
  backdrop.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') close();
  });
  q('#modal-prop-cancel')?.addEventListener('click', close);
  q('#modal-prop-save')?.addEventListener('click', () => {
    const err = q<HTMLElement>('#modal-prop-error')!;
    const name = (q<HTMLInputElement>('#modal-prop-name')?.value || '').trim();
    const type = typeSel.value as DbPropertyType;
    if (!name) {
      err.textContent = 'Give the property a name.';
      return;
    }
    if (db.properties.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      err.textContent = `"${name}" already exists in this database.`;
      return;
    }
    const propId = newId('prop');
    if (type === 'relation') {
      const target = dbs.find((d) => d.id === q<HTMLSelectElement>('#modal-rel-db')?.value);
      if (!target) return;
      const twoWay = q<HTMLInputElement>('#modal-rel-twoway')?.checked && target.id !== db.id;
      const reverseName = (q<HTMLInputElement>('#modal-rel-reverse')?.value || db.name).trim();
      const reverseId = twoWay ? newId('prop') : undefined;
      db.properties.push({ id: propId, name, type, relationDbId: target.id, relationReversePropId: reverseId, aggregation: 'none' });
      if (twoWay && reverseId) {
        let rn = reverseName;
        while (target.properties.some((p) => p.name.toLowerCase() === rn.toLowerCase())) rn = `${rn} (2)`;
        target.properties.push({ id: reverseId, name: rn, type: 'relation', relationDbId: db.id, relationReversePropId: propId, aggregation: 'none' });
      }
      for (const r of db.rows) r.cells[propId] = [];
    } else if (type === 'rollup') {
      const relId = q<HTMLSelectElement>('#modal-roll-rel')?.value;
      if (!relId) {
        err.textContent = 'Add a relation property first.';
        return;
      }
      db.properties.push({
        id: propId,
        name,
        type,
        rollupRelationPropId: relId,
        rollupTargetPropId: q<HTMLSelectElement>('#modal-roll-target')?.value || 'title',
        rollupFn: (q<HTMLSelectElement>('#modal-roll-fn')?.value || 'count') as DbRollupFn,
        aggregation: 'none',
      });
    } else {
      const opts = (q<HTMLInputElement>('#modal-prop-opts')?.value || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (['select', 'status', 'priority'].includes(type) && opts.length === 0) {
        err.textContent = 'List at least one option.';
        return;
      }
      const formulaExpr = (q<HTMLInputElement>('#modal-prop-formula')?.value || '').trim();
      if (type === 'formula' && !formulaExpr) {
        err.textContent = 'Write the formula.';
        return;
      }
      db.properties.push({
        id: propId,
        name,
        type,
        options: ['select', 'status', 'priority'].includes(type) ? opts : undefined,
        formulaExpr: type === 'formula' ? formulaExpr : undefined,
        aggregation: type === 'number' ? 'avg' : type === 'checkbox' ? 'percent_done' : 'none',
      });
      if (type !== 'formula') {
        for (const r of db.rows) r.cells[propId] = type === 'checkbox' ? false : type === 'number' ? 0 : type === 'tags' ? [] : '';
      }
    }
    saveSuiteState(state);
    close();
    ctx.onToast(`Added the ${TYPE_LABELS.find(([t]) => t === type)?.[1] ?? type} property "${name}".`);
    rerender();
  });
}

/** Checklist of the related database's rows; saving mirrors the links on a two-way relation. */
export function openRelationPicker({
  ctx,
  db,
  prop,
  rerender,
  row,
  state,
}: {
  ctx: KnowledgeSuiteCtx;
  db: ResearchDatabase;
  prop: DbPropertyDef;
  rerender: () => void;
  row: DbRowRecord;
  state: PersistedKnowledgeSuitesState;
}): void {
  const dbs = state.notion.databases;
  const target = relationTargetDb(prop, dbs);
  if (!target) return;
  const current = new Set(relationIds(row, prop));
  const backdrop = document.createElement('div');
  backdrop.className = 'fks-modal-backdrop';
  const draw = (query: string) => {
    const ql = query.trim().toLowerCase();
    const rows = target.rows.filter((r) => r.id !== row.id && (!ql || rowTitle(r).toLowerCase().includes(ql)));
    setHtml(
      backdrop.querySelector('#rel-pick-list')!,
      html`${rows.length === 0
        ? html`<p class="fks-muted" style="margin:6px 0;">${target.rows.length === 0 ? `${target.name} has no rows yet.` : 'No rows match.'}</p>`
        : rows.map(
            (r) => html`<label class="fks-check-row"><input type="checkbox" data-rel-pick="${r.id}" ${current.has(r.id) ? 'checked' : ''} /> ${rowTitle(r)}</label>`
          )}`
    );
    backdrop.querySelectorAll<HTMLInputElement>('[data-rel-pick]').forEach((chk) =>
      chk.addEventListener('change', () => {
        if (chk.checked) current.add(chk.dataset.relPick!);
        else current.delete(chk.dataset.relPick!);
      })
    );
  };
  setHtml(
    backdrop,
    html`<div class="fks-modal" style="max-width:440px;" role="dialog" aria-modal="true" aria-labelledby="rel-pick-title">
      <h3 id="rel-pick-title" style="margin-top:0;">${prop.name}: link rows from ${target.icon} ${target.name}</h3>
      <input class="fks-input" id="rel-pick-q" aria-label="Search rows" placeholder="Search rows…" style="width:100%;box-sizing:border-box;" />
      <div id="rel-pick-list" style="max-height:46vh;overflow-y:auto;display:flex;flex-direction:column;gap:4px;margin:8px 0;"></div>
      <div style="display:flex;justify-content:space-between;gap:8px;">
        <button class="fks-btn" id="rel-pick-new">+ New row in ${target.name}</button>
        <span style="display:inline-flex;gap:8px;">
          <button class="fks-btn" id="rel-pick-cancel">Cancel</button>
          <button class="fks-btn fks-btn-primary" id="rel-pick-save">Save links</button>
        </span>
      </div>
    </div>`
  );
  document.body.appendChild(backdrop);
  draw('');
  const qInput = backdrop.querySelector<HTMLInputElement>('#rel-pick-q')!;
  qInput.addEventListener('input', () => draw(qInput.value));
  qInput.focus();
  const close = () => backdrop.remove();
  backdrop.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') close();
  });
  backdrop.querySelector('#rel-pick-cancel')?.addEventListener('click', close);
  backdrop.querySelector('#rel-pick-new')?.addEventListener('click', () => {
    const title = window.prompt(`Title of the new row in ${target.name}:`, qInput.value.trim());
    if (!title?.trim()) return;
    const nr: DbRowRecord = { id: newId('dbrow'), cells: { title: title.trim() }, notesMd: '', checklist: [], createdAt: new Date().toISOString() };
    target.rows.unshift(nr);
    current.add(nr.id);
    draw(qInput.value);
  });
  backdrop.querySelector('#rel-pick-save')?.addEventListener('click', () => {
    setRelationLinks(db, prop, row, Array.from(current), dbs);
    saveSuiteState(state);
    close();
    ctx.onToast(`${rowTitle(row)} now links to ${current.size} row${current.size === 1 ? '' : 's'} in ${target.name}.`);
    rerender();
  });
}

/** Wires relation chips and editors, and the per-column property menu, inside `host`. */
export function wireNotionRelationsAndProps({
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
}): void {
  host.querySelectorAll<HTMLElement>('[data-db-rel-edit]').forEach((btn) =>
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const [rid, pid] = (btn.dataset.dbRelEdit || '').split('::');
      const row = db.rows.find((r) => r.id === rid);
      const prop = db.properties.find((p) => p.id === pid);
      if (row && prop) openRelationPicker({ ctx, db, prop, rerender, row, state });
    })
  );
  host.querySelectorAll<HTMLElement>('[data-db-rel-open]').forEach((btn) =>
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const [dbId, rowId] = (btn.dataset.dbRelOpen || '').split('::');
      if (!state.notion.databases.some((d) => d.id === dbId)) return;
      state.notion.activeDbId = dbId;
      state.notion.peekRowId = rowId;
      saveSuiteState(state);
      rerender();
    })
  );
  host.querySelectorAll<HTMLElement>('[data-db-prop-menu]').forEach((btn) =>
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const prop = db.properties.find((p) => p.id === btn.dataset.dbPropMenu);
      if (!prop || prop.id === 'title') return;
      const answer = window.prompt(
        `Rename "${prop.name}" (type a new name), or type DELETE to remove this property and its values:`,
        prop.name
      );
      if (answer === null) return;
      if (answer.trim().toUpperCase() === 'DELETE') {
        removeDbProperty(db, prop.id, state.notion.databases);
        ctx.onToast(`Removed the property "${prop.name}".`);
      } else if (answer.trim() && answer.trim() !== prop.name) {
        if (db.properties.some((p) => p !== prop && p.name.toLowerCase() === answer.trim().toLowerCase())) {
          ctx.onToast(`"${answer.trim()}" already exists in this database.`);
          return;
        }
        prop.name = answer.trim();
      } else return;
      saveSuiteState(state);
      rerender();
    })
  );
}
