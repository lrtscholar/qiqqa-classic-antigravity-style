// Open an archive without mounting untrusted document ids or annotations into
// the current library. The browser may save it as a new, isolated catalog.
import { isChapterSource } from './source_metadata';
import type { DocRecord } from './bridge';
import { bundleMatches, type BundleArchive } from './bundle_archive';
import { itemOf } from './csl_item';
import { downloadBlobFile } from './home_pro_util';
import { html, setHtml } from './html_util';
import { icon } from './icons';
import { openStudioModal } from './ui_modal';
import { formError, paperLabel, paperTitle, plural } from './research_shared';
import { loadResearchLayout, sourceLocator } from './research_project';

export function openBundlePreview(bundle: BundleArchive, saveToBrowser?: () => Promise<void>) {
  const { title, docs, extras } = bundle;
  const suffix = title.replace(/[\\/:*?"<>|]/g, '-').slice(0, 110);
  openStudioModal({
    id: 'bundle-preview', title: 'Bundle library', width: '940px',
    render: (body, modal) => {
      body.classList.add('rs-scope', 'rs-dialog', 'rs-bundle');
      body.dataset.accent = loadResearchLayout().accent;
      setHtml(body, html`<div class="rs-form">
        <h2>${title}</h2>
        <p>${plural(docs.length, 'reference')} · Read-only preview. Books and PDFs are separate. Your open library stays unchanged.</p>
        <label>Search references and annotations<input type="search" data-bundle-search placeholder="Title, author, tags, passage or note"></label>
        <p role="status" data-count></p>
        <div class="rs-archive">
          <div class="rs-archive-list" data-list></div>
          <article aria-label="Reference details" tabindex="0" data-detail></article>
        </div>
        <div class="rs-actions">
          <button class="rs-button" data-close>Close</button>
          <button class="rs-button" data-export>${icon('export', 15)} Export matches as CSL-JSON</button>
          ${saveToBrowser && docs.length > 0 && html`<button class="rs-button is-primary" data-save>Save all in a new browser library</button>`}
        </div>
        ${saveToBrowser && docs.length > 0 && html`<small>Saving copies reference details, reading notes, highlights and box text. It keeps the original bundle intact.</small>`}
        <p class="rs-error" role="alert" data-rs-error hidden></p>
      </div>`);
      const query = body.querySelector<HTMLInputElement>('[data-bundle-search]')!;
      const list = body.querySelector<HTMLElement>('[data-list]')!;
      const details = body.querySelector<HTMLElement>('[data-detail]')!;
      const count = body.querySelector<HTMLElement>('[data-count]')!;
      const output = body.querySelector<HTMLButtonElement>('[data-export]')!;
      let found = docs;
      let index = 0;
      let limit = 60;
      function display(doc?: DocRecord) {
        if (!doc) {
          details.textContent = docs.length ? 'No match. Try fewer words.' : 'This bundle contains no personal references.';
          return;
        }
        const note = extras[doc.id];
        const chapter = isChapterSource(doc);
        setHtml(details, html`<h3>${paperTitle(doc)}</h3>
          <p>${paperLabel(doc)}</p>
          <p>${[doc.citekey && `@${doc.citekey}`, doc.doi, ...doc.tags].filter(Boolean).join(' · ')}</p>
          ${doc.abstract_text && html`<h4>Abstract</h4><p>${doc.abstract_text}</p>`}
          ${note?.comments && html`<h4>Reading note</h4><p>${note.comments}</p>`}
          ${(note?.highlights ?? []).map((m) => html`<h4>Highlight · ${sourceLocator(m.page, chapter)}</h4>
            <blockquote>${m.text}</blockquote>${m.comment && html`<p>${m.comment}</p>`}`)}
          ${(note?.boxAnnotations ?? []).map((m) => html`<h4>Box note · ${sourceLocator(m.page, chapter)}</h4>
            ${m.extractedText && html`<blockquote>${m.extractedText}</blockquote>`}<p>${m.text}</p>`)}`);
        details.scrollTop = 0;
      }
      function renderList() {
        count.textContent = `${plural(found.length, 'match', 'matches')} of ${docs.length.toLocaleString()}`;
        output.disabled = !found.length;
        setHtml(list, html`${found.slice(0, limit).map((doc, i) =>
          html`<button type="button" data-bundle-item="${i}" aria-current="${String(i === index)}">
            <strong>${paperTitle(doc)}</strong><span>${paperLabel(doc)}</span>
          </button>`)}
          ${found.length > limit && html`<button class="rs-button" data-more>Show more</button>`}`);
        list.querySelectorAll<HTMLButtonElement>('[data-bundle-item]').forEach((button, i) => {
          button.addEventListener('click', () => {
            list.querySelector('[aria-current=true]')?.setAttribute('aria-current', 'false');
            button.setAttribute('aria-current', 'true');
            index = i;
            display(found[i]);
          });
        });
        list.querySelector('[data-more]')?.addEventListener('click', () => {
          const first = limit;
          limit += 60;
          renderList();
          list.querySelector<HTMLButtonElement>(`[data-bundle-item="${first}"]`)?.focus();
        });
        display(found[index]);
      }
      query.addEventListener('input', () => {
        found = bundleMatches(bundle, query.value);
        index = 0;
        limit = 60;
        renderList();
        list.scrollTop = 0;
      });
      output.addEventListener('click', () => {
        try {
          const items = found.map((doc) => ({ ...itemOf(doc, extras[doc.id]), id: doc.id }));
          downloadBlobFile(`${suffix}.csl.json`, JSON.stringify(items, null, 2), 'application/json');
        } catch {
          formError(body, 'Could not export those records. Review their metadata and try again.');
        }
      });
      const save = body.querySelector<HTMLButtonElement>('[data-save]');
      if (save && saveToBrowser) save.addEventListener('click', async () => {
        save.disabled = true;
        try {
          await saveToBrowser();
          modal.close();
        } catch (error) {
          formError(body, error instanceof Error ? error.message : 'Could not save this bundle.');
          save.disabled = false;
        }
      });
      body.querySelector('[data-close]')!.addEventListener('click', modal.close);
      renderList();
    },
  });
}
