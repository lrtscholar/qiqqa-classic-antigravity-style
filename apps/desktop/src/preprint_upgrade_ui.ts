// "Check for published version": looks the preprint up (preprint_upgrade_core.ts) and shows a
// review dialog listing every field that would change. Upgrading saves the new item data on the
// same record, so its id, annotations, notes and files stay; the preprint's identifiers go to
// Extra.

import type { DocRecord } from './bridge';
import { itemOf } from './csl_item';
import { html, setHtml } from './html_util';
import type { LibraryModelActions } from './library_tree_ui';
import { findPublishedVersion, upgradedItem, upgradeChanges, type PublishedLookup } from './preprint_upgrade_core';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { fetchScholarlyJson, isNotFound } from './scholarly_fetch';
import { openStudioModal } from './ui_modal';

export function openPreprintUpgrade(doc: DocRecord, extra: DocExtraUserMeta, act: Pick<LibraryModelActions, 'saveItem' | 'toast' | 'rerender'>): void {
  const old = itemOf(doc, extra);
  let result: PublishedLookup | null = null;
  let error = '';
  let saving = false;
  const handle = openStudioModal({
    id: 'lm-preprint-upgrade',
    title: `Published version of "${doc.title.slice(0, 50)}"`,
    width: '720px',
    render: (body, h) => {
      if (!result && !error) {
        setHtml(body, html`<p role="status">Asking Crossref and OpenAlex for a published version…</p>`);
        return;
      }
      if (error || (result && 'none' in result)) {
        setHtml(body, html`<p role="status">${error || (result && 'none' in result ? result.none : '')}</p>
          <div class="lm-actions"><button type="button" class="aug-small-btn" id="pp-close">Close</button></div>`);
        body.querySelector('#pp-close')?.addEventListener('click', () => h.close());
        return;
      }
      const found = (result as { found: Parameters<typeof upgradedItem>[1] }).found;
      const next = upgradedItem(old, found);
      const changes = upgradeChanges(old, next);
      setHtml(body, html`
        <p>Found through ${found.foundVia}; ${found.evidence}. Upgrading keeps this record, its annotations, notes and files, and puts the preprint's identifiers in Extra.</p>
        <table class="lm-diff">
          <thead><tr><th scope="col">Field</th><th scope="col">Now (preprint)</th><th scope="col">After upgrade</th></tr></thead>
          <tbody>${changes.map((c) => html`<tr><th scope="row">${c.label}</th><td class="lm-pre">${c.before || '—'}</td><td class="lm-pre">${c.after || '—'}</td></tr>`)}</tbody>
        </table>
        <div class="lm-actions">
          <button type="button" class="aug-small-btn" id="pp-cancel">Cancel</button>
          <button type="button" class="aug-small-btn primary" id="pp-apply" ${saving ? 'disabled' : ''}>Upgrade to the published version</button>
        </div>`);
      body.querySelector('#pp-cancel')?.addEventListener('click', () => h.close());
      body.querySelector('#pp-apply')?.addEventListener('click', async () => {
        saving = true;
        h.rerender();
        const ok = await act.saveItem(doc, next);
        saving = false;
        if (ok) {
          act.toast(`Upgraded to the published version (${String(next.DOI ?? '')}). The preprint's identifiers are in Extra.`);
          h.close();
          act.rerender();
        } else h.rerender();
      });
    },
  });
  findPublishedVersion(old, (url) => fetchScholarlyJson(url), isNotFound)
    .then((r) => {
      result = r;
    })
    .catch((err) => {
      error = `The lookup failed: ${err instanceof Error ? err.message : String(err)}`;
    })
    .finally(() => handle.rerender());
}
