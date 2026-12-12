// The Zotero import report: what came over (counts), what did not (skipped items, saved
// searches that do not translate, attachments not imported yet), with "Save attachments list…"
// and, when linked files are relative to Zotero's base directory, "Choose base folder and import
// again" (the import is repeatable: it updates what it imported before). Each value kept as it is
// in Folio has "Use Zotero's version" and "Keep Folio's", and the section has both for all.

import { html, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';
import { conflictHasNoFingerprint, importConflictLines, importReportLines, importReportWarnings, type ZoteroConflict, type ZoteroImportOutcome } from './zotero_import_core';

/** How many conflicts the report lists (the "for all" buttons still settle every one). */
const CONFLICTS_SHOWN = 500;

export function openZoteroImportReport(
  o: ZoteroImportOutcome,
  conflicts: ZoteroConflict[],
  actions: {
    libraryTitle: string;
    localWarnings: string[];
    saveAttachmentsList: () => void;
    chooseBaseAndReimport: () => Promise<void>;
    openLibrary: () => void;
    /** Settles conflicts: true uses Zotero's version, false keeps Folio's. */
    resolveConflicts: (chosen: ZoteroConflict[], takeZotero: boolean) => Promise<void>;
  }
) {
  const r = o.report;
  const lines = importReportLines(r);
  const warnings = [...importReportWarnings(r), ...actions.localWarnings];
  if (o.attachments_sidecar_error) {
    warnings.push(`Folio could not write the attachments list automatically (${o.attachments_sidecar_error}).`);
  }
  const kept = importConflictLines(conflicts);
  const allOld = conflicts.length > 0 && conflicts.every(conflictHasNoFingerprint);
  const someOld = conflicts.some(conflictHasNoFingerprint);
  const keptNote = allOld
    ? "These differ from Zotero, but they were imported before Folio kept import fingerprints, so Folio cannot tell whether you or Zotero changed them. Folio's version was kept."
    : someOld
      ? "These changed in Zotero since the last import while you had edited them in Folio, or were imported before Folio kept import fingerprints (said on each line). Folio's version was kept."
      : 'These changed in Zotero since the last import, but you had edited them in Folio, so your version was kept.';
  openStudioModal({
    id: 'zotero-import-report',
    title: 'Zotero import report',
    width: '720px',
    render: (body, handle) => {
      setHtml(body, html`
        <div class="zi-report">
          <section aria-labelledby="zi-done-h">
            <h3 id="zi-done-h" class="zi-h">Imported into ${actions.libraryTitle}</h3>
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
                <h3 id="zi-kept-h" class="zi-h">Kept as they are in Folio (${kept.length})</h3>
                <p class="zi-muted">${keptNote}</p>
                <div class="zi-bulk" role="group" aria-label="For all kept values">
                  <button type="button" class="aug-small-btn" id="zi-take-all">Use Zotero's version for all</button>
                  <button type="button" class="aug-small-btn" id="zi-keep-all">Keep Folio's for all</button>
                </div>
                <ul class="zi-conflicts">${kept.slice(0, CONFLICTS_SHOWN).map(
                  (l, i) => html`<li class="zi-conflict">
                    <span class="zi-conflict-text" id="zi-c-${String(i)}">${l}</span>
                    <button type="button" class="aug-small-btn" data-zi-take="${String(i)}" aria-describedby="zi-c-${String(i)}">Use Zotero's version</button>
                    <button type="button" class="aug-small-btn" data-zi-keep="${String(i)}" aria-describedby="zi-c-${String(i)}">Keep Folio's</button>
                  </li>`
                )}</ul>
                ${kept.length > CONFLICTS_SHOWN ? html`<p class="zi-muted">The first ${String(CONFLICTS_SHOWN)} are shown; the buttons for all settle every one.</p>` : ''}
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
        void actions.chooseBaseAndReimport();
      });
      const settle = (chosen: ZoteroConflict[], takeZotero: boolean) => {
        handle.close();
        void actions.resolveConflicts(chosen, takeZotero);
      };
      body.querySelector('#zi-take-all')?.addEventListener('click', () => settle(conflicts, true));
      body.querySelector('#zi-keep-all')?.addEventListener('click', () => settle(conflicts, false));
      body.querySelectorAll<HTMLButtonElement>('[data-zi-take],[data-zi-keep]').forEach((b) =>
        b.addEventListener('click', () => {
          const take = b.dataset.ziTake !== undefined;
          const c = conflicts[Number(take ? b.dataset.ziTake : b.dataset.ziKeep)];
          if (c) settle([c], take);
        })
      );
      body.querySelector('#zi-open')?.addEventListener('click', () => {
        handle.close();
        actions.openLibrary();
      });
    },
  });
}
