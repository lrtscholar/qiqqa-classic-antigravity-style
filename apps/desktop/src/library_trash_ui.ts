// The Trash view (centre of the library when Trash is selected in the collections pane): trashed
// papers and collections with Restore and Delete permanently, Empty trash, and the auto-empty
// setting ("remove items deleted more than N days ago", default 30).

import { html, setHtml } from './html_util';
import { purgeCollection, restoreCollection, trashedCollections, type LibraryScope } from './library_collections';
import { loadLibraryModelPrefs, updateLibraryModelPrefs } from './library_model_prefs';
import { daysUntilAutoEmpty, trashEntries } from './library_trash';
import { askConfirm, type LibraryModelActions } from './library_tree_ui';

function when(ms: number): string {
  if (!ms) return 'unknown date';
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function mountTrashView(host: HTMLElement, act: LibraryModelActions, setScope: (s: LibraryScope) => void) {
  const prefs = loadLibraryModelPrefs();
  const docs = trashEntries(act.native());
  const cols = trashedCollections();
  const days = prefs.trashAutoEmptyDays;
  const left = (ms: number) => {
    const n = daysUntilAutoEmpty(ms, days);
    return n === null ? '' : n === 0 ? ' · removed at the next start' : ` · removed in ${n} day${n === 1 ? '' : 's'}`;
  };
  setHtml(host, html`
    <div class="lm-trash" id="lc-catalog-zone" tabindex="0">
      <div class="lm-trash-head">
        <h2 class="lm-trash-title">Trash</h2>
        <span class="lm-muted">${docs.length} paper${docs.length === 1 ? '' : 's'}, ${cols.length} collection${cols.length === 1 ? '' : 's'}</span>
        <button type="button" class="aug-small-btn" id="lm-trash-back">Back to My library</button>
        <button type="button" class="aug-small-btn primary lm-danger" id="lm-trash-empty" ${docs.length + cols.length ? '' : 'disabled'}>Empty trash</button>
      </div>
      <form class="lm-trash-auto" id="lm-trash-auto">
        <label>Automatically remove items deleted more than
          <input type="number" min="0" max="3650" step="1" id="lm-trash-days" value="${days}" class="lm-days" aria-describedby="lm-trash-days-help" />
          days ago</label>
        <button type="submit" class="aug-small-btn">Save</button>
        <span class="lm-muted" id="lm-trash-days-help">0 keeps items until you empty the trash.</span>
      </form>
      ${docs.length + cols.length === 0 ? html`<p class="lm-empty">The trash is empty.</p>` : ''}
      ${cols.length
        ? html`<h3 class="lm-trash-sub">Collections</h3>
          <ul class="lm-trash-list">
            ${cols.map((c) => html`<li class="lm-trash-row">
              <span class="lm-icon" aria-hidden="true">🗀</span>
              <span class="lm-trash-name">${c.name}</span>
              <span class="lm-muted">deleted ${when(c.deleted_at_ms ?? 0)}${left(c.deleted_at_ms ?? 0)}</span>
              <button type="button" class="aug-small-btn" data-restore-col="${c.id}">Restore</button>
              <button type="button" class="aug-small-btn lm-danger" data-purge-col="${c.id}">Delete permanently</button>
            </li>`)}
          </ul>`
        : ''}
      ${docs.length
        ? html`<h3 class="lm-trash-sub">Papers</h3>
          <ul class="lm-trash-list">
            ${docs.map((e) => html`<li class="lm-trash-row">
              <span class="lm-trash-name" title="${e.doc.title}">${e.doc.title}</span>
              <span class="lm-muted">${e.doc.authors_display}${e.doc.year ? ` (${e.doc.year})` : ''} · deleted ${when(e.deletedAtMs)}${left(e.deletedAtMs)}</span>
              <button type="button" class="aug-small-btn" data-restore-doc="${e.doc.id}">Restore to library</button>
              <button type="button" class="aug-small-btn lm-danger" data-purge-doc="${e.doc.id}">Delete permanently</button>
            </li>`)}
          </ul>`
        : ''}
    </div>`);
  host.querySelector('#lm-trash-back')?.addEventListener('click', () => setScope({ kind: 'library' }));
  host.querySelector('#lm-trash-empty')?.addEventListener('click', () => void act.emptyTrash());
  host.querySelector('#lm-trash-auto')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = Number(host.querySelector<HTMLInputElement>('#lm-trash-days')?.value);
    if (!Number.isFinite(v) || v < 0) {
      act.toast('Enter a number of days (0 or more).');
      return;
    }
    updateLibraryModelPrefs({ trashAutoEmptyDays: Math.min(3650, Math.round(v)) });
    act.toast(v > 0 ? `Items in the trash are removed ${Math.round(v)} days after they were deleted.` : 'Items stay in the trash until you empty it.');
    act.rerender();
  });
  host.querySelectorAll<HTMLButtonElement>('[data-restore-doc]').forEach((b) => b.addEventListener('click', () => void act.restoreDocs([b.dataset.restoreDoc!])));
  host.querySelectorAll<HTMLButtonElement>('[data-purge-doc]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (await askConfirm('Delete permanently?', 'The paper, its annotations and its place in collections are removed for good. This cannot be undone.', 'Delete permanently')) await act.purgeDocs([b.dataset.purgeDoc!]);
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-restore-col]').forEach((b) =>
    b.addEventListener('click', async () => {
      const restored = await restoreCollection(b.dataset.restoreCol!);
      if (restored) act.toast('Restored the collection.');
      if (restored || !act.native()) act.rerender();
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-purge-col]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!(await askConfirm('Delete collection permanently?', 'The collection and its trashed subcollections are removed for good. Their papers stay in the library.', 'Delete permanently'))) return;
      const purged = await purgeCollection(b.dataset.purgeCol!);
      if (purged || !act.native()) act.rerender();
    })
  );
}
