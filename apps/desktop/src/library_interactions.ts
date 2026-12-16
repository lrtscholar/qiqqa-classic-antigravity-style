// Library catalog interactions: the View popover (cards/table, density, columns), table header
// sort/reorder, and dragging papers onto tags, reading stages and tag-based smart collections.

import type { DocRecord } from './bridge';
import { html, setHtml } from './html_util';
import type { LibraryFilterState, QiqqaSortField } from './qiqqa_library_filters';
import { COLUMN_SORT_FIELD } from './library_table_view';
import {
  LIBRARY_COLUMNS,
  loadLibraryViewPrefs,
  moveColumn,
  saveLibraryViewPrefs,
  toggleColumn,
  type LibraryColumnId,
  type LibraryViewPrefs,
} from './library_view_prefs';

export const DOC_DRAG_MIME = 'application/x-folio-doc-ids';

/** Opens (or refreshes) the View popover below `anchor`. */
export function openLibraryViewMenu(anchor: HTMLElement, onChange: () => void) {
  document.getElementById('lc-view-popover')?.remove();
  const pop = document.createElement('div');
  pop.id = 'lc-view-popover';
  pop.className = 'qiqqa-popup-menu lc-view-popover';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Library view');
  const r = anchor.getBoundingClientRect();
  pop.style.position = 'fixed';
  pop.style.top = `${Math.min(r.bottom + 4, window.innerHeight - 40)}px`;
  pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 300))}px`;
  pop.style.zIndex = '4000';

  const close = () => {
    pop.remove();
    document.removeEventListener('mousedown', outside, true);
    document.removeEventListener('keydown', onKey, true);
    anchor.isConnected ? anchor.focus() : document.getElementById('lc-view-menu')?.focus();
  };
  const outside = (e: MouseEvent) => {
    if (!pop.contains(e.target as Node) && !(e.target as HTMLElement).closest('#lc-view-menu')) close();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };

  const apply = (next: LibraryViewPrefs, focusSel?: string) => {
    saveLibraryViewPrefs(next);
    render();
    onChange();
    if (focusSel) pop.querySelector<HTMLElement>(focusSel)?.focus();
  };

  const render = () => {
    const p = loadLibraryViewPrefs();
    setHtml(
      pop,
      html`
        <div style="padding:8px 10px;display:flex;flex-direction:column;gap:8px;min-width:260px;max-height:70vh;overflow:auto;">
          <fieldset style="border:none;padding:0;margin:0;">
            <legend style="font-weight:700;margin-bottom:3px;">Layout</legend>
            <label><input type="radio" name="lcv-mode" value="cards" ${p.mode === 'cards' ? 'checked' : ''} /> Qiqqa cards</label>
            <label style="margin-left:10px;"><input type="radio" name="lcv-mode" value="table" ${p.mode === 'table' ? 'checked' : ''} /> Table</label>
          </fieldset>
          <fieldset style="border:none;padding:0;margin:0;">
            <legend style="font-weight:700;margin-bottom:3px;">Density</legend>
            ${(['compact', 'comfortable', 'spacious'] as const).map(
              (d) => html`<label style="margin-right:10px;"><input type="radio" name="lcv-density" value="${d}" ${p.density === d ? 'checked' : ''} /> ${d[0].toUpperCase() + d.slice(1)}</label>`
            )}
          </fieldset>
          <fieldset style="border:none;padding:0;margin:0;">
            <legend style="font-weight:700;margin-bottom:3px;">Columns${p.mode === 'cards' ? ' (fields on each card)' : ''}</legend>
            <ul style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px;">
              ${[...p.columns, ...LIBRARY_COLUMNS.map((c) => c.id).filter((id) => !p.columns.includes(id))].map((id) => {
                const c = LIBRARY_COLUMNS.find((x) => x.id === id)!;
                const on = p.columns.includes(id);
                const i = p.columns.indexOf(id);
                return html`<li style="display:flex;align-items:center;gap:4px;">
                  <label style="flex:1;"><input type="checkbox" data-lcv-col="${id}" ${on ? 'checked' : ''} ${id === 'title' ? 'disabled' : ''} /> ${c.label}</label>
                  ${on
                    ? html`<button class="aug-small-btn" data-lcv-up="${id}" ${i <= 0 ? 'disabled' : ''} aria-label="Move ${c.label} earlier" title="Move earlier">↑</button>
                        <button class="aug-small-btn" data-lcv-down="${id}" ${i >= p.columns.length - 1 ? 'disabled' : ''} aria-label="Move ${c.label} later" title="Move later">↓</button>`
                    : ''}
                </li>`;
              })}
            </ul>
          </fieldset>
          <div style="display:flex;justify-content:space-between;gap:6px;">
            <button class="aug-small-btn" id="lcv-reset">Reset to default</button>
            <button class="aug-small-btn primary" id="lcv-close">Done</button>
          </div>
        </div>`
    );
    pop.querySelectorAll<HTMLInputElement>('input[name="lcv-mode"]').forEach((el) =>
      el.addEventListener('change', () => apply({ ...loadLibraryViewPrefs(), mode: el.value as LibraryViewPrefs['mode'] }, `input[name="lcv-mode"][value="${el.value}"]`))
    );
    pop.querySelectorAll<HTMLInputElement>('input[name="lcv-density"]').forEach((el) =>
      el.addEventListener('change', () =>
        apply({ ...loadLibraryViewPrefs(), density: el.value as LibraryViewPrefs['density'] }, `input[name="lcv-density"][value="${el.value}"]`)
      )
    );
    pop.querySelectorAll<HTMLInputElement>('[data-lcv-col]').forEach((el) =>
      el.addEventListener('change', () => apply(toggleColumn(loadLibraryViewPrefs(), el.dataset.lcvCol as LibraryColumnId), `[data-lcv-col="${el.dataset.lcvCol}"]`))
    );
    const step = (id: LibraryColumnId, dir: -1 | 1) => {
      const p = loadLibraryViewPrefs();
      const i = p.columns.indexOf(id);
      const target = dir < 0 ? p.columns[i - 1] : (p.columns[i + 2] ?? null);
      apply(moveColumn(p, id, target), `[data-lcv-${dir < 0 ? 'up' : 'down'}="${id}"]`);
    };
    pop.querySelectorAll<HTMLButtonElement>('[data-lcv-up]').forEach((b) => b.addEventListener('click', () => step(b.dataset.lcvUp as LibraryColumnId, -1)));
    pop.querySelectorAll<HTMLButtonElement>('[data-lcv-down]').forEach((b) => b.addEventListener('click', () => step(b.dataset.lcvDown as LibraryColumnId, 1)));
    pop.querySelector('#lcv-reset')?.addEventListener('click', () => {
      const { mode } = loadLibraryViewPrefs();
      apply({ mode, density: 'comfortable', columns: ['title', 'authors', 'year', 'venue', 'stage', 'citekey', 'rating', 'pages', 'tags'] }, '#lcv-reset');
    });
    pop.querySelector('#lcv-close')?.addEventListener('click', close);
  };

  render();
  document.body.appendChild(pop);
  document.addEventListener('mousedown', outside, true);
  document.addEventListener('keydown', onKey, true);
  pop.querySelector<HTMLElement>('input:checked')?.focus();
}

/**
 * A sort or row-window swap rebuilds the dock. Keep the horizontal viewport
 * and keyboard focus in this pane, even when another pane also shows a table.
 * Vertical positioning belongs to the windowing code and the selected row.
 */
export function rerenderLibraryTable(container: HTMLElement, onRerender: () => void, trigger?: HTMLElement) {
  const list = container.querySelector<HTMLElement>('#lc-listview');
  const left = list?.scrollLeft ?? 0;
  const loc = container.dataset.dtlContent;
  const active = trigger ?? (document.activeElement instanceof HTMLElement && container.contains(document.activeElement)
    ? document.activeElement : null);
  let selector = '';
  if (active?.dataset.libSort) selector = `[data-lib-sort="${CSS.escape(active.dataset.libSort)}"]`;
  else if (active?.dataset.zlSort) selector = `[data-zl-sort="${CSS.escape(active.dataset.zlSort)}"]`;
  else if (active?.dataset.zlToggle) selector = `[data-zl-toggle="${CSS.escape(active.dataset.zlToggle)}"]`;
  else if (active?.id === 'zl-secondary') selector = '#zl-secondary';
  else if (active?.closest('#lc-catalog-zone')) selector = '#lc-catalog-zone';

  onRerender();
  const pane = container.isConnected ? container : loc
    ? document.querySelector<HTMLElement>(`[data-dtl-content="${CSS.escape(loc)}"]`) : null;
  const next = pane?.querySelector<HTMLElement>('#lc-listview');
  if (!pane || !next) return;
  next.scrollLeft = left;
  if (!selector) return;
  const target = pane.querySelector<HTMLElement>(selector) ?? pane.querySelector<HTMLElement>('#lc-catalog-zone');
  target?.focus({ preventScroll: true });
  // A changed sort indicator or scrollbar can push one edge out of view.
  if (trigger && target && next.contains(target)) {
    const rect = target.getBoundingClientRect();
    const start = next.getBoundingClientRect().left + next.clientLeft;
    const end = start + next.clientWidth;
    if (rect.left < start) next.scrollLeft += rect.left - start;
    else if (rect.right > end) next.scrollLeft += rect.right - end;
  }
}

/** Table header: click sorts (again reverses), drag reorders, right-click opens the View popover. */
export function wireLibraryTableHeader(container: HTMLElement, f: LibraryFilterState, onRerender: () => void) {
  container.querySelectorAll<HTMLButtonElement>('[data-lib-sort]').forEach((b) =>
    b.addEventListener('click', () => {
      const sf = COLUMN_SORT_FIELD[b.dataset.libSort as LibraryColumnId] as QiqqaSortField;
      if (f.sortField === sf) f.sortAsc = !f.sortAsc;
      else {
        f.sortField = sf;
        f.sortAsc = sf === 'title' || sf === 'author' || sf === 'venue' || sf === 'citekey';
      }
      f.tableWindow = null;
      rerenderLibraryTable(container, onRerender, b);
    })
  );
  let dragging: LibraryColumnId | null = null;
  container.querySelectorAll<HTMLElement>('th[data-lib-col]').forEach((th) => {
    const id = th.dataset.libCol as LibraryColumnId;
    th.addEventListener('dragstart', (e) => {
      dragging = id;
      e.dataTransfer?.setData('text/x-folio-column', id);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    });
    th.addEventListener('dragover', (e) => {
      if (!dragging || dragging === id) return;
      e.preventDefault();
      th.classList.add('drop-target');
    });
    th.addEventListener('dragleave', () => th.classList.remove('drop-target'));
    th.addEventListener('drop', (e) => {
      th.classList.remove('drop-target');
      if (!dragging || dragging === id) return;
      e.preventDefault();
      e.stopPropagation();
      saveLibraryViewPrefs(moveColumn(loadLibraryViewPrefs(), dragging, id));
      dragging = null;
      onRerender();
    });
    th.addEventListener('dragend', () => (dragging = null));
    th.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openLibraryViewMenu(th, onRerender);
    });
  });
}

export interface DocDropActions {
  docsForDrag: (rowId: string) => DocRecord[];
  onDropOnTag: (docs: DocRecord[], tag: string) => void;
  onDropOnStage: (docs: DocRecord[], stage: string) => void;
  /** Smart collections that filter by exactly one tag accept drops (the tag is added). */
  tagForSmartCollection: (id: string) => string | null;
  findDocs: (ids: string[]) => DocRecord[];
}

/** Rows drag their paper (or every checked paper when the row is checked); targets accept drops. */
export function wireCatalogDragAndDrop(container: HTMLElement, act: DocDropActions) {
  container.querySelectorAll<HTMLElement>('[data-cat-id][draggable="true"]').forEach((row) =>
    row.addEventListener('dragstart', (e) => {
      const docs = act.docsForDrag(row.dataset.catId!);
      if (!e.dataTransfer || docs.length === 0) return;
      e.dataTransfer.setData(DOC_DRAG_MIME, JSON.stringify(docs.map((d) => d.id)));
      e.dataTransfer.setData('text/plain', docs.map((d) => `@${d.citekey}`).join('; '));
      e.dataTransfer.effectAllowed = 'copyMove';
      document.getElementById('lc-drag-ghost')?.remove();
      const ghost = document.createElement('div');
      ghost.id = 'lc-drag-ghost';
      ghost.className = 'lc-drag-ghost';
      ghost.textContent = docs.length === 1 ? docs[0].title.slice(0, 60) : `${docs.length} papers`;
      document.body.appendChild(ghost);
      e.dataTransfer.setDragImage(ghost, 10, 10);
      document.body.classList.add('lc-dragging-docs');
    })
  );
  container.querySelectorAll<HTMLElement>('[data-cat-id][draggable="true"]').forEach((row) =>
    row.addEventListener('dragend', () => {
      document.getElementById('lc-drag-ghost')?.remove();
      document.body.classList.remove('lc-dragging-docs');
    })
  );

  const targets: [string, (docs: DocRecord[], el: HTMLElement) => void][] = [
    ['[data-drop-tag]', (docs, el) => act.onDropOnTag(docs, el.dataset.dropTag!)],
    ['[data-drop-stage]', (docs, el) => act.onDropOnStage(docs, el.dataset.dropStage!)],
    [
      '[data-lc-smart]',
      (docs, el) => {
        const tag = act.tagForSmartCollection(el.dataset.lcSmart!);
        if (tag) act.onDropOnTag(docs, tag);
      },
    ],
  ];
  for (const [sel, onDrop] of targets) {
    container.querySelectorAll<HTMLElement>(sel).forEach((el) => {
      if (sel === '[data-lc-smart]' && !act.tagForSmartCollection(el.dataset.lcSmart!)) return;
      el.addEventListener('dragover', (e) => {
        if (!e.dataTransfer?.types.includes(DOC_DRAG_MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        el.classList.add('drop-target');
      });
      el.addEventListener('dragleave', () => el.classList.remove('drop-target'));
      el.addEventListener('drop', (e) => {
        el.classList.remove('drop-target');
        const raw = e.dataTransfer?.getData(DOC_DRAG_MIME);
        if (!raw) return;
        e.preventDefault();
        e.stopPropagation();
        let ids: string[] = [];
        try {
          ids = JSON.parse(raw) as string[];
        } catch {
          return;
        }
        const docs = act.findDocs(ids);
        if (docs.length) onDrop(docs, el);
      });
    });
  }
}
