// Collections pane at the top of the library sidebar: My library, nested collections (create,
// rename, move by drag or with "Move to…", move to trash, add items by drag), saved searches (smart collections),
// and the special views Unfiled, Duplicate items, Retracted items, Recently read, My publications
// and Trash. Below the tree:
// "Show items from subcollections", "Display automatic tags", tag colours and the retraction check.
// The tree is one tab stop: arrow keys move between rows, Right/Left expand and collapse, Home
// and End go to the ends, Enter opens, F2 renames, Delete trashes, Shift+F10 opens the menu.

import type { DocRecord } from './bridge';
import { DOC_IDS_MIME } from './drag_mime';
import { html, setHtml, type SafeHtml } from './html_util';
import {
  buildCollectionTree,
  createCollection,
  descendantIds,
  docIdsInCollection,
  getCollection,
  isUnfiled,
  listCollections,
  moveCollection,
  renameCollection,
  trashCollection,
  addDocsToCollection,
  type LibraryCollection,
  type LibraryScope,
} from './library_collections';
import { loadLibraryModelPrefs, updateLibraryModelPrefs, type LibraryModelPrefs } from './library_model_prefs';
import { loadSmartCollections } from './library_pro';
import { isMyPublication, isRecentlyRead, RECENTLY_READ_DAYS } from './library_marks';
import { openPopupMenuAt } from './qiqqa_widgets_core';
import { treeKeyAction, type TreeNavItem } from './library_tree_keys';
import { retractionStatus } from './retraction_check';
import { openStudioModal } from './ui_modal';

const COLLECTION_MIME = 'application/x-folio-collection-id';
const DOC_MIMES = [DOC_IDS_MIME, 'application/x-folio-doc-ids'];

/** What the collections pane needs from the library screen (implemented in main_library_model.ts). */
export interface LibraryModelActions {
  /** True when the library lives in the desktop vault (else in this browser). */
  native: () => boolean;
  rerender: () => void;
  toast: (message: string) => void;
  /** Moves records to the trash. */
  trashDocs: (docs: DocRecord[]) => Promise<void>;
  restoreDocs: (ids: string[]) => Promise<void>;
  purgeDocs: (ids: string[]) => Promise<void>;
  emptyTrash: () => Promise<void>;
  /** Reloads the trash list (desktop). */
  refreshTrash: () => Promise<void>;
  /** Ids of records in a duplicate pair (the library's duplicate clusters). */
  duplicateIds: () => Set<string>;
  /** Checks the records' DOIs against Crossref (retractions), with progress in the status line. */
  checkRetractions: (docs: DocRecord[]) => Promise<void>;
  /** Saves edited structured item data on a record. */
  saveItem: (doc: DocRecord, item: import('./csl_item').CslItem) => Promise<boolean>;
  /** Adds or removes a tag on records (keys 1–9, coloured tags). */
  setTag: (docs: DocRecord[], tag: string, add: boolean) => void;
  /** Notes attached to a record. */
  notesCount: (docId: string) => number;
  /** Records the duplicate check pairs with this one (pairs marked "not duplicates" left out). */
  duplicatePartners: (docId: string) => string[];
  /** When the record was last opened in the reader ("YYYY-MM-DD", or ""). */
  lastRead: (doc: DocRecord) => string;
}

export function scopeLabel(scope: LibraryScope): string {
  switch (scope.kind) {
    case 'library':
      return 'My library';
    case 'collection':
      return getCollection(scope.id)?.name ?? 'Collection';
    case 'unfiled':
      return 'Unfiled items';
    case 'duplicates':
      return 'Duplicate items';
    case 'retracted':
      return 'Retracted items';
    case 'recent':
      return 'Recently read';
    case 'mypubs':
      return 'My publications';
    case 'trash':
      return 'Trash';
  }
}

/** A test for whether a record belongs in the scope (Trash is handled by its own view). */
export function scopePredicate(scope: LibraryScope | undefined, prefs: LibraryModelPrefs, act: Pick<LibraryModelActions, 'duplicateIds' | 'lastRead'>): ((d: DocRecord) => boolean) | null {
  if (!scope) return null;
  switch (scope.kind) {
    case 'library':
    case 'trash':
      return null;
    case 'collection': {
      if (!getCollection(scope.id)) return null;
      const ids = docIdsInCollection(scope.id, prefs.showSubcollectionItems);
      return (d) => ids.has(d.id);
    }
    case 'unfiled':
      return (d) => isUnfiled(d.id);
    case 'duplicates': {
      const ids = act.duplicateIds();
      return (d) => ids.has(d.id);
    }
    case 'retracted':
      return (d) => {
        const s = retractionStatus(d.doi);
        return s === 'retracted' || s === 'concern';
      };
    case 'recent': {
      const now = Date.now();
      return (d) => isRecentlyRead(act.lastRead(d), now);
    }
    case 'mypubs':
      return (d) => isMyPublication(d.id);
  }
}

const sameScope = (a: LibraryScope | undefined, b: LibraryScope) =>
  (a?.kind ?? 'library') === b.kind && (a?.kind !== 'collection' || b.kind !== 'collection' || a.id === b.id);

function countIn(ids: Set<string>, live: Set<string>): number {
  let n = 0;
  for (const id of ids) if (live.has(id)) n++;
  return n;
}

export function renderLibraryTreeHtml(opts: { scope: LibraryScope | undefined; docs: DocRecord[]; trashCount: number; duplicateCount: number; lastRead?: (d: DocRecord) => string }): SafeHtml {
  const prefs = loadLibraryModelPrefs();
  const live = new Set(opts.docs.map((d) => d.id));
  const expanded = new Set(prefs.expandedCollections);
  const rows = buildCollectionTree(listCollections(), expanded);
  const smart = loadSmartCollections();
  const cur = opts.scope;
  const row = (scope: LibraryScope, label: string, count: number | null, extra: SafeHtml | string = '', attrs: Record<string, string> = {}) => {
    const active = sameScope(cur, scope);
    const dataAttrs = Object.entries(attrs).map(([k, v]) => html` ${k}="${v}"`);
    return html`<li role="none" class="lm-li">
      <button type="button" role="treeitem" class="lm-row ${active ? 'active' : ''}" aria-current="${active ? 'true' : 'false'}" aria-level="1" tabindex="-1"
        data-lm-key="${scope.kind}" data-lm-scope="${scope.kind}"${dataAttrs}>${extra}<span class="lm-label">${label}</span>${count !== null ? html`<span class="lm-count" aria-label="${count} items">${count}</span>` : ''}</button>
    </li>`;
  };
  const unfiled = opts.docs.filter((d) => isUnfiled(d.id)).length;
  const retracted = opts.docs.filter((d) => {
    const s = retractionStatus(d.doi);
    return s === 'retracted' || s === 'concern';
  }).length;
  const now = Date.now();
  const recent = opts.lastRead ? opts.docs.filter((d) => isRecentlyRead(opts.lastRead!(d), now)).length : 0;
  const mypubs = opts.docs.filter((d) => isMyPublication(d.id)).length;
  const colRows = rows.map(({ collection: c, depth, hasChildren }) => {
    const active = cur?.kind === 'collection' && cur.id === c.id;
    const n = countIn(docIdsInCollection(c.id, prefs.showSubcollectionItems), live);
    const open = expanded.has(c.id);
    return html`<li role="none" class="lm-li lm-depth-${Math.min(depth, 8)}">
      <div class="lm-row-wrap">
        ${hasChildren
          ? html`<button type="button" class="lm-toggle" tabindex="-1" data-lm-toggle="${c.id}" aria-expanded="${open ? 'true' : 'false'}" aria-label="${open ? 'Collapse' : 'Expand'} ${c.name}">${open ? '▾' : '▸'}</button>`
          : html`<span class="lm-toggle-spacer" aria-hidden="true"></span>`}
        <button type="button" role="treeitem" class="lm-row ${active ? 'active' : ''}" aria-current="${active ? 'true' : 'false'}" aria-level="${depth + 2}" tabindex="-1"
          ${hasChildren ? html`aria-expanded="${open ? 'true' : 'false'}"` : ''} data-lm-key="col:${c.id}"
          data-lm-scope="collection" data-lm-col="${c.id}" data-lm-drop="${c.id}" draggable="true"
          title="${c.name}: drop papers here to add them, drag onto another collection to move it. F2 renames, Delete moves to the trash, Shift+F10 opens the menu (Move to…).">
          <span class="lm-icon" aria-hidden="true">🗀</span><span class="lm-label">${c.name}</span><span class="lm-count" aria-label="${n} items">${n}</span>
        </button>
      </div>
    </li>`;
  });
  return html`
    <section class="lm-tree" aria-label="Collections">
      <div class="lm-tree-head">
        <button type="button" class="lm-fold" id="lm-fold" aria-expanded="${prefs.treeOpen ? 'true' : 'false'}">${prefs.treeOpen ? '▾' : '▸'} Collections</button>
        <button type="button" class="aug-small-btn lm-new" id="lm-new-col" title="New collection (in the selected collection when one is open)">+ New</button>
      </div>
      ${prefs.treeOpen
        ? html`
      <ul class="lm-list" role="tree" aria-label="Library, collections and views">
        ${row({ kind: 'library' }, 'My library', opts.docs.length, html`<span class="lm-icon" aria-hidden="true">📚</span>`, { 'data-lm-drop': 'root' })}
        ${colRows}
        ${rows.length === 0 ? html`<li role="none" class="lm-empty">No collections yet. Use + New, then drag papers onto it.</li>` : ''}
        ${smart.length
          ? html`<li role="none" class="lm-section">Saved searches</li>
            ${smart.map((s) => html`<li role="none" class="lm-li"><button type="button" role="treeitem" class="lm-row" aria-level="1" tabindex="-1" data-lm-key="smart:${s.id}" data-lm-smart="${s.id}" title="Saved search: show its results (right-click to edit)"><span class="lm-icon" aria-hidden="true">🔎</span><span class="lm-label">${s.name}</span></button></li>`)}`
          : ''}
        <li role="none" class="lm-section">Views</li>
        ${row({ kind: 'unfiled' }, 'Unfiled items', unfiled, html`<span class="lm-icon" aria-hidden="true">▭</span>`)}
        ${row({ kind: 'duplicates' }, 'Duplicate items', opts.duplicateCount, html`<span class="lm-icon" aria-hidden="true">⧉</span>`)}
        ${row({ kind: 'retracted' }, 'Retracted items', retracted, html`<span class="lm-icon" aria-hidden="true">⚠</span>`)}
        ${row({ kind: 'recent' }, 'Recently read', recent, html`<span class="lm-icon" aria-hidden="true">🕘</span>`, { title: `Papers you opened in the reader in the last ${RECENTLY_READ_DAYS} days` })}
        ${row({ kind: 'mypubs' }, 'My publications', mypubs, html`<span class="lm-icon" aria-hidden="true">✎</span>`, { title: 'Papers you marked as your own work (item pane: "I am an author of this item")' })}
        ${row({ kind: 'trash' }, 'Trash', opts.trashCount, html`<span class="lm-icon" aria-hidden="true">🗑</span>`, { 'data-lm-drop': 'trash' })}
      </ul>
      <div class="lm-opts">
        <label class="lm-opt"><input type="checkbox" id="lm-show-sub" ${prefs.showSubcollectionItems ? 'checked' : ''} /> Show items from subcollections</label>
        <label class="lm-opt"><input type="checkbox" id="lm-show-auto" ${prefs.showAutomaticTags ? 'checked' : ''} /> Display automatic tags</label>
        <div class="lm-opt-btns">
          <button type="button" class="aug-small-btn" id="lm-tag-colors">Tag colours…</button>
          <button type="button" class="aug-small-btn" id="lm-check-retractions" title="Check the DOIs of the checked papers (or all papers in this view) against Crossref's retraction data">Check for retractions</button>
        </div>
      </div>`
        : ''}
    </section>`;
}

/** Asks for a line of text in a small dialog. Resolves to the trimmed text, or null when cancelled. */
export function askText(title: string, label: string, initial = '', okLabel = 'Save'): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: string | null) => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    openStudioModal({
      id: 'lm-ask-text',
      title,
      width: '420px',
      onClose: () => finish(null),
      render: (body, handle) => {
        setHtml(body, html`
          <form class="lm-ask">
            <label class="lm-ask-label">${label}<input type="text" class="lm-ask-input" id="lm-ask-input" value="${initial}" /></label>
            <div class="lm-actions">
              <button type="button" class="aug-small-btn" id="lm-ask-cancel">Cancel</button>
              <button type="submit" class="aug-small-btn primary">${okLabel}</button>
            </div>
          </form>`);
        const input = body.querySelector<HTMLInputElement>('#lm-ask-input')!;
        setTimeout(() => {
          input.focus();
          input.select();
        }, 0);
        body.querySelector('form')!.addEventListener('submit', (e) => {
          e.preventDefault();
          const v = input.value.trim();
          if (!v) return;
          finish(v);
          handle.close();
        });
        body.querySelector('#lm-ask-cancel')!.addEventListener('click', () => handle.close());
      },
    });
  });
}

function readIds(dt: DataTransfer | null): string[] {
  for (const m of DOC_MIMES) {
    const raw = dt?.getData(m);
    if (!raw) continue;
    try {
      const v = JSON.parse(raw) as unknown;
      if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string');
    } catch {
      // Not our payload (another app's drag): nothing to drop.
      return [];
    }
  }
  return [];
}

export async function newCollectionFlow(parentId: string | null, act: Pick<LibraryModelActions, 'rerender' | 'toast'>): Promise<LibraryCollection | null> {
  const parent = parentId ? getCollection(parentId) : undefined;
  const name = await askText(parent ? `New subcollection in "${parent.name}"` : 'New collection', 'Name', '', 'Create');
  if (!name) return null;
  const c = await createCollection(name, parentId);
  if (c) {
    if (parentId) {
      const p = loadLibraryModelPrefs();
      if (!p.expandedCollections.includes(parentId)) updateLibraryModelPrefs({ expandedCollections: [...p.expandedCollections, parentId] });
    }
    act.toast(`Created collection "${c.name}".`);
    act.rerender();
  }
  return c;
}

async function renameFlow(id: string, act: Pick<LibraryModelActions, 'rerender'>) {
  const c = getCollection(id);
  if (!c) return;
  const name = await askText('Rename collection', 'Name', c.name, 'Rename');
  if (name && name !== c.name && (await renameCollection(id, name))) act.rerender();
}

/** "Move to…": pick the new parent of a collection (or the top level) from the tree. */
export function openMoveCollectionDialog(id: string, act: Pick<LibraryModelActions, 'rerender' | 'toast'>) {
  const c = getCollection(id);
  if (!c) return;
  const all = listCollections();
  const blocked = new Set(descendantIds(all, id));
  const rows = buildCollectionTree(all, new Set(all.map((x) => x.id))).filter((r) => !blocked.has(r.collection.id));
  openStudioModal({
    id: 'lm-move-col',
    title: `Move "${c.name.slice(0, 50)}" to…`,
    width: '460px',
    render: (body, handle) => {
      setHtml(body, html`
        <div class="lm-pick">
          <ul class="lm-pick-list" role="listbox" aria-label="New place for the collection">
            <li role="none"><button type="button" role="option" class="lm-row" data-move-to="" ${c.parent_id === null ? 'disabled' : ''}><span class="lm-icon" aria-hidden="true">📚</span><span class="lm-label">Top level${c.parent_id === null ? ' (here now)' : ''}</span></button></li>
            ${rows.map((r) => {
              const here = r.collection.id === c.parent_id;
              return html`<li role="none" class="lm-depth-${Math.min(r.depth + 1, 8)}"><button type="button" role="option" class="lm-row" data-move-to="${r.collection.id}" ${here ? 'disabled' : ''}><span class="lm-icon" aria-hidden="true">🗀</span><span class="lm-label">${r.collection.name}${here ? ' (here now)' : ''}</span></button></li>`;
            })}
          </ul>
          <div class="lm-actions"><button type="button" class="aug-small-btn" id="lm-move-cancel">Cancel</button></div>
        </div>`);
      const opts = [...body.querySelectorAll<HTMLButtonElement>('[data-move-to]:not([disabled])')];
      opts.forEach((b, i) => {
        b.addEventListener('click', () => {
          handle.close();
          const target = b.dataset.moveTo || null;
          void moveCollection(id, target).then((ok) => {
            if (!ok) return;
            const name = target ? getCollection(target)?.name ?? 'the collection' : 'the top level';
            if (target) {
              const p = loadLibraryModelPrefs();
              if (!p.expandedCollections.includes(target)) updateLibraryModelPrefs({ expandedCollections: [...p.expandedCollections, target] });
            }
            act.toast(`Moved "${c.name}" to ${target ? `"${name}"` : name}.`);
            act.rerender();
          });
        });
        b.addEventListener('keydown', (e) => {
          const next = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? opts.length - 1 : -2;
          if (next === -2) return;
          e.preventDefault();
          opts[Math.max(0, Math.min(opts.length - 1, next))]?.focus();
        });
      });
      body.querySelector('#lm-move-cancel')?.addEventListener('click', () => handle.close());
      setTimeout(() => opts[0]?.focus(), 0);
    },
  });
}

/** The row to focus after the tree re-renders (kept across a keyboard expand or collapse). */
let pendingTreeFocus: string | null = null;

/**
 * Roving tabindex and arrow-key navigation over the tree's rows. `menu` opens a row's context
 * menu (Shift+F10 / the Menu key).
 */
function wireTreeKeys(root: HTMLElement, act: Pick<LibraryModelActions, 'rerender'>, menu: (row: HTMLElement) => void) {
  const tree = root.querySelector<HTMLElement>('[role="tree"]');
  if (!tree) return;
  const rows = () => [...tree.querySelectorAll<HTMLElement>('[role="treeitem"]')];
  const all = rows();
  if (!all.length) return;
  const start = all.find((r) => r.dataset.lmKey === pendingTreeFocus) ?? all.find((r) => r.getAttribute('aria-current') === 'true') ?? all[0];
  for (const r of all) r.tabIndex = r === start ? 0 : -1;
  if (pendingTreeFocus && start.dataset.lmKey === pendingTreeFocus) start.focus();
  pendingTreeFocus = null;
  const moveTo = (from: HTMLElement, to: HTMLElement) => {
    from.tabIndex = -1;
    to.tabIndex = 0;
    to.focus();
  };
  const setExpanded = (id: string, open: boolean) => {
    const p = loadLibraryModelPrefs();
    const set = new Set(p.expandedCollections);
    if (open) set.add(id);
    else set.delete(id);
    updateLibraryModelPrefs({ expandedCollections: [...set] });
  };
  tree.addEventListener('focusin', (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
    if (!row) return;
    for (const r of rows()) r.tabIndex = r === row ? 0 : -1;
  });
  tree.addEventListener('keydown', (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
    if (!row || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault();
      menu(row);
      return;
    }
    const list = rows();
    const items: TreeNavItem[] = list.map((r) => ({
      level: Number(r.getAttribute('aria-level')) || 1,
      expandable: r.hasAttribute('aria-expanded'),
      expanded: r.getAttribute('aria-expanded') === 'true',
    }));
    const a = treeKeyAction(items, list.indexOf(row), e.key);
    if (a.kind === 'none') return;
    e.preventDefault();
    const target = list[a.index];
    if (a.kind === 'focus') moveTo(row, target);
    else if (a.kind === 'activate') target.click();
    else if (target.dataset.lmCol) {
      setExpanded(target.dataset.lmCol, a.kind === 'expand');
      pendingTreeFocus = target.dataset.lmKey ?? null;
      act.rerender();
    }
  });
}

async function trashFlow(id: string, act: Pick<LibraryModelActions, 'rerender' | 'toast'>, setScope: (s: LibraryScope) => void) {
  const c = getCollection(id);
  if (!c) return;
  const subs = descendantIds(listCollections(), id).length - 1;
  if (await trashCollection(id)) {
    act.toast(`Moved "${c.name}"${subs ? ` and ${subs} subcollection${subs === 1 ? '' : 's'}` : ''} to the trash. Its papers stay in the library.`);
    setScope({ kind: 'library' });
    act.rerender();
  }
}

/** Wires the collections pane. `setScope` changes what the list shows (and re-renders). */
export function wireLibraryTree(root: HTMLElement, o: {
  act: LibraryModelActions;
  scope: LibraryScope | undefined;
  setScope: (s: LibraryScope) => void;
  checkedDocs: () => DocRecord[];
  docsInView: () => DocRecord[];
  findDocs: (ids: string[]) => DocRecord[];
  allDocs: () => DocRecord[];
  openTagColors: () => void;
}) {
  const { act } = o;
  // Saved searches in the tree run (click) and edit (right-click) through the catalog's smart-view chips.
  root.querySelectorAll<HTMLElement>('[data-lm-smart]').forEach((row) => {
    const chip = () => document.querySelector<HTMLElement>(`[data-lc-smart="${CSS.escape(row.dataset.lmSmart!)}"]`);
    row.addEventListener('click', () => chip()?.click());
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      chip()?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });
  });
  root.querySelector('#lm-fold')?.addEventListener('click', () => {
    updateLibraryModelPrefs({ treeOpen: !loadLibraryModelPrefs().treeOpen });
    act.rerender();
  });
  root.querySelector('#lm-new-col')?.addEventListener('click', () => void newCollectionFlow(o.scope?.kind === 'collection' ? o.scope.id : null, act));
  root.querySelector<HTMLInputElement>('#lm-show-sub')?.addEventListener('change', (e) => {
    updateLibraryModelPrefs({ showSubcollectionItems: (e.target as HTMLInputElement).checked });
    act.rerender();
  });
  root.querySelector<HTMLInputElement>('#lm-show-auto')?.addEventListener('change', (e) => {
    updateLibraryModelPrefs({ showAutomaticTags: (e.target as HTMLInputElement).checked });
    act.rerender();
  });
  root.querySelector('#lm-tag-colors')?.addEventListener('click', o.openTagColors);
  root.querySelector('#lm-check-retractions')?.addEventListener('click', () => {
    const docs = o.checkedDocs().length ? o.checkedDocs() : o.docsInView();
    void act.checkRetractions(docs);
  });
  root.querySelectorAll<HTMLButtonElement>('[data-lm-toggle]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.lmToggle!;
      const p = loadLibraryModelPrefs();
      const set = new Set(p.expandedCollections);
      if (set.has(id)) set.delete(id);
      else set.add(id);
      updateLibraryModelPrefs({ expandedCollections: [...set] });
      act.rerender();
    })
  );
  root.querySelectorAll<HTMLButtonElement>('[data-lm-scope]').forEach((b) => {
    b.addEventListener('click', () => {
      const kind = b.dataset.lmScope as LibraryScope['kind'];
      o.setScope(kind === 'collection' ? { kind, id: b.dataset.lmCol! } : ({ kind } as LibraryScope));
    });
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openRowMenu(b, e.clientX, e.clientY);
    });
  });
  function openRowMenu(b: HTMLElement, x: number, y: number) {
    const kind = b.dataset.lmScope;
    const id = b.dataset.lmCol;
    const checked = o.checkedDocs();
    if (kind === 'collection' && id) {
      openPopupMenuAt(x, y, [
        { label: 'New subcollection…', iconName: 'plus', onClick: () => void newCollectionFlow(id, act) },
        { label: 'Rename…', shortcut: 'F2', onClick: () => void renameFlow(id, act) },
        ...(checked.length
          ? [{ label: `Add ${checked.length} checked paper${checked.length === 1 ? '' : 's'}`, onClick: () => void addFlow(id, checked.map((d) => d.id), act) }]
          : []),
        { label: 'Move to…', onClick: () => openMoveCollectionDialog(id, act) },
        ...(getCollection(id)?.parent_id ? [{ label: 'Move to top level', onClick: () => void moveCollection(id, null).then((ok) => ok && act.rerender()) }] : []),
        { kind: 'separator' as const },
        { label: 'Move collection to trash', iconName: 'trash', shortcut: 'Del', onClick: () => void trashFlow(id, act, o.setScope) },
      ]);
    } else if (kind === 'library') {
      openPopupMenuAt(x, y, [{ label: 'New collection…', iconName: 'plus', onClick: () => void newCollectionFlow(null, act) }]);
    } else if (kind === 'trash') {
      openPopupMenuAt(x, y, [{ label: 'Empty trash…', iconName: 'trash', onClick: () => void act.emptyTrash() }]);
    } else if (kind === 'retracted') {
      openPopupMenuAt(x, y, [{ label: 'Check the whole library for retractions', onClick: () => void act.checkRetractions(o.allDocs()) }]);
    } else if (b.dataset.lmSmart) {
      b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    }
  }
  wireTreeKeys(root, act, (row) => {
    const r = row.getBoundingClientRect();
    openRowMenu(row, r.left + 16, r.bottom);
  });
  root.querySelectorAll<HTMLButtonElement>('[data-lm-scope]').forEach((b) => {
    b.addEventListener('keydown', (e) => {
      const id = b.dataset.lmCol;
      if (!id) return;
      if (e.key === 'F2') {
        e.preventDefault();
        void renameFlow(id, act);
      } else if (e.key === 'Delete') {
        e.preventDefault();
        void trashFlow(id, act, o.setScope);
      }
    });
  });

  // Drag a collection onto another to nest it, onto My library to move it to the top, onto Trash
  // to trash it. Drop papers onto a collection to add them, onto Trash to trash them.
  root.querySelectorAll<HTMLElement>('[data-lm-col][draggable="true"]').forEach((el) =>
    el.addEventListener('dragstart', (e) => {
      e.dataTransfer?.setData(COLLECTION_MIME, el.dataset.lmCol!);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    })
  );
  root.querySelectorAll<HTMLElement>('[data-lm-drop]').forEach((el) => {
    let expandTimer = 0;
    const accepts = (dt: DataTransfer | null) => !!dt && (dt.types.includes(COLLECTION_MIME) || DOC_MIMES.some((m) => dt.types.includes(m)));
    el.addEventListener('dragover', (e) => {
      if (!accepts(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = e.dataTransfer.types.includes(COLLECTION_MIME) ? 'move' : 'copy';
      el.classList.add('drop-target');
    });
    el.addEventListener('dragenter', () => {
      const id = el.dataset.lmDrop!;
      const toggle = root.querySelector<HTMLButtonElement>(`[data-lm-toggle="${CSS.escape(id)}"][aria-expanded="false"]`);
      if (toggle) expandTimer = window.setTimeout(() => toggle.click(), 700);
    });
    el.addEventListener('dragleave', () => {
      el.classList.remove('drop-target');
      window.clearTimeout(expandTimer);
    });
    el.addEventListener('drop', (e) => {
      el.classList.remove('drop-target');
      window.clearTimeout(expandTimer);
      const target = el.dataset.lmDrop!;
      const colId = e.dataTransfer?.getData(COLLECTION_MIME);
      if (colId) {
        e.preventDefault();
        e.stopPropagation();
        if (target === 'trash') void trashFlow(colId, act, o.setScope);
        else if (colId !== target) void moveCollection(colId, target === 'root' ? null : target).then((ok) => ok && act.rerender());
        return;
      }
      const ids = readIds(e.dataTransfer);
      if (!ids.length) return;
      e.preventDefault();
      e.stopPropagation();
      if (target === 'trash') void act.trashDocs(o.findDocs(ids));
      else if (target !== 'root') void addFlow(target, ids, act);
    });
  });
}

async function addFlow(collectionId: string, docIds: string[], act: Pick<LibraryModelActions, 'rerender' | 'toast'>) {
  const n = await addDocsToCollection(collectionId, docIds);
  if (n === null) return;
  const name = getCollection(collectionId)?.name ?? 'the collection';
  act.toast(n ? `Added ${n} paper${n === 1 ? '' : 's'} to "${name}".` : `Already in "${name}".`);
  act.rerender();
}

/** "Add to collection…": pick a collection (or make one) for the given papers. */
export function openAddToCollectionDialog(docs: DocRecord[], act: Pick<LibraryModelActions, 'rerender' | 'toast'>) {
  if (!docs.length) return;
  openStudioModal({
    id: 'lm-add-to-col',
    title: `Add ${docs.length === 1 ? `"${docs[0].title.slice(0, 50)}"` : `${docs.length} papers`} to a collection`,
    width: '460px',
    render: (body, handle) => {
      const rows = buildCollectionTree(listCollections(), new Set(listCollections().map((c) => c.id)));
      setHtml(body, html`
        <div class="lm-pick">
          ${rows.length
            ? html`<ul class="lm-pick-list" role="listbox" aria-label="Collections">
                ${rows.map((r) => html`<li role="none" class="lm-depth-${Math.min(r.depth, 8)}"><button type="button" role="option" class="lm-row" data-pick="${r.collection.id}"><span class="lm-icon" aria-hidden="true">🗀</span><span class="lm-label">${r.collection.name}</span></button></li>`)}
              </ul>`
            : html`<p class="lm-muted">No collections yet.</p>`}
          <div class="lm-actions">
            <button type="button" class="aug-small-btn" id="lm-pick-new">New collection…</button>
            <button type="button" class="aug-small-btn" id="lm-pick-cancel">Cancel</button>
          </div>
        </div>`);
      body.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((b) =>
        b.addEventListener('click', () => {
          handle.close();
          void addFlow(b.dataset.pick!, docs.map((d) => d.id), act);
        })
      );
      body.querySelector('#lm-pick-cancel')?.addEventListener('click', () => handle.close());
      body.querySelector('#lm-pick-new')?.addEventListener('click', async () => {
        handle.close();
        const c = await newCollectionFlow(null, act);
        if (c) await addFlow(c.id, docs.map((d) => d.id), act);
      });
    },
  });
}

/** A yes/no question in a dialog (Cancel is focused). Resolves true when confirmed. */
export function askConfirm(title: string, message: string, okLabel: string): Promise<boolean> {
  return new Promise((resolve) => {
    let ok = false;
    openStudioModal({
      id: 'lm-ask-confirm',
      title,
      width: '440px',
      onClose: () => resolve(ok),
      render: (body, handle) => {
        setHtml(body, html`
          <p class="lm-ask-msg">${message}</p>
          <div class="lm-actions">
            <button type="button" class="aug-small-btn" id="lm-confirm-cancel">Cancel</button>
            <button type="button" class="aug-small-btn primary lm-danger" id="lm-confirm-ok">${okLabel}</button>
          </div>`);
        body.querySelector('#lm-confirm-cancel')!.addEventListener('click', () => handle.close());
        body.querySelector('#lm-confirm-ok')!.addEventListener('click', () => {
          ok = true;
          handle.close();
        });
        setTimeout(() => body.querySelector<HTMLElement>('#lm-confirm-cancel')?.focus(), 0);
      },
    });
  });
}
