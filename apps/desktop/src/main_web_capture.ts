// Browser build: receives an article from the "Save to Folio" bookmarklet (see web_capture.ts),
// asks the user, and saves it as a reference in this browser's library.

import { setToast, state } from './app_state';
import { shell } from './app_shell';
import { isTauriRuntime, type DocRecord } from './bridge';
import { saveBrowserLibraryNow } from './browser_library';
import { html, safeUrl, setHtml } from './html_util';
import { openReferenceLookup } from './main_metadata_lookup';
import { newId } from './new_id';
import { openStudioModal } from './ui_modal';
import { CAPTURE_PREFIX, parseCaptureHash, type WebCapture } from './web_capture';

function citekeyFor(c: WebCapture): string {
  const fam = (c.authors[0] ?? '').split(',')[0].split(/\s+/).pop() ?? '';
  const word = c.title.toLowerCase().split(/\s+/).map((w) => w.replace(/[^a-z0-9]/g, '')).find((w) => w.length > 3) ?? '';
  return `${fam.toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '') || 'ref'}${c.year ?? ''}${word}`;
}

function toAuthorsDisplay(authors: string[]): string {
  // Citation tags give "Family, Given" or "Given Family"; keep each as the page wrote it.
  return authors.join('; ');
}

function saveCapture(c: WebCapture, thenLookUp: boolean): void {
  const existing = c.doi ? state.docs.find((d) => (d.doi ?? '').toLowerCase() === c.doi.toLowerCase()) : undefined;
  if (existing) {
    state.selectedDocId = existing.id;
    setToast(`"${existing.title.slice(0, 50)}" is already in your library (same DOI).`);
    shell.renderApp();
    return;
  }
  const doc: DocRecord = {
    id: newId('web'),
    doc_kind: 'vanilla',
    title: c.title,
    authors_display: toAuthorsDisplay(c.authors),
    year: c.year,
    venue: c.venue,
    reading_stage: 'Unread',
    rating: 0,
    is_favourite: false,
    page_or_spine_cnt: 0, // a reference without a file: no pages to count
    citekey: citekeyFor(c),
    doi: c.doi || null,
    tags: ['web-capture'],
    auto_tags: [],
    abstract_text: c.abstract,
    excerpt_html: '',
    portals: [],
  };
  state.docs.unshift(doc);
  if (c.url) {
    // The page it came from goes into the BibTeX as url (a custom field the user can edit).
    shell.getDocExtra(doc).customBibFields?.push({ key: 'url', value: c.url });
    shell.saveDocExtrasToStorage();
  }
  state.selectedDocId = doc.id;
  setToast(`Saving "${c.title.slice(0, 50)}"…`);
  shell.renderApp();
  void saveBrowserLibraryNow().then((r) =>
    setToast(
      r.saved
        ? `Saved "${c.title.slice(0, 50)}" to your library in this browser.`
        : `Added "${c.title.slice(0, 50)}" to this tab, but NOT saved in this browser (${r.reason}). Export it before closing the tab.`
    )
  );
  if (thenLookUp) openReferenceLookup(doc);
}

function askToSave(c: WebCapture): void {
  openStudioModal({
    id: 'web-capture-modal',
    title: 'Save this article to your library?',
    width: '640px',
    render: (body, h) => {
      setHtml(body, html`
        <div style="display:flex;flex-direction:column;gap:8px;font-size:13px;">
          <strong>${c.title}</strong>
          <span>${c.authors.slice(0, 6).join('; ')}${c.authors.length > 6 ? ' et al.' : ''}</span>
          <span style="color:var(--q-muted);">${c.venue || 'Venue not on the page'} · ${c.year ?? 'year not on the page'}${c.doi ? html` · doi:${c.doi}` : ''}</span>
          ${c.url ? html`<span style="font-size:12px;">From <a href="${safeUrl(c.url)}" target="_blank" rel="noopener noreferrer">${c.url.slice(0, 90)}</a></span>` : ''}
          ${safeUrl(c.pdfUrl) ? html`<span style="font-size:12px;">The page links a PDF: <a href="${safeUrl(c.pdfUrl)}" target="_blank" rel="noopener noreferrer">open it</a>, download it, and drop it on Folio to attach it.</span>` : ''}
          <p style="margin:0;font-size:12px;color:var(--q-muted);">Only save pages you opened yourself. This came from a bookmark link, and nothing has been saved yet.</p>
          <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
            <button type="button" class="aug-small-btn" data-wc-cancel>Don't save</button>
            <button type="button" class="aug-small-btn" data-wc-save>Save</button>
            <button type="button" class="aug-small-btn primary" data-wc-save-lookup>Save and look up details</button>
          </div>
        </div>`);
      body.querySelector('[data-wc-cancel]')?.addEventListener('click', () => h.close());
      body.querySelector('[data-wc-save]')?.addEventListener('click', () => {
        h.close();
        saveCapture(c, false);
      });
      body.querySelector('[data-wc-save-lookup]')?.addEventListener('click', () => {
        h.close();
        saveCapture(c, true);
      });
    },
  }).rerender();
}

function takeCaptureFromHash(): void {
  if (!window.location.hash.startsWith(CAPTURE_PREFIX)) return;
  const c = parseCaptureHash(window.location.hash);
  // Clear the fragment so a reload does not ask again.
  history.replaceState(null, '', window.location.pathname + window.location.search);
  if (c) askToSave(c);
  else setToast('The bookmark sent nothing Folio could read (no title on that page).');
}

/** Browser build: handle a capture in the address now, and whenever the bookmarklet reuses this tab. */
export function installWebCaptureHandler(): void {
  if (isTauriRuntime()) return;
  window.name = window.name || 'folio-studio';
  takeCaptureFromHash();
  window.addEventListener('hashchange', takeCaptureFromHash);
}
