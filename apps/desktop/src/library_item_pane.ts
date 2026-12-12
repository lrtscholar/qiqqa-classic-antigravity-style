// Item pane additions above the properties panel: the retraction banner, the item's type, date
// and creators with "Edit item…", the collections the item is in, and two-way related items.
// Also the tag colour dialog and the coloured-dot / emoji decoration of item rows.

import type { DocRecord } from './bridge';
import { CREATOR_ROLES, creatorName, creatorsOf, fieldText, itemOf, itemTypeLabel } from './csl_item';
import { doiUrl } from './doi_url';
import { html, setHtml } from './html_util';
import { openItemEditor } from './item_editor_ui';
import {
  collectionIdsOfDoc,
  getCollection,
  relatedDocIds,
  removeDocsFromCollection,
  setItemsRelated,
  type LibraryScope,
} from './library_collections';
import {
  MAX_COLORED_TAGS,
  TAG_COLOR_PALETTE,
  assignTagColor,
  loadColoredTags,
  tagColorClass as colorClass,
  removeTagColor,
  saveColoredTags,
} from './library_model_prefs';
import { openExternal } from './open_external';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { describeNotice, retractionRecord, statusOf } from './retraction_check';
import { openAddToCollectionDialog, type LibraryModelActions } from './library_tree_ui';
import { openStudioModal } from './ui_modal';
import { mountAttachmentsSection } from './attachments_ui';
import { mountItemPaneLinks } from './library_item_pane_links';

export function mountItemPaneExtras(host: HTMLElement, o: {
  doc: DocRecord;
  allDocs: DocRecord[];
  extra: DocExtraUserMeta;
  act: LibraryModelActions;
  setScope: (s: LibraryScope) => void;
  selectDoc: (id: string) => void;
}) {
  const { doc, act } = o;
  const item = itemOf(doc, o.extra);
  const creators = creatorsOf(item);
  const rec = retractionRecord(doc.doi);
  const status = statusOf(rec);
  const cols = collectionIdsOfDoc(doc.id).map((id) => getCollection(id)).filter((c) => c !== undefined);
  const related = relatedDocIds(doc.id)
    .map((id) => o.allDocs.find((d) => d.id === id))
    .filter((d): d is DocRecord => d !== undefined);
  const roleLabel = (r: string) => CREATOR_ROLES.find((x) => x.id === r)?.label ?? r;
  const flagged = status === 'retracted' || status === 'concern';
  setHtml(host, html`
    <div class="lm-pane">
      ${flagged && rec
        ? html`<div class="lm-retracted" role="alert">
            <strong>${status === 'retracted' ? 'This work has been retracted' : 'This work has an expression of concern'}</strong>
            <ul>${rec.notices.map((n) => html`<li>${describeNotice(n)}${n.noticeDoi ? html` · <button type="button" class="q-hyperlink" data-lm-notice="${n.noticeDoi}">Read the notice</button>` : ''}</li>`)}</ul>
            <span class="lm-muted">Checked ${new Date(rec.checkedAt).toLocaleDateString()} with Crossref (which includes Retraction Watch data).</span>
          </div>`
        : ''}
      ${rec && rec.isNoticeFor.length ? html`<p class="lm-muted">This item is itself a ${rec.isNoticeFor.join(' / ').replace(/_/g, ' ')} notice.</p>` : ''}
      <section class="lm-pane-sec" aria-label="Item">
        <div class="lm-pane-head"><span class="lm-pane-title">${itemTypeLabel(item.type)}</span>
          <button type="button" class="aug-small-btn" id="lm-edit-item">Edit item…</button></div>
        <dl class="lm-pane-dl">
          ${fieldText(item, 'issued') ? html`<dt>Date</dt><dd>${fieldText(item, 'issued')}</dd>` : ''}
          ${creators.map((c) => html`<dt>${roleLabel(c.role)}</dt><dd>${creatorName(c)}</dd>`)}
          ${fieldText(item, 'accessed') ? html`<dt>Accessed</dt><dd>${fieldText(item, 'accessed')}</dd>` : ''}
          ${fieldText(item, 'note') ? html`<dt>Extra</dt><dd class="lm-pre">${fieldText(item, 'note')}</dd>` : ''}
        </dl>
      </section>
      <div id="lm-attachments-host"></div>
      <section class="lm-pane-sec" aria-label="Collections">
        <div class="lm-pane-head"><span class="lm-pane-title">Collections (${cols.length})</span>
          <button type="button" class="aug-small-btn" id="lm-add-to-col">Add to collection…</button></div>
        <ul class="lm-chips">
          ${cols.map((c) => html`<li class="lm-chip"><button type="button" class="q-hyperlink" data-lm-goto="${c.id}">${c.name}</button><button type="button" class="lm-chip-x" data-lm-uncol="${c.id}" aria-label="Remove from ${c.name}">✕</button></li>`)}
          ${cols.length ? '' : html`<li class="lm-muted">Unfiled</li>`}
        </ul>
      </section>
      <section class="lm-pane-sec" aria-label="Related">
        <div class="lm-pane-head"><span class="lm-pane-title">Related (${related.length})</span>
          <button type="button" class="aug-small-btn" id="lm-add-related">Add related…</button></div>
        <ul class="lm-chips">
          ${related.map((d) => html`<li class="lm-chip"><button type="button" class="q-hyperlink" data-lm-rel="${d.id}" title="${d.title}">${d.title.slice(0, 70)}</button><button type="button" class="lm-chip-x" data-lm-unrel="${d.id}" aria-label="Unrelate ${d.title.slice(0, 40)}">✕</button></li>`)}
        </ul>
      </section>
      <div id="lm-pane-links"></div>
    </div>`);
  const attHost = host.querySelector<HTMLElement>('#lm-attachments-host');
  if (attHost) mountAttachmentsSection(attHost, doc);
  const linksHost = host.querySelector<HTMLElement>('#lm-pane-links');
  if (linksHost) mountItemPaneLinks(linksHost, { doc, allDocs: o.allDocs, extra: o.extra, act, selectDoc: o.selectDoc });
  host.querySelectorAll<HTMLButtonElement>('[data-lm-notice]').forEach((b) => b.addEventListener('click', () => void openExternal(doiUrl(b.dataset.lmNotice!))));
  host.querySelector('#lm-edit-item')?.addEventListener('click', () => openItemEditor(doc, item, (next) => act.saveItem(doc, next)));
  host.querySelector('#lm-add-to-col')?.addEventListener('click', () => openAddToCollectionDialog([doc], act));
  host.querySelectorAll<HTMLButtonElement>('[data-lm-goto]').forEach((b) => b.addEventListener('click', () => o.setScope({ kind: 'collection', id: b.dataset.lmGoto! })));
  host.querySelectorAll<HTMLButtonElement>('[data-lm-uncol]').forEach((b) =>
    b.addEventListener('click', async () => {
      if ((await removeDocsFromCollection(b.dataset.lmUncol!, [doc.id])) !== null) act.rerender();
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lm-rel]').forEach((b) => b.addEventListener('click', () => o.selectDoc(b.dataset.lmRel!)));
  host.querySelectorAll<HTMLButtonElement>('[data-lm-unrel]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (await setItemsRelated(doc.id, b.dataset.lmUnrel!, false)) act.rerender();
    })
  );
  host.querySelector('#lm-add-related')?.addEventListener('click', () => openRelatePicker([doc], o.allDocs, act));
}

/** Pick papers to relate to the given ones (two-way). */
export function openRelatePicker(docs: DocRecord[], allDocs: DocRecord[], act: Pick<LibraryModelActions, 'rerender' | 'toast'>) {
  const exclude = new Set(docs.map((d) => d.id));
  let query = '';
  openStudioModal({
    id: 'lm-relate',
    title: docs.length === 1 ? `Relate "${docs[0].title.slice(0, 50)}" to…` : `Relate ${docs.length} papers to…`,
    width: '620px',
    render: (body, handle) => {
      const q = query.trim().toLowerCase();
      const hits = allDocs
        .filter((d) => !exclude.has(d.id) && (!q || `${d.title} ${d.authors_display} ${d.year ?? ''} ${d.citekey}`.toLowerCase().includes(q)))
        .slice(0, 60);
      setHtml(body, html`
        <label class="lm-ask-label">Find a paper<input type="search" class="lm-ask-input" id="lm-rel-q" value="${query}" placeholder="Title, author, year or citekey" /></label>
        <ul class="lm-pick-list" role="listbox" aria-label="Papers">
          ${hits.map((d) => html`<li role="none"><button type="button" role="option" class="lm-row" data-rel-pick="${d.id}"><span class="lm-label">${d.title}</span><span class="lm-muted">${d.authors_display.slice(0, 40)}${d.year ? ` (${d.year})` : ''}</span></button></li>`)}
          ${hits.length ? '' : html`<li class="lm-muted">No matching papers.</li>`}
        </ul>
        <div class="lm-actions"><button type="button" class="aug-small-btn" id="lm-rel-cancel">Close</button></div>`);
      const input = body.querySelector<HTMLInputElement>('#lm-rel-q')!;
      input.addEventListener('input', () => {
        query = input.value;
        handle.rerender();
        const again = body.querySelector<HTMLInputElement>('#lm-rel-q');
        again?.focus();
        again?.setSelectionRange(query.length, query.length);
      });
      body.querySelector('#lm-rel-cancel')?.addEventListener('click', () => handle.close());
      body.querySelectorAll<HTMLButtonElement>('[data-rel-pick]').forEach((b) =>
        b.addEventListener('click', async () => {
          let n = 0;
          for (const d of docs) if (await setItemsRelated(d.id, b.dataset.relPick!, true)) n++;
          handle.close();
          if (n) {
            act.toast(`Related ${n === 1 ? 'the paper' : `${n} papers`} to "${allDocs.find((x) => x.id === b.dataset.relPick)?.title.slice(0, 50) ?? ''}" (both ways).`);
            act.rerender();
          }
        })
      );
    },
  });
}

/** Tag colours: up to nine tags with a colour and a position (keys 1–9 toggle them on selected papers). */
export function openTagColorDialog(allTags: string[], onChanged: () => void) {
  let selTag = '';
  let selColor = TAG_COLOR_PALETTE[0].hex;
  let error = '';
  openStudioModal({
    id: 'lm-tag-colors',
    title: 'Tag colours',
    width: '560px',
    render: (body, handle) => {
      const list = loadColoredTags();
      const pos = list.findIndex((t) => t.name.toLowerCase() === selTag.trim().toLowerCase());
      setHtml(body, html`
        <p class="lm-muted">Up to ${MAX_COLORED_TAGS} tags can have a colour. Coloured tags show as dots in the list; press 1–${MAX_COLORED_TAGS} in the list to add or remove the tag at that position on the selected papers. Tags that start with an emoji show as the emoji.</p>
        <ol class="lm-tc-list">
          ${list.map((t, i) => html`<li class="lm-tc-row"><span class="lm-dot ${colorClass(t.color)}" aria-hidden="true"></span><span class="lm-label">${i + 1}. ${t.name}</span>
            <button type="button" class="aug-small-btn" data-tc-edit="${t.name}">Change</button>
            <button type="button" class="aug-small-btn" data-tc-del="${t.name}" aria-label="Remove the colour from ${t.name}">Remove colour</button></li>`)}
          ${list.length ? '' : html`<li class="lm-muted">No coloured tags yet.</li>`}
        </ol>
        <form class="lm-tc-form" id="lm-tc-form">
          <label>Tag<input list="lm-tc-tags" class="lm-ask-input" id="lm-tc-name" value="${selTag}" /></label>
          <datalist id="lm-tc-tags">${allTags.map((t) => html`<option value="${t}"></option>`)}</datalist>
          <fieldset class="lm-tc-palette"><legend>Colour</legend>
            ${TAG_COLOR_PALETTE.map((c, i) => html`<label class="lm-tc-swatch"><input type="radio" name="lm-tc-color" value="${c.hex}" ${c.hex === selColor ? 'checked' : ''} /><span class="lm-dot lm-tc-${i}" aria-hidden="true"></span>${c.label}</label>`)}
          </fieldset>
          <label>Position<select id="lm-tc-pos">${Array.from({ length: Math.min(MAX_COLORED_TAGS, list.length + (pos >= 0 ? 0 : 1)) }, (_, i) => html`<option value="${i + 1}" ${i === (pos >= 0 ? pos : list.length) ? 'selected' : ''}>${i + 1}</option>`)}</select></label>
          ${error ? html`<p class="lm-error" role="alert">${error}</p>` : ''}
          <div class="lm-actions"><button type="button" class="aug-small-btn" id="lm-tc-close">Close</button><button type="submit" class="aug-small-btn primary">Set colour</button></div>
        </form>`);
      body.querySelectorAll<HTMLButtonElement>('[data-tc-edit]').forEach((b) =>
        b.addEventListener('click', () => {
          selTag = b.dataset.tcEdit!;
          selColor = list.find((t) => t.name === selTag)?.color ?? selColor;
          error = '';
          handle.rerender();
        })
      );
      body.querySelectorAll<HTMLButtonElement>('[data-tc-del]').forEach((b) =>
        b.addEventListener('click', () => {
          saveColoredTags(removeTagColor(loadColoredTags(), b.dataset.tcDel!));
          onChanged();
          handle.rerender();
        })
      );
      body.querySelector('#lm-tc-close')?.addEventListener('click', () => handle.close());
      body.querySelector('#lm-tc-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        selTag = body.querySelector<HTMLInputElement>('#lm-tc-name')?.value ?? '';
        selColor = body.querySelector<HTMLInputElement>('input[name="lm-tc-color"]:checked')?.value ?? selColor;
        const position = Number(body.querySelector<HTMLSelectElement>('#lm-tc-pos')?.value ?? 1);
        const res = assignTagColor(loadColoredTags(), selTag, selColor, position);
        if ('error' in res) {
          error = res.error;
        } else {
          error = '';
          saveColoredTags(res);
          selTag = '';
          onChanged();
        }
        handle.rerender();
      });
    },
  });
}
