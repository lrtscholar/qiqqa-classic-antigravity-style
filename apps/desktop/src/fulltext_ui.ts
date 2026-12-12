// "Find full text" for items already in the library (one, a selection, or the whole library):
// a progress dialog that looks each item up (fulltext_core.ts), downloads the first public PDF
// that passes the checks (public hosts only, at most 36 MB, must start with %PDF), attaches it
// as the item's primary file, and ends with a report: attached, open through your library
// proxy, or not found with the reason. Items that already have a file are never touched.

import { desktopStep, isTauriRuntime, type DocRecord } from './bridge';
import { attachmentHost } from './attachments_core';
import { loadFileRenamePrefs, loadFullTextPrefs } from './attachment_prefs';
import { fieldText, itemOf } from './csl_item';
import { arxivIdFrom, cleanDoi, describeOutcome, findFullText, pmcidFrom, type FullTextCandidate, type FullTextIds, type FullTextOutcome } from './fulltext_core';
import { html, setHtml } from './html_util';
import { downloadOaPdfInBrowser, oaPdfFileName } from './oa_pdf';
import { openExternal } from './open_external';
import { parseRenameTemplate, renameFieldsOf, renderRenameTemplate, withExtension } from './rename_template';
import { loadScholarlyApiSettings } from './scholarly_api_settings';
import { fetchScholarlyJson } from './scholarly_fetch';
import { openStudioModal } from './ui_modal';

/** The identifiers Find Full Text can use for a record. */
export function fullTextIdsOf(doc: DocRecord): FullTextIds {
  const h = attachmentHost();
  const ex = h.getExtra(doc);
  const item = itemOf(doc, ex);
  const custom = new Map((ex.customBibFields ?? []).map((c) => [c.key.toLowerCase(), c.value]));
  const url = fieldText(item, 'URL') || custom.get('url') || null;
  const doi = cleanDoi(doc.doi || fieldText(item, 'DOI'));
  const note = [fieldText(item, 'note'), custom.get('eprint') ? `arXiv: ${custom.get('eprint')}` : '', fieldText(item, 'number')].join('\n');
  return {
    doi,
    arxivId: arxivIdFrom(doi, url, note),
    pmcid: pmcidFrom(fieldText(item, 'PMCID'), custom.get('pmcid') ?? '', fieldText(item, 'note')),
    url,
  };
}

function fileNameFor(doc: DocRecord): string {
  const prefs = loadFileRenamePrefs();
  if (prefs.renameNewFiles) {
    const stem = renderRenameTemplate(parseRenameTemplate(prefs.template), renameFieldsOf(doc, attachmentHost().getExtra(doc)));
    if (stem) return withExtension(stem, 'pdf');
  }
  return oaPdfFileName(doc.citekey);
}

async function downloadInto(doc: DocRecord, c: FullTextCandidate): Promise<{ ok: true } | { ok: false; reason: string }> {
  const h = attachmentHost();
  if (isTauriRuntime()) {
    const name = fileNameFor(doc);
    const r = await desktopStep('attach_open_access_pdf', { docId: doc.id, url: c.url, fileName: name }, 'attach the PDF', () => {});
    if (!r.ok) return { ok: false, reason: r.error.replace(/^citations error: (http fetch error: )?/i, '') };
    if (loadFileRenamePrefs().renameNewFiles) {
      h.getExtra(doc).primaryFileName = name;
      h.saveExtras();
    }
    return { ok: true };
  }
  const r = await downloadOaPdfInBrowser(c.url);
  if (!r.ok) return r;
  const live = h.docs().find((d) => d.id === doc.id);
  if (!live || live.doc_kind !== 'vanilla') return { ok: false, reason: 'a file was attached meanwhile; the download was not used' };
  live.doc_kind = 'pdf';
  live.localPdfBytes = r.bytes;
  live.browserStoredPdf = false;
  if (!(await h.persistDoc(live))) return { ok: false, reason: 'the PDF could not be saved in this browser' };
  if (loadFileRenamePrefs().renameNewFiles) {
    h.getExtra(live).primaryFileName = fileNameFor(live);
    h.saveExtras();
  }
  return { ok: true };
}

interface Row {
  doc: DocRecord;
  outcome: FullTextOutcome | null;
}

/** Runs Find Full Text over `docs` with a progress dialog and a results report. */
export function openFindFullTextDialog(docs: DocRecord[], scopeLabel?: string): void {
  const h = attachmentHost();
  const rows: Row[] = docs.map((doc) => ({ doc, outcome: doc.doc_kind !== 'vanilla' ? { status: 'skipped', reason: 'Already has a file' } : null }));
  const todo = rows.filter((r) => !r.outcome);
  let stopped = false;
  let running = false;
  let done = 0;
  const prefs = loadFullTextPrefs();
  const email = loadScholarlyApiSettings().contactEmail;
  const proxy = h.proxies().find((p) => p.loginPrefix) ?? null;
  openStudioModal({
    id: 'att-fulltext',
    title: `Find full text${scopeLabel ? ` · ${scopeLabel}` : ''}`,
    width: '860px',
    onClose: () => {
      stopped = true;
    },
    render: (body, handle) => {
      const counts = {
        attached: rows.filter((r) => r.outcome?.status === 'attached').length,
        browser: rows.filter((r) => r.outcome?.status === 'open-in-browser').length,
        missing: rows.filter((r) => r.outcome?.status === 'not-found').length,
        skipped: rows.filter((r) => r.outcome?.status === 'skipped').length,
      };
      const order = ['OpenAlex', 'Unpaywall', 'arXiv / PubMed Central', 'the item URL', ...prefs.resolvers.map((r) => r.name), ...(proxy ? [`your library proxy (${proxy.proxyHost}, opened in your browser)`] : [])];
      setHtml(body, html`<div class="att-form">
        <p class="att-note">Looks in order at ${order.join(', ')}. Only public open-access copies are downloaded, and only real PDFs (at most 36 MB) are attached. Items that already have a file are skipped.${email ? '' : ' Unpaywall is skipped until you set a contact email in Settings → Scholarly lookups.'}</p>
        <progress class="att-progress" max="${String(Math.max(1, todo.length))}" value="${String(done)}" aria-label="Progress"></progress>
        <p role="status">${running ? `Looking up ${done + 1} of ${todo.length}…` : done ? `Done: ${counts.attached} attached, ${counts.browser} to open through your proxy, ${counts.missing} not found, ${counts.skipped} skipped.` : `${todo.length} item${todo.length === 1 ? '' : 's'} to look up, ${counts.skipped} skipped.`}</p>
        <div class="att-table-wrap"><table class="att-table"><thead><tr><th scope="col">Item</th><th scope="col">Result</th></tr></thead><tbody>
          ${rows.map((r, i) => html`<tr><td>${r.doc.title.slice(0, 90)}</td><td>${r.outcome
            ? html`<span class="${r.outcome.status === 'attached' ? 'att-ok' : r.outcome.status === 'not-found' ? 'att-bad' : ''}">${describeOutcome(r.outcome)}</span>${r.outcome.status === 'open-in-browser' ? html` <button type="button" class="aug-small-btn" data-ft-proxy="${String(i)}">Open via proxy</button>` : ''}`
            : running ? 'Waiting…' : ''}</td></tr>`)}
        </tbody></table></div>
        <div class="lm-actions">
          ${running ? html`<button type="button" class="aug-small-btn" id="ft-stop">Stop</button>` : html`<button type="button" class="aug-small-btn" id="ft-close">Close</button>`}
          ${!running && !done && todo.length ? html`<button type="button" class="aug-small-btn primary" id="ft-start">Find full text</button>` : ''}
        </div>
      </div>`);
      body.querySelector('#ft-close')?.addEventListener('click', () => handle.close());
      body.querySelector('#ft-stop')?.addEventListener('click', () => {
        stopped = true;
      });
      body.querySelectorAll<HTMLButtonElement>('[data-ft-proxy]').forEach((b) =>
        b.addEventListener('click', () => {
          const o = rows[Number(b.dataset.ftProxy)].outcome;
          if (o?.status === 'open-in-browser') void openExternal(o.url);
        })
      );
      body.querySelector('#ft-start')?.addEventListener('click', async () => {
        running = true;
        handle.rerender();
        for (const r of todo) {
          if (stopped) break;
          r.outcome = await findFullText(
            fullTextIdsOf(r.doc),
            { fetchJson: (u) => fetchScholarlyJson(u), contactEmail: email, resolvers: prefs.resolvers, proxy },
            (c) => downloadInto(r.doc, c),
            () => stopped
          );
          done++;
          if (body.isConnected) handle.rerender();
        }
        running = false;
        for (const r of todo) if (!r.outcome) r.outcome = { status: 'skipped', reason: 'Stopped before this item' };
        if (rows.some((r) => r.outcome?.status === 'attached')) {
          if (isTauriRuntime()) await h.hydrate();
          h.rerender();
        }
        if (body.isConnected) handle.rerender();
        const attached = rows.filter((r) => r.outcome?.status === 'attached').length;
        h.toast(`Find full text: ${attached} PDF${attached === 1 ? '' : 's'} attached of ${todo.length} looked up.`);
      });
    },
  });
}

