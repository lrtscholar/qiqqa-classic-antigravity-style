// Reader banner for a retracted paper (or one under an expression of concern), from the cached
// retraction check results (retraction_check.ts). Shown above the page; nothing is fetched here.

import type { DocRecord } from './bridge';
import { doiUrl } from './doi_url';
import { html, setHtml } from './html_util';
import { openExternal } from './open_external';
import { describeNotice, retractionRecord, statusOf } from './retraction_check';

/** Dismissed for this app session, per document. */
const dismissed = new Set<string>();

export function renderReaderRetractionBanner(slot: HTMLElement | null, doc: Pick<DocRecord, 'id' | 'doi'>): void {
  if (!slot) return;
  const rec = retractionRecord(doc.doi);
  const status = statusOf(rec);
  if (!rec || (status !== 'retracted' && status !== 'concern') || dismissed.has(doc.id)) {
    setHtml(slot, html``);
    return;
  }
  const notice = rec.notices.find((n) => n.noticeDoi);
  setHtml(slot, html`
    <div class="lm-retracted reader-retraction-banner" role="alert">
      <strong>${status === 'retracted' ? 'This paper has been retracted.' : 'This paper has an expression of concern.'}</strong>
      ${rec.notices.map((n) => describeNotice(n)).join('; ')}.
      ${notice ? html`<button type="button" class="aug-small-btn" id="pr-retraction-notice">Read the notice</button>` : ''}
      <button type="button" class="aug-small-btn" id="pr-retraction-hide" aria-label="Hide this notice until the app restarts">Hide</button>
    </div>`);
  slot.querySelector('#pr-retraction-notice')?.addEventListener('click', () => {
    if (notice) void openExternal(doiUrl(notice.noticeDoi));
  });
  slot.querySelector('#pr-retraction-hide')?.addEventListener('click', () => {
    dismissed.add(doc.id);
    setHtml(slot, html``);
  });
}
