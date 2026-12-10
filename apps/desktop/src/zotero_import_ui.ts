// The Zotero import report: what came over (counts), what did not (skipped items, saved
// searches that do not translate, attachments not imported yet), with "Save attachments list…"
// and, when linked files are relative to Zotero's base directory, "Choose base folder and import
// again" (the import is repeatable: it updates what it imported before).

import { html, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';
import { importConflictLines, importReportLines, importReportWarnings, type ZoteroConflict, type ZoteroImportOutcome } from './zotero_import_core';

export function openZoteroImportReport(
  o: ZoteroImportOutcome,
  conflicts: ZoteroConflict[],
  actions: {
    saveAttachmentsList: () => void;
    chooseBaseAndReimport: () => void;
    openLibrary: () => void;
  }
) {
  const r = o.report;
  const lines = importReportLines(r);
  const warnings = importReportWarnings(r);
  const kept = importConflictLines(conflicts);
  openStudioModal({
    id: 'zotero-import-report',
    title: 'Zotero import report',
    width: '720px',
    render: (body, handle) => {
      setHtml(body, html`
        <div class="zi-report">
          <section aria-labelledby="zi-done-h">
            <h3 id="zi-done-h" class="zi-h">Imported</h3>
            <ul class="zi-list">${lines.map((l) => html`<li>${l}</li>`)}</ul>
          </section>
          ${warnings.length
            ? html`<section aria-labelledby="zi-warn-h">
                <h3 id="zi-warn-h" class="zi-h">Not imported</h3>
                <ul class="zi-list">${warnings.map((l) => html`<li>${l}</li>`)}</ul>
              </section>`
            : ''}
          ${kept.length
            ? html`<section aria-labelledby="zi-kept-h">
                <h3 id="zi-kept-h" class="zi-h">Kept as edited in Folio (${kept.length})</h3>
                <p class="zi-muted">These changed in Zotero since the last import, but you had edited them in Folio, so your version was kept.</p>
                <ul class="zi-list">${kept.slice(0, 500).map((l) => html`<li>${l}</li>`)}</ul>
                ${kept.length > 500 ? html`<p class="zi-muted">The first 500 are shown.</p>` : ''}
              </section>`
            : ''}
          ${o.attachments_sidecar_path ? html`<p class="zi-muted">Attachments list saved to <code>${o.attachments_sidecar_path}</code>.</p>` : ''}
          ${r.saved_searches_skipped.length
            ? html`<details class="zi-details"><summary>Saved searches not translated (${r.saved_searches_skipped.length})</summary>
                <ul class="zi-list">${r.saved_searches_skipped.map((s) => html`<li><strong>${s.name}</strong>: ${s.reason}</li>`)}</ul>
              </details>`
            : ''}
          ${r.skipped.length
            ? html`<details class="zi-details"><summary>Skipped (${r.skipped.length})</summary>
                <table class="zi-table" aria-label="Skipped Zotero entries">
                  <thead><tr><th scope="col">Kind</th><th scope="col">Item</th><th scope="col">Reason</th></tr></thead>
                  <tbody>${r.skipped.slice(0, 500).map((s) => html`<tr><td>${s.kind}</td><td>${s.title || s.key}</td><td>${s.reason}</td></tr>`)}</tbody>
                </table>
                ${r.skipped.length > 500 ? html`<p class="zi-muted">The first 500 are shown.</p>` : ''}
              </details>`
            : ''}
          <div class="zi-actions">
            ${o.extra_attachments.length ? html`<button type="button" class="aug-small-btn" id="zi-save-atts">Save attachments list…</button>` : ''}
            ${r.unresolved_linked_files ? html`<button type="button" class="aug-small-btn" id="zi-base">Choose base folder and import again…</button>` : ''}
            <button type="button" class="aug-small-btn primary" id="zi-open">Open library</button>
          </div>
        </div>`);
      body.querySelector('#zi-save-atts')?.addEventListener('click', actions.saveAttachmentsList);
      body.querySelector('#zi-base')?.addEventListener('click', () => {
        handle.close();
        actions.chooseBaseAndReimport();
      });
      body.querySelector('#zi-open')?.addEventListener('click', () => {
        handle.close();
        actions.openLibrary();
      });
    },
  });
}
