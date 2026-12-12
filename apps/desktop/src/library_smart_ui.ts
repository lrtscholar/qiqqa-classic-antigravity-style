// Smart collections (Zotero saved searches / JabRef search groups): save the current search plus
// every Filter Explorer facet, then rename, update to the current view, reorder or delete them.

import { html, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';
import { loadSmartCollections, saveSmartCollections, type SmartLibraryCollection } from './library_pro';
import type { FilterExplorerTab, LibraryFilterState, QiqqaSortField } from './qiqqa_library_filters';
import { newId } from './new_id';
import { describeGroup } from './adv_search_core';

type FacetKey = Exclude<FilterExplorerTab, 'sort'>;

/** Snapshot of the current search + facets for saving. */
export function captureSmartView(query: string, f: LibraryFilterState): Pick<SmartLibraryCollection, 'query' | 'facets' | 'sortField' | 'sortAsc'> {
  const facets: NonNullable<SmartLibraryCollection['facets']> = {};
  for (const [k, v] of Object.entries(f.facets)) {
    if (v.selected.length) facets[k] = { selected: [...v.selected], op: v.op, negate: v.negate };
  }
  return { query, facets, sortField: f.sortField, sortAsc: f.sortAsc };
}

/** Restores a saved view's facets and sort (the caller applies the query). */
export function applySavedFacets(sc: SmartLibraryCollection, f: LibraryFilterState) {
  for (const k of Object.keys(f.facets) as FacetKey[]) {
    const saved = sc.facets?.[k];
    f.facets[k].selected = saved ? [...saved.selected] : [];
    f.facets[k].op = saved?.op ?? f.facets[k].op;
    f.facets[k].negate = saved?.negate ?? false;
  }
  if (sc.sortField) {
    f.sortField = sc.sortField as QiqqaSortField;
    f.sortAsc = !!sc.sortAsc;
  }
}

/** The one tag a collection filters by (so papers dropped on it get that tag), else null. */
export function smartCollectionTag(sc: SmartLibraryCollection | undefined): string | null {
  const t = sc?.facets?.tags;
  if (!sc || sc.query.trim() || !t || t.negate || t.selected.length !== 1) return null;
  const others = Object.entries(sc.facets ?? {}).filter(([k, v]) => k !== 'tags' && v.selected.length);
  return others.length ? null : t.selected[0];
}

export function describeSmartCollection(sc: SmartLibraryCollection): string {
  const parts: string[] = [];
  if (sc.query.trim()) parts.push(`search "${sc.query.trim()}"`);
  for (const [k, v] of Object.entries(sc.facets ?? {})) {
    if (v.selected.length) parts.push(`${v.negate ? 'NOT ' : ''}${k}: ${v.selected.join(` ${v.op} `)}`);
  }
  if (sc.minYear) parts.push(`year ≥ ${sc.minYear}`);
  if (sc.onlyFavourites) parts.push('favourites');
  if (sc.stage) parts.push(`stage: ${sc.stage}`);
  if (sc.onlyAnnotated) parts.push('annotated');
  if (sc.advanced && !sc.query.trim()) parts.push(`conditions: ${describeGroup(sc.advanced)}`);
  return parts.join(' · ') || 'all papers';
}

export function openSmartCollectionsManager(opts: {
  query: string;
  filters: LibraryFilterState;
  focusId?: string;
  onChanged: () => void;
  onToast: (msg: string) => void;
}) {
  openStudioModal({
    id: 'lc-smart-manager',
    title: 'Smart collections',
    width: '700px',
    render: (body, handle) => {
      const cols = loadSmartCollections();
      const current = captureSmartView(opts.query, opts.filters);
      const curDesc = describeSmartCollection({ id: '', name: '', ...current });
      setHtml(
        body,
        html`
          <p style="margin:0 0 8px;">Current view: <strong>${curDesc}</strong></p>
          <div style="display:flex;gap:6px;margin-bottom:10px;">
            <input id="sm-new-name" placeholder="Name for the current view" aria-label="Name for the current view" style="flex:1;" />
            <button class="aug-small-btn primary" id="sm-save-new">Save current view</button>
          </div>
          ${cols.length === 0 ? html`<p style="color:var(--q-muted);">No smart collections yet.</p>` : ''}
          <ul style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;">
            ${cols.map(
              (c, i) => html`<li class="lc-smart-row" data-sm-row="${c.id}" style="border:1px solid var(--q-verydark);padding:6px;border-radius:4px;">
                <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
                  <input data-sm-name="${c.id}" value="${c.name}" aria-label="Name of ${c.name}" style="flex:1;min-width:160px;font-weight:700;" />
                  <button class="aug-small-btn" data-sm-up="${c.id}" ${i === 0 ? 'disabled' : ''} aria-label="Move ${c.name} up" title="Move up">↑</button>
                  <button class="aug-small-btn" data-sm-down="${c.id}" ${i === cols.length - 1 ? 'disabled' : ''} aria-label="Move ${c.name} down" title="Move down">↓</button>
                  <button class="aug-small-btn" data-sm-update="${c.id}" title="Replace this collection's search and filters with the current view">Update to current view</button>
                  <button class="aug-small-btn" data-sm-del="${c.id}" aria-label="Delete ${c.name}">Delete</button>
                </div>
                <div style="font-size:11.5px;color:var(--q-muted);margin-top:3px;">${describeSmartCollection(c)}</div>
              </li>`
            )}
          </ul>
          <div style="display:flex;justify-content:flex-end;margin-top:10px;"><button class="aug-small-btn" id="sm-done">Done</button></div>`
      );
      const save = (next: SmartLibraryCollection[], msg?: string) => {
        saveSmartCollections(next);
        if (msg) opts.onToast(msg);
        opts.onChanged();
        handle.rerender();
      };
      body.querySelector('#sm-save-new')?.addEventListener('click', () => {
        const name = body.querySelector<HTMLInputElement>('#sm-new-name')?.value.trim() || curDesc.slice(0, 40);
        save([...loadSmartCollections(), { id: newId('sc'), name, ...current }], `Saved smart collection "${name}".`);
      });
      body.querySelectorAll<HTMLInputElement>('[data-sm-name]').forEach((inp) =>
        inp.addEventListener('change', () => {
          const name = inp.value.trim();
          if (!name) return;
          save(loadSmartCollections().map((c) => (c.id === inp.dataset.smName ? { ...c, name } : c)), `Renamed to "${name}".`);
        })
      );
      const move = (id: string, dir: -1 | 1) => {
        const list = loadSmartCollections();
        const i = list.findIndex((c) => c.id === id);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= list.length) return;
        [list[i], list[j]] = [list[j], list[i]];
        save(list);
        body.querySelector<HTMLElement>(`[data-sm-${dir < 0 ? 'up' : 'down'}="${CSS.escape(id)}"]:not([disabled])`)?.focus();
      };
      body.querySelectorAll<HTMLButtonElement>('[data-sm-up]').forEach((b) => b.addEventListener('click', () => move(b.dataset.smUp!, -1)));
      body.querySelectorAll<HTMLButtonElement>('[data-sm-down]').forEach((b) => b.addEventListener('click', () => move(b.dataset.smDown!, 1)));
      body.querySelectorAll<HTMLButtonElement>('[data-sm-update]').forEach((b) =>
        b.addEventListener('click', () =>
          save(
            loadSmartCollections().map((c) =>
              c.id === b.dataset.smUpdate ? { id: c.id, name: c.name, ...current } : c
            ),
            'Updated the smart collection to the current view.'
          )
        )
      );
      body.querySelectorAll<HTMLButtonElement>('[data-sm-del]').forEach((b) =>
        b.addEventListener('click', () => {
          const gone = loadSmartCollections().find((c) => c.id === b.dataset.smDel);
          save(loadSmartCollections().filter((c) => c.id !== b.dataset.smDel), `Deleted "${gone?.name ?? 'collection'}".`);
        })
      );
      body.querySelector('#sm-done')?.addEventListener('click', () => handle.close());
      if (opts.focusId) body.querySelector<HTMLInputElement>(`[data-sm-name="${CSS.escape(opts.focusId)}"]`)?.focus();
    },
  });
}
