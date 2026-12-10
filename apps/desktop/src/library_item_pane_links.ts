// More of the item pane (below collections and related items): automatic "cites / cited by"
// links from the cached reference lists (kept apart from the manual related items), likely
// duplicates with "Not a duplicate" and its undo, "I am an author of this item" (My
// publications), "Check the papers this paper cites" for retractions, and "Check for published
// version" for preprints.

import type { DocRecord } from './bridge';
import { citationLinksOf, citationPairs, type RefCache } from './citation_refs_core';
import { fetchReferenceLists, loadRefCache } from './citation_refs';
import { itemOf } from './csl_item';
import { html, setHtml, type SafeHtml } from './html_util';
import { isMyPublication, isNotDuplicatePair, markNotDuplicates, notDuplicatesOf, setMyPublication, unmarkNotDuplicates } from './library_marks';
import { normalizeDoi } from './metadata_resolve_core';
import { openExternal } from './open_external';
import { doiUrl } from './doi_url';
import { preprintIdsOf } from './preprint_upgrade_core';
import { openPreprintUpgrade } from './preprint_upgrade_ui';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { describeNotice } from './retraction_check';
import { checkCitedRetractions, type CitedRetractionReport } from './retraction_cited';
import type { LibraryModelActions } from './library_tree_ui';
import { openStudioModal } from './ui_modal';

let pairsMemo: { docs: DocRecord[]; cache: RefCache; pairs: [string, string][] } | null = null;

function libraryPairs(docs: DocRecord[]): [string, string][] {
  const cache = loadRefCache();
  if (pairsMemo && pairsMemo.docs === docs && pairsMemo.cache === cache) return pairsMemo.pairs;
  const pairs = citationPairs(docs.map((d) => ({ docId: d.id, doi: d.doi })), cache);
  pairsMemo = { docs, cache, pairs };
  return pairs;
}

const busy = new Set<string>();

export function mountItemPaneLinks(host: HTMLElement, o: {
  doc: DocRecord;
  allDocs: DocRecord[];
  extra: DocExtraUserMeta;
  act: LibraryModelActions;
  selectDoc: (id: string) => void;
}) {
  const { doc, act } = o;
  const byId = new Map(o.allDocs.map((d) => [d.id, d]));
  const own = doc.doi ? loadRefCache().byDoi[normalizeDoi(doc.doi)] : undefined;
  const links = citationLinksOf(doc.id, libraryPairs(o.allDocs), !!own);
  const cites = links.cites.map((id) => byId.get(id)).filter((d): d is DocRecord => !!d);
  const citedBy = links.citedBy.map((id) => byId.get(id)).filter((d): d is DocRecord => !!d);
  const partners = act.duplicatePartners(doc.id).map((id) => byId.get(id)).filter((d): d is DocRecord => !!d);
  const notDup = notDuplicatesOf(doc.id).map((id) => byId.get(id)).filter((d): d is DocRecord => !!d);
  const mine = isMyPublication(doc.id);
  const preprint = preprintIdsOf(itemOf(doc, o.extra));
  const chip = (d: DocRecord, attr: string, extra: SafeHtml | string = '') =>
    html`<li class="lm-chip"><button type="button" class="q-hyperlink" ${attr}="${d.id}" title="${d.title}">${d.title.slice(0, 70)}${d.year ? ` (${d.year})` : ''}</button>${extra}</li>`;
  const missingLists = o.allDocs.filter((d) => d.doi && loadRefCache().byDoi[normalizeDoi(d.doi)] === undefined).length;
  setHtml(host, html`
    <div class="lm-pane">
      <section class="lm-pane-sec" aria-label="Citations in your library">
        <div class="lm-pane-head"><span class="lm-pane-title">Cites / cited by (automatic)</span>
          ${doc.doi && missingLists ? html`<button type="button" class="aug-small-btn" id="lm-fetch-refs" title="Fetch the reference lists of ${missingLists} papers with a DOI from OpenAlex">Get reference lists (${missingLists})</button>` : ''}</div>
        ${!doc.doi
          ? html`<p class="lm-muted">Needs a DOI: citation links come from OpenAlex reference lists.</p>`
          : html`
            <p class="lm-muted">From reference lists, not editable. ${links.known ? '' : 'This paper’s own list is not fetched yet, so "cites" may be incomplete.'}</p>
            <div class="lm-sub">Cites (${cites.length})</div>
            <ul class="lm-chips">${cites.map((d) => chip(d, 'data-lm-cite'))}${cites.length ? '' : html`<li class="lm-muted">None in your library.</li>`}</ul>
            <div class="lm-sub">Cited by (${citedBy.length})</div>
            <ul class="lm-chips">${citedBy.map((d) => chip(d, 'data-lm-cite'))}${citedBy.length ? '' : html`<li class="lm-muted">None in your library.</li>`}</ul>`}
      </section>
      ${partners.length || notDup.length
        ? html`<section class="lm-pane-sec" aria-label="Duplicates">
            <div class="lm-pane-head"><span class="lm-pane-title">Duplicates</span>
              ${partners.length > 1 ? html`<button type="button" class="aug-small-btn" id="lm-notdup-all">None of these are duplicates</button>` : ''}</div>
            ${partners.length ? html`<div class="lm-sub">Possible duplicates (${partners.length})</div>
              <ul class="lm-chips">${partners.map((d) => chip(d, 'data-lm-cite', html`<button type="button" class="aug-small-btn" data-lm-notdup="${d.id}">Not a duplicate</button>`))}</ul>` : ''}
            ${notDup.length ? html`<div class="lm-sub">Marked as not duplicates (${notDup.length})</div>
              <ul class="lm-chips">${notDup.map((d) => chip(d, 'data-lm-cite', html`<button type="button" class="lm-chip-x" data-lm-undup="${d.id}" aria-label="Undo: ${d.title.slice(0, 40)} may be a duplicate">✕</button>`))}</ul>` : ''}
          </section>`
        : ''}
      <section class="lm-pane-sec" aria-label="More">
        <label class="lm-opt"><input type="checkbox" id="lm-mypub" ${mine ? 'checked' : ''} /> I am an author of this item (My publications)</label>
        <div class="lm-opt-btns">
          ${doc.doi ? html`<button type="button" class="aug-small-btn" id="lm-check-cited" ${busy.has(doc.id) ? 'disabled' : ''} title="Get this paper's reference list and check the cited works against Crossref's retraction data">Check the papers this paper cites</button>` : ''}
          ${preprint ? html`<button type="button" class="aug-small-btn" id="lm-preprint" title="Ask Crossref and OpenAlex whether this ${preprint.server || 'preprint'} has been published, and review the change">Check for published version</button>` : ''}
        </div>
      </section>
    </div>`);
  host.querySelectorAll<HTMLButtonElement>('[data-lm-cite]').forEach((b) => b.addEventListener('click', () => o.selectDoc(b.dataset.lmCite!)));
  host.querySelector('#lm-fetch-refs')?.addEventListener('click', async () => {
    act.toast('Getting reference lists from OpenAlex…');
    const rep = await fetchReferenceLists(o.allDocs);
    act.toast(rep.error ? `Reference lists: ${rep.found} fetched, then OpenAlex failed (${rep.error}).` : `Reference lists: ${rep.found} of ${rep.asked} found on OpenAlex${rep.notSaved ? ' (not saved on this computer)' : ''}.`);
    act.rerender();
  });
  host.querySelectorAll<HTMLButtonElement>('[data-lm-notdup]').forEach((b) =>
    b.addEventListener('click', () => {
      if (markNotDuplicates([doc.id, b.dataset.lmNotdup!]) || isNotDuplicatePair(doc.id, b.dataset.lmNotdup!)) act.toast('Marked as not duplicates.');
      act.rerender();
    })
  );
  host.querySelector('#lm-notdup-all')?.addEventListener('click', () => {
    const n = markNotDuplicates([doc.id, ...partners.map((d) => d.id)]);
    act.toast(n ? `Marked ${partners.length + 1} papers as different works.` : 'Already marked.');
    act.rerender();
  });
  host.querySelectorAll<HTMLButtonElement>('[data-lm-undup]').forEach((b) =>
    b.addEventListener('click', () => {
      if (unmarkNotDuplicates(doc.id, b.dataset.lmUndup!)) act.toast('The pair can show as duplicates again.');
      act.rerender();
    })
  );
  host.querySelector<HTMLInputElement>('#lm-mypub')?.addEventListener('change', (e) => {
    const on = (e.target as HTMLInputElement).checked;
    if (setMyPublication([doc.id], on)) act.toast(on ? 'Added to My publications.' : 'Removed from My publications.');
    act.rerender();
  });
  host.querySelector('#lm-check-cited')?.addEventListener('click', async () => {
    busy.add(doc.id);
    act.rerender();
    try {
      const rep = await checkCitedRetractions(doc.doi, { onProgress: act.toast });
      openCitedReport(doc, rep);
      act.toast(rep.problem ?? `Checked ${rep.checked} cited works: ${rep.flagged.length} flagged.`);
    } catch (err) {
      act.toast(`The cited works could not be checked: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      busy.delete(doc.id);
      act.rerender();
    }
  });
  host.querySelector('#lm-preprint')?.addEventListener('click', () => openPreprintUpgrade(doc, o.extra, act));
}

function openCitedReport(doc: DocRecord, rep: CitedRetractionReport): void {
  openStudioModal({
    id: 'lm-cited-retractions',
    title: `Retractions among the works "${doc.title.slice(0, 50)}" cites`,
    width: '640px',
    render: (body, handle) => {
      setHtml(body, html`
        ${rep.problem
          ? html`<p>${rep.problem}</p>`
          : html`<p>${rep.cited} references; ${rep.withDoi} with a DOI were checked with Crossref (which includes Retraction Watch data)${rep.notInCrossref ? `, ${rep.notInCrossref} are not in Crossref` : ''}${rep.failed ? `, ${rep.failed} could not be checked` : ''}.</p>
            ${rep.flagged.length
              ? html`<ul class="lm-cited-list">${rep.flagged.map((f) => html`<li><strong>${f.work.title || f.work.doi}</strong>${f.work.year ? ` (${f.work.year})` : ''}
                  <div>${f.notices.map((n) => describeNotice(n)).join('; ')}</div>
                  <button type="button" class="q-hyperlink" data-cited-doi="${f.work.doi}">${f.work.doi}</button></li>`)}</ul>`
              : html`<p>None of the checked works is retracted or under an expression of concern.</p>`}`}
        <div class="lm-actions"><button type="button" class="aug-small-btn" id="lm-cited-close">Close</button></div>`);
      body.querySelectorAll<HTMLButtonElement>('[data-cited-doi]').forEach((b) => b.addEventListener('click', () => void openExternal(doiUrl(b.dataset.citedDoi!))));
      body.querySelector('#lm-cited-close')?.addEventListener('click', () => handle.close());
    },
  });
}
