// Advanced search dialog: a visual condition builder (fields, operators, nested all/any groups),
// a live count, "Search" (applies it to the library) and "Save search" (as a smart collection).

import { html, rawHtml, setHtml, type SafeHtml } from './html_util';
import { openStudioModal } from './ui_modal';
import { ensureStyleSheet } from './style_sheets';
import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import {
  ADV_FIELDS,
  compileToQuery,
  describeGroup,
  fieldDef,
  matchGroup,
  newCondition,
  newGroup,
  normalizeGroup,
  opLabel,
  parseQueryToGroup,
  pruneGroup,
  valueKind,
  type AdvCondition,
  type AdvContext,
  type AdvFieldId,
  type AdvGroup,
  type AdvNode,
  type AdvOp,
} from './adv_search_core';
import { collectionIdsOfDoc, listCollections } from './library_collections';
import { retractionStatus } from './retraction_check';
import { ITEM_TYPES, itemOf, itemTypeLabel } from './csl_item';
import type { SmartLibraryCollection } from './library_pro';

const STYLES = `
.adv-group{border:1px solid var(--q-verydark);border-left:3px solid var(--q-link);padding:6px 8px;margin:6px 0;display:flex;flex-direction:column;gap:6px;}
.adv-group-head,.adv-cond,.adv-actions,.adv-foot{display:flex;gap:6px;align-items:center;flex-wrap:wrap;}
.adv-cond select,.adv-cond input,.adv-group-head select{min-height:24px;}
.adv-cond input[type=text]{flex:1;min-width:140px;}
.adv-summary{font-size:12px;color:var(--q-muted);margin:6px 0;}
.adv-query{font-family:var(--q-mono,monospace);font-size:12px;word-break:break-all;}
.adv-foot{justify-content:space-between;margin-top:8px;}
`;

/** Filter context for the library (collections, notes, retractions, item types). */
export function advancedContext(getExtra: (d: DocRecord) => DocExtraUserMeta, notesCount: (docId: string) => number): AdvContext {
  return {
    getExtra,
    collectionIds: collectionIdsOfDoc,
    notesCount,
    retraction: (doi) => retractionStatus(doi),
    itemType: (d, ex) => itemOf(d, ex).type,
  };
}

/** A predicate for `group`, or null when it has no conditions. */
export function advancedPredicate(group: AdvGroup | undefined, ctx: AdvContext): ((d: DocRecord) => boolean) | null {
  if (!group) return null;
  const g = pruneGroup(group);
  if (g.children.length === 0) return null;
  return (d) => matchGroup(g, d, ctx);
}

/** The builder's starting point for a saved search: its conditions, else its query and facets. */
export function groupForSmartCollection(sc: SmartLibraryCollection): { group: AdvGroup; lost: string[] } {
  const saved = normalizeGroup(sc.advanced);
  if (saved) return { group: saved, lost: [] };
  const lost: string[] = [];
  const parsed = parseQueryToGroup(sc.query || '');
  const group = parsed ?? newGroup('all', []);
  if (!parsed) lost.push(`the search "${sc.query}" (it uses syntax the builder cannot show)`);
  const add = (c: AdvCondition) => group.children.push(c);
  const tags = sc.facets?.tags;
  if (tags?.selected.length) {
    if (tags.selected.length === 1 || tags.op === 'AND') tags.selected.forEach((t) => add({ kind: 'cond', field: 'tag', op: tags.negate ? 'is_not' : 'is', value: t }));
    else if (!tags.negate) group.children.push(newGroup('any', tags.selected.map((t) => ({ kind: 'cond', field: 'tag', op: 'is', value: t }) as AdvCondition)));
    else tags.selected.forEach((t) => add({ kind: 'cond', field: 'tag', op: 'is_not', value: t }));
  }
  const stage = sc.stage ? [sc.stage] : sc.facets?.stage?.selected ?? [];
  if (stage.length === 1) add({ kind: 'cond', field: 'reading_stage', op: sc.facets?.stage?.negate ? 'is_not' : 'is', value: stage[0] });
  else if (stage.length > 1) lost.push('the reading stage filter');
  if (sc.minYear) add({ kind: 'cond', field: 'year', op: 'after', value: String(sc.minYear - 1) });
  if (sc.onlyFavourites) add({ kind: 'cond', field: 'favourite', op: 'is_true', value: '' });
  if (sc.onlyAnnotated) add({ kind: 'cond', field: 'has_annotations', op: 'is_true', value: '' });
  for (const [k, v] of Object.entries(sc.facets ?? {})) {
    if (k !== 'tags' && k !== 'stage' && v.selected.length) lost.push(`the ${k} filter`);
  }
  return { group, lost };
}

interface Choice {
  value: string;
  label: string;
}

export interface AdvancedSearchDialogOpts {
  initial: AdvGroup;
  docs: DocRecord[];
  ctx: AdvContext;
  smartCollections: SmartLibraryCollection[];
  /** Saved search being edited (Save then offers to update it). */
  editingId?: string;
  onSearch: (group: AdvGroup) => void;
  onSave: (name: string, group: AdvGroup, replaceId: string | null) => void;
  onToast: (msg: string) => void;
}

function nodeAt(root: AdvGroup, path: number[]): AdvNode | null {
  let n: AdvNode = root;
  for (const i of path) {
    if (n.kind !== 'group' || !n.children[i]) return null;
    n = n.children[i];
  }
  return n;
}

function parentOf(root: AdvGroup, path: number[]): AdvGroup | null {
  const p = nodeAt(root, path.slice(0, -1));
  return p && p.kind === 'group' ? p : null;
}

export function openAdvancedSearchDialog(opts: AdvancedSearchDialogOpts): void {
  ensureStyleSheet('adv-search', () => STYLES);
  let root: AdvGroup = structuredClone(opts.initial);
  if (root.children.length === 0) root.children.push(newCondition());
  let editingId = opts.editingId ?? null;
  const collections: Choice[] = listCollections().map((c) => ({ value: c.id, label: c.name }));
  const stages: Choice[] = [...new Set(['Unread', 'Skimmed', 'Read', 'Reading', ...opts.docs.map((d) => d.reading_stage?.trim()).filter((s): s is string => Boolean(s))])].map((s) => ({ value: s, label: s }));
  const types: Choice[] = ITEM_TYPES.map((t) => ({ value: t.id, label: t.label }));
  const choicesFor = (f: AdvFieldId): Choice[] => (f === 'collection' ? collections : f === 'reading_stage' ? stages : f === 'item_type' ? types : []);
  const choiceLabel = (f: AdvFieldId, v: string) => choicesFor(f).find((c) => c.value === v)?.label ?? (f === 'item_type' ? itemTypeLabel(v) : v);

  const valueHtml = (c: AdvCondition, path: string): SafeHtml | string => {
    const k = valueKind(c);
    const label = `Value for ${fieldDef(c.field).label}`;
    if (k === 'none') return '';
    if (k === 'choice') {
      const list = choicesFor(c.field);
      if (list.length === 0) return html`<span class="adv-summary">No ${fieldDef(c.field).label.toLowerCase()}s in this library yet.</span>`;
      return html`<select data-adv-value="${path}" aria-label="${label}">
        <option value="">Choose…</option>
        ${list.map((o) => html`<option value="${o.value}" ${o.value === c.value ? 'selected' : ''}>${o.label}</option>`)}
      </select>`;
    }
    const type = k === 'date' ? 'date' : k === 'text' ? 'text' : 'number';
    const ph = k === 'year' ? 'e.g. 2020' : k === 'days' ? 'days' : k === 'number' ? '0 to 5' : '';
    return html`<input type="${type}" data-adv-value="${path}" aria-label="${label}" value="${c.value}" placeholder="${ph}" ${type === 'number' ? rawHtml('min="0"') : ''} />`;
  };

  const condHtml = (c: AdvCondition, path: string): SafeHtml => html`<div class="adv-cond" role="group" aria-label="Condition">
      <select data-adv-field="${path}" aria-label="Field">
        ${ADV_FIELDS.map((f) => html`<option value="${f.id}" ${f.id === c.field ? 'selected' : ''}>${f.label}</option>`)}
      </select>
      <select data-adv-op="${path}" aria-label="Operator">
        ${fieldDef(c.field).ops.map((o) => html`<option value="${o}" ${o === c.op ? 'selected' : ''}>${opLabel(c.field, o)}</option>`)}
      </select>
      ${valueHtml(c, path)}
      <button type="button" class="aug-small-btn" data-adv-remove="${path}" aria-label="Remove this condition">Remove</button>
    </div>`;

  const groupHtml = (g: AdvGroup, path: number[]): SafeHtml => {
    const p = path.join('.');
    return html`<div class="adv-group" role="group" aria-label="${path.length ? 'Condition group' : 'All conditions'}">
      <div class="adv-group-head">
        <span>Match</span>
        <select data-adv-join="${p}" aria-label="Match all or any">
          <option value="all" ${g.join === 'all' ? 'selected' : ''}>all</option>
          <option value="any" ${g.join === 'any' ? 'selected' : ''}>any</option>
        </select>
        <span>of the following</span>
      </div>
      ${g.children.map((c, i) => {
        const sub = [...path, i];
        return c.kind === 'group' ? groupHtml(c, sub) : condHtml(c, sub.join('.'));
      })}
      <div class="adv-actions">
        <button type="button" class="aug-small-btn" data-adv-add="${p}">Add condition</button>
        <button type="button" class="aug-small-btn" data-adv-addgroup="${p}">Add group</button>
        ${path.length ? html`<button type="button" class="aug-small-btn" data-adv-ungroup="${p}">Ungroup conditions</button>
          <button type="button" class="aug-small-btn" data-adv-remove="${p}">Remove group</button>` : ''}
      </div>
    </div>`;
  };

  const pathOf = (s: string | undefined): number[] => (s ? s.split('.').filter(Boolean).map(Number) : []);

  openStudioModal({
    id: 'lc-adv-search',
    title: 'Advanced search',
    width: '820px',
    render: (body, handle) => {
      const editing = editingId ? opts.smartCollections.find((s) => s.id === editingId) : undefined;
      setHtml(
        body,
        html`<div class="adv-foot">
            <label>Saved search
              <select id="adv-load" aria-label="Open a saved search">
                <option value="">New search</option>
                ${opts.smartCollections.map((s) => html`<option value="${s.id}" ${s.id === editingId ? 'selected' : ''}>${s.name}</option>`)}
              </select>
            </label>
          </div>
          ${groupHtml(root, [])}
          <p class="adv-summary" id="adv-count" role="status"></p>
          <p class="adv-summary" id="adv-how"></p>
          <div class="adv-foot">
            <span>
              <input id="adv-name" aria-label="Name for the saved search" placeholder="Name for the saved search" value="${editing?.name ?? ''}" />
              <button type="button" class="aug-small-btn" id="adv-save">${editing ? 'Update saved search' : 'Save search'}</button>
              ${editing ? html`<button type="button" class="aug-small-btn" id="adv-save-new">Save as new</button>` : ''}
            </span>
            <span>
              <button type="button" class="aug-small-btn" id="adv-cancel">Cancel</button>
              <button type="button" class="aug-small-btn primary" id="adv-search">Search</button>
            </span>
          </div>`
      );
      let countTimer: ReturnType<typeof setTimeout> | null = null;
      const refreshSummary = () => {
        if (countTimer) clearTimeout(countTimer);
        countTimer = setTimeout(() => {
          const g = pruneGroup(root);
          const n = opts.docs.filter((d) => matchGroup(g, d, opts.ctx)).length;
          const count = body.querySelector('#adv-count');
          if (count) count.textContent = `${n} of ${opts.docs.length} items match: ${describeGroup(root, choiceLabel)}.`;
          const how = body.querySelector<HTMLElement>('#adv-how');
          if (!how) return;
          const q = compileToQuery(root);
          if (q === null) setHtml(how, html`Applied as a filter: the search box's query language cannot express this (nested groups, "is" matches, dates, collections, item types or flags).`);
          else if (q) setHtml(how, html`As a query in the search box: <span class="adv-query">${q}</span>`);
          else how.textContent = '';
        }, 120);
      };
      refreshSummary();

      const restructure = () => {
        handle.rerender();
      };
      body.querySelector<HTMLSelectElement>('#adv-load')?.addEventListener('change', (e) => {
        const id = (e.currentTarget as HTMLSelectElement).value;
        const sc = opts.smartCollections.find((s) => s.id === id);
        if (!sc) {
          editingId = null;
          root = newGroup();
        } else {
          const { group, lost } = groupForSmartCollection(sc);
          root = group.children.length ? group : newGroup();
          editingId = sc.id;
          if (lost.length) opts.onToast(`Opened "${sc.name}", but the builder cannot show ${lost.join(', ')}.`);
        }
        restructure();
      });
      body.querySelectorAll<HTMLSelectElement>('[data-adv-join]').forEach((s) =>
        s.addEventListener('change', () => {
          const g = nodeAt(root, pathOf(s.dataset.advJoin));
          if (g?.kind === 'group') g.join = s.value === 'any' ? 'any' : 'all';
          refreshSummary();
        })
      );
      body.querySelectorAll<HTMLSelectElement>('[data-adv-field]').forEach((s) =>
        s.addEventListener('change', () => {
          const path = pathOf(s.dataset.advField);
          const parent = parentOf(root, path);
          if (!parent) return;
          parent.children[path[path.length - 1]] = newCondition(s.value as AdvFieldId);
          restructure();
          body.querySelector<HTMLElement>(`[data-adv-field="${CSS.escape(path.join('.'))}"]`)?.focus();
        })
      );
      body.querySelectorAll<HTMLSelectElement>('[data-adv-op]').forEach((s) =>
        s.addEventListener('change', () => {
          const path = pathOf(s.dataset.advOp);
          const c = nodeAt(root, path);
          if (c?.kind !== 'cond') return;
          const before = valueKind(c);
          c.op = s.value as AdvOp;
          if (valueKind(c) !== before) {
            c.value = '';
            restructure();
            body.querySelector<HTMLElement>(`[data-adv-op="${CSS.escape(path.join('.'))}"]`)?.focus();
          } else refreshSummary();
        })
      );
      body.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-adv-value]').forEach((inp) =>
        inp.addEventListener(inp.tagName === 'SELECT' ? 'change' : 'input', () => {
          const c = nodeAt(root, pathOf(inp.dataset.advValue));
          if (c?.kind === 'cond') c.value = inp.value;
          refreshSummary();
        })
      );
      body.querySelectorAll<HTMLButtonElement>('[data-adv-add]').forEach((b) =>
        b.addEventListener('click', () => {
          const g = nodeAt(root, pathOf(b.dataset.advAdd));
          if (g?.kind === 'group') g.children.push(newCondition());
          restructure();
        })
      );
      body.querySelectorAll<HTMLButtonElement>('[data-adv-addgroup]').forEach((b) =>
        b.addEventListener('click', () => {
          const g = nodeAt(root, pathOf(b.dataset.advAddgroup));
          if (g?.kind === 'group') g.children.push(newGroup(g.join === 'all' ? 'any' : 'all'));
          restructure();
        })
      );
      body.querySelectorAll<HTMLButtonElement>('[data-adv-remove]').forEach((b) =>
        b.addEventListener('click', () => {
          const path = pathOf(b.dataset.advRemove);
          const parent = parentOf(root, path);
          if (!parent) return;
          parent.children.splice(path[path.length - 1], 1);
          if (root.children.length === 0) root.children.push(newCondition());
          restructure();
        })
      );
      body.querySelectorAll<HTMLButtonElement>('[data-adv-ungroup]').forEach((b) =>
        b.addEventListener('click', () => {
          const path = pathOf(b.dataset.advUngroup);
          const parent = parentOf(root, path);
          const g = nodeAt(root, path);
          if (!parent || g?.kind !== 'group') return;
          parent.children.splice(path[path.length - 1], 1, ...g.children);
          restructure();
        })
      );
      const save = (replace: boolean) => {
        const g = pruneGroup(root);
        if (g.children.length === 0) {
          opts.onToast('Add at least one complete condition first.');
          return;
        }
        const nameInput = body.querySelector<HTMLInputElement>('#adv-name');
        const name = nameInput?.value.trim() || describeGroup(g, choiceLabel).slice(0, 60);
        opts.onSave(name, g, replace ? editingId : null);
        handle.close();
      };
      body.querySelector('#adv-save')?.addEventListener('click', () => save(Boolean(editingId)));
      body.querySelector('#adv-save-new')?.addEventListener('click', () => save(false));
      body.querySelector('#adv-cancel')?.addEventListener('click', () => handle.close());
      body.querySelector('#adv-search')?.addEventListener('click', () => {
        opts.onSearch(pruneGroup(root));
        handle.close();
      });
    },
  });
}
