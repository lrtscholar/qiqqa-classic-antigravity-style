// "Look up by identifier" dialog (Zotero's magic wand, JabRef's "Get bibliographic data"):
// type or paste a DOI, ISBN, PubMed ID or arXiv ID, see the record found next to the one in the
// library field by field, choose per field, then apply. Nothing changes until Apply.

import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import type { ParsedBibRecord } from './bib_formats';
import {
  applyMergeChoices,
  buildMergeRows,
  classifyIdentifier,
  IDENTIFIER_LABELS,
  lookupRequest,
  MERGE_FIELD_LABELS,
  parseLookupReply,
  recordToMergeValues,
  type MergeRow,
  type MergeValues,
} from './identifier_core';
import { fetchScholarlyText } from './scholarly_fetch';
import { html, setHtml } from './html_util';
import { openStudioModal, type StudioModalHandle } from './ui_modal';

export interface IdentifierLookupCtx {
  /** The record to update; null adds the record found as a new reference. */
  doc: DocRecord | null;
  isCurrent: () => boolean;
  initial?: string;
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  onApplied: (doc: DocRecord, changed: string[]) => void;
  onCreate: (rec: ParsedBibRecord) => Promise<void> | void;
  onToast: (msg: string) => void;
}

/** Session cache, so re-opening the dialog for the same identifier needs no second request. */
const cache = new Map<string, ParsedBibRecord>();

export function docToMergeValues(doc: DocRecord, ex: DocExtraUserMeta): MergeValues {
  return {
    title: doc.title,
    authors: doc.authors_display,
    year: doc.year ? String(doc.year) : '',
    venue: doc.venue,
    doi: doc.doi ?? '',
    volume: ex.volume,
    issue: ex.number,
    pages: ex.pages,
    publisher: ex.publisher,
    abstract: doc.abstract_text,
  };
}

export function applyMergeValuesToDoc(doc: DocRecord, ex: DocExtraUserMeta, v: MergeValues) {
  doc.title = v.title;
  doc.authors_display = v.authors;
  const y = Number(v.year);
  doc.year = Number.isFinite(y) && y > 0 ? y : null;
  doc.venue = v.venue;
  doc.doi = v.doi || null;
  doc.abstract_text = v.abstract;
  ex.volume = v.volume;
  ex.number = v.issue;
  ex.pages = v.pages;
  ex.publisher = v.publisher;
}

export async function lookupIdentifier(input: string): Promise<{ ok: true; rec: ParsedBibRecord } | { ok: false; error: string }> {
  const id = classifyIdentifier(input);
  if (!id) return { ok: false, error: 'That is not a DOI, ISBN (with a valid check digit), PubMed ID or arXiv ID.' };
  const key = `${id.kind}:${id.value.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit) return { ok: true, rec: hit };
  const req = lookupRequest(id);
  let body: string;
  try {
    body = await fetchScholarlyText(req.url, { accept: req.accept });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: `The ${IDENTIFIER_LABELS[id.kind]} lookup failed (${msg}). Check the identifier and your connection; nothing was changed.`,
    };
  }
  const rec = parseLookupReply(id, body);
  if (!rec) return { ok: false, error: `No record was found for ${IDENTIFIER_LABELS[id.kind]} ${id.value}.` };
  cache.set(key, rec);
  return { ok: true, rec };
}

export function openIdentifierLookupDialog(ctx: IdentifierLookupCtx) {
  const doc = ctx.doc;
  let input = ctx.initial ?? doc?.doi ?? '';
  let status: { kind: 'idle' } | { kind: 'busy' } | { kind: 'error'; text: string } | { kind: 'found'; rec: ParsedBibRecord; rows: MergeRow[] } = {
    kind: 'idle',
  };

  const checkTarget = (handle: StudioModalHandle) => {
    if (!handle.root.isConnected) return false;
    if (ctx.isCurrent()) return true;
    handle.close();
    ctx.onToast('The selected paper or library changed. Reopen the identifier lookup.');
    return false;
  };
  const run = async (handle: StudioModalHandle) => {
    if (status.kind === 'busy' || !checkTarget(handle)) return;
    const pending = { kind: 'busy' as const };
    status = pending;
    handle.rerender();
    const res = await lookupIdentifier(input);
    if (status !== pending || !checkTarget(handle)) return;
    if (!res.ok) status = { kind: 'error', text: res.error };
    else {
      const current = doc ? docToMergeValues(doc, ctx.getExtra(doc)) : recordToMergeValues({ title: '', authors: [], year: null, venue: '', doi: '', abstract_text: '' });
      status = { kind: 'found', rec: res.rec, rows: buildMergeRows(current, recordToMergeValues(res.rec)) };
    }
    handle.rerender();
    handle.root.querySelector<HTMLElement>('#idl-apply:not([disabled]), #idl-input')?.focus();
  };

  openStudioModal({
    id: 'folio-identifier-lookup',
    title: doc ? `Look up details for "${doc.title.slice(0, 60)}"` : 'Add a reference by identifier',
    width: '860px',
    render: (body, handle) => {
      const kind = classifyIdentifier(input);
      const rows = status.kind === 'found' ? status.rows : [];
      const changes = rows.filter((r) => r.useFound && !r.same).length;
      setHtml(
        body,
        html`
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            <label for="idl-input" style="font-weight:700;">DOI, ISBN, PubMed ID or arXiv ID</label>
            <input id="idl-input" value="${input}" placeholder="10.5465/amr.2009.40631887 · 978-0-262-03384-8 · PMID 31452104 · 2504.10258"
              style="flex:1;min-width:260px;padding:5px 8px;" autocomplete="off" spellcheck="false" />
            <button class="aug-small-btn primary" id="idl-go" ${status.kind === 'busy' || !kind ? 'disabled' : ''}>${status.kind === 'busy' ? 'Looking up…' : 'Look up'}</button>
          </div>
          <div id="idl-kind" style="font-size:12px;color:var(--q-muted);margin:4px 0 10px;" aria-live="polite">
            ${input.trim() ? (kind ? `Recognised as ${IDENTIFIER_LABELS[kind.kind]} ${kind.value}` : 'Not recognised yet') : 'Paste an identifier or a doi.org / arxiv.org / pubmed URL.'}
          </div>
          <div id="idl-result">
          ${status.kind === 'error' ? html`<div role="alert" class="q-closable-banner" style="margin:0 0 8px;">${status.text}</div>` : ''}
          ${status.kind === 'found'
            ? html`
                <div style="display:flex;gap:6px;align-items:center;margin-bottom:6px;flex-wrap:wrap;">
                  <strong>${doc ? 'Choose a value for each field' : 'Record found'}</strong>
                  ${doc
                    ? html`<span style="margin-left:auto;display:inline-flex;gap:4px;">
                        <button class="aug-small-btn" id="idl-all-found">Use all found</button>
                        <button class="aug-small-btn" id="idl-all-mine">Keep all mine</button>
                      </span>`
                    : ''}
                </div>
                <table class="q-merge-table" style="width:100%;border-collapse:collapse;font-size:12.5px;">
                  <thead>
                    <tr style="text-align:left;background:var(--q-light);">
                      <th style="padding:5px 6px;width:120px;">Field</th>
                      ${doc ? html`<th style="padding:5px 6px;">In your library</th>` : ''}
                      <th style="padding:5px 6px;">Found</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${rows.map(
                      (r) => html`
                        <tr style="border-top:1px solid var(--q-verydark);vertical-align:top;" data-idl-row="${r.field}">
                          <th scope="row" style="padding:5px 6px;text-align:left;">${MERGE_FIELD_LABELS[r.field]}${r.same ? html`<div style="font-weight:400;color:var(--q-muted);font-size:11px;">same</div>` : ''}</th>
                          ${doc
                            ? html`<td style="padding:5px 6px;">
                                <label style="display:flex;gap:6px;align-items:flex-start;cursor:pointer;">
                                  <input type="radio" name="idl-${r.field}" value="mine" ${!r.useFound ? 'checked' : ''} ${r.same ? 'disabled' : ''} aria-label="Keep my ${MERGE_FIELD_LABELS[r.field]}" />
                                  <span style="${r.current ? '' : 'color:var(--q-muted);font-style:italic;'}max-height:5.6em;overflow:auto;">${r.current || '(empty)'}</span>
                                </label>
                              </td>`
                            : ''}
                          <td style="padding:5px 6px;">
                            <label style="display:flex;gap:6px;align-items:flex-start;cursor:pointer;">
                              ${doc
                                ? html`<input type="radio" name="idl-${r.field}" value="found" ${r.useFound ? 'checked' : ''} ${r.same || !r.found ? 'disabled' : ''} aria-label="Use the found ${MERGE_FIELD_LABELS[r.field]}" />`
                                : ''}
                              <span style="${r.found ? '' : 'color:var(--q-muted);font-style:italic;'}max-height:5.6em;overflow:auto;">${r.found || '(not in the record found)'}</span>
                            </label>
                          </td>
                        </tr>`
                    )}
                  </tbody>
                </table>
                <div style="display:flex;justify-content:flex-end;gap:6px;margin-top:10px;">
                  <button class="aug-small-btn" data-close-lookup>Cancel</button>
                  ${doc
                    ? html`<button class="aug-small-btn primary" id="idl-apply" ${changes === 0 ? 'disabled' : ''}>Apply ${changes} change${changes === 1 ? '' : 's'}</button>`
                    : html`<button class="aug-small-btn primary" id="idl-apply">Add to library</button>`}
                </div>`
            : ''}
          </div>
        `
      );

      const inp = body.querySelector<HTMLInputElement>('#idl-input')!;
      inp.addEventListener('input', () => {
        input = inp.value;
        status = { kind: 'idle' };
        body.querySelector('#idl-result')?.replaceChildren();
        const k = classifyIdentifier(input);
        const hint = body.querySelector('#idl-kind');
        if (hint) hint.textContent = input.trim() ? (k ? `Recognised as ${IDENTIFIER_LABELS[k.kind]} ${k.value}` : 'Not recognised yet') : '';
        const go = body.querySelector<HTMLButtonElement>('#idl-go');
        if (go) {
          go.disabled = !k;
          go.textContent = 'Look up';
        }
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && classifyIdentifier(input)) {
          e.preventDefault();
          void run(handle);
        }
      });
      body.querySelector('#idl-go')?.addEventListener('click', () => void run(handle));
      body.querySelectorAll<HTMLInputElement>('input[type="radio"][name^="idl-"]').forEach((radio) =>
        radio.addEventListener('change', () => {
          const row = rows.find((r) => `idl-${r.field}` === radio.name);
          if (row) row.useFound = radio.value === 'found';
          const name = radio.name;
          const value = radio.value;
          handle.rerender();
          // Keep keyboard focus on the choice just made (the dialog body is re-rendered).
          body.querySelector<HTMLInputElement>(`input[name="${CSS.escape(name)}"][value="${CSS.escape(value)}"]`)?.focus();
        })
      );
      body.querySelector('#idl-all-found')?.addEventListener('click', () => {
        for (const r of rows) r.useFound = !r.same && !!r.found;
        handle.rerender();
      });
      body.querySelector('#idl-all-mine')?.addEventListener('click', () => {
        for (const r of rows) r.useFound = false;
        handle.rerender();
      });
      body.querySelector('[data-close-lookup]')?.addEventListener('click', () => handle.close());
      body.querySelector('#idl-apply')?.addEventListener('click', async () => {
        if (status.kind !== 'found' || status.rows !== rows || !checkTarget(handle)) return;
        if (!doc) {
          await ctx.onCreate(status.rec);
          handle.close();
          return;
        }
        const ex = ctx.getExtra(doc);
        const before = docToMergeValues(doc, ex);
        const merged = applyMergeChoices(rows, before);
        const changed = rows.filter((r) => r.useFound && !r.same && r.found).map((r) => MERGE_FIELD_LABELS[r.field]);
        applyMergeValuesToDoc(doc, ex, merged);
        ctx.onApplied(doc, changed);
        handle.close();
      });
    },
  });
}
