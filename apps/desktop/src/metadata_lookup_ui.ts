// "Look up details" dialog: shows what Crossref and OpenAlex hold for a document next to what the
// library holds, with the source of every value, and applies only the fields the user ticks.

import { html, safeUrl, setHtml } from './html_util';
import { lookupReferenceDetails, type LookupInput, type LookupOutcome } from './metadata_resolve';
import {
  mergeWorks,
  proposeChanges,
  SOURCE_LABEL,
  type CurrentDetails,
  type FieldChange,
  type MergedWork,
} from './metadata_resolve_core';
import { openStudioModal } from './ui_modal';

export interface LookupDialogOpts {
  docTitle: string;
  current: CurrentDetails;
  /** Reads the PDF (may be slow); resolves to the lookup input. */
  buildInput: () => Promise<LookupInput>;
  onApply: (changes: FieldChange[], merged: MergedWork) => void;
  /** Start with this DOI or search instead of the record's own details. */
  initialManual?: string;
}

interface DialogState {
  phase: 'reading' | 'searching' | 'done';
  outcome: LookupOutcome | null;
  merged: MergedWork | null;
  changes: FieldChange[];
  ticked: Set<string>;
  manual: string;
}

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

function short(s: string, n = 160): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

export function openReferenceLookupDialog(opts: LookupDialogOpts): void {
  const st: DialogState = { phase: 'reading', outcome: null, merged: null, changes: [], ticked: new Set(), manual: opts.initialManual?.trim() ?? '' };

  const choose = (merged: MergedWork | null) => {
    st.merged = merged;
    st.changes = merged ? proposeChanges(opts.current, merged) : [];
    st.ticked = new Set(st.changes.filter((c) => c.fillsGap || st.outcome?.score === 1).map((c) => c.field));
  };

  const run = async (handle: { rerender: () => void }, manual?: string) => {
    st.phase = manual ? 'searching' : 'reading';
    handle.rerender();
    const input: LookupInput = manual ? { title: '', authors: '', year: null, doi: null } : await opts.buildInput();
    st.phase = 'searching';
    handle.rerender();
    st.outcome = await lookupReferenceDetails({ ...input, manual });
    choose(st.outcome.merged);
    st.phase = 'done';
    handle.rerender();
  };

  const handle = openStudioModal({
    id: 'reference-lookup-modal',
    title: `Look up details: ${short(opts.docTitle, 70)}`,
    width: '860px',
    render: (body, h) => {
      const o = st.outcome;
      const status =
        st.phase === 'reading'
          ? 'Reading the PDF for a DOI…'
          : st.phase === 'searching'
            ? 'Asking Crossref and OpenAlex…'
            : !o
              ? ''
              : o.status === 'matched'
                ? `Matched through ${o.via}${o.score < 1 ? ` (title match ${pct(o.score)})` : ''}.`
                : o.status === 'choose'
                  ? `No clear match for ${o.via}. Pick the right work below, or search with a DOI.`
                  : o.status === 'unreachable'
                    ? 'Crossref and OpenAlex could not be reached. Nothing was changed.'
                    : `Neither service knows a work for ${o.via}. Try a DOI or a shorter title.`;
      setHtml(body, html`
        <div class="ml-root" style="display:flex;flex-direction:column;gap:10px;font-size:13px;">
          <p role="status" aria-live="polite" style="margin:0;">${status}</p>
          ${o?.errors.length ? html`<p style="margin:0;color:var(--q-muted);font-size:12px;">Not available: ${o.errors.join('; ')}</p>` : ''}
          ${
            st.merged && st.changes.length
              ? html`<table class="ml-table" style="width:100%;border-collapse:collapse;">
                  <caption class="sr-only">Proposed changes</caption>
                  <thead><tr style="text-align:left;"><th scope="col"><span class="sr-only">Apply</span></th><th scope="col">Field</th><th scope="col">In your library</th><th scope="col">Found</th></tr></thead>
                  <tbody>
                    ${st.changes.map(
                      (c) => html`<tr style="border-top:1px solid var(--q-verydark);vertical-align:top;">
                        <td style="padding:4px;"><input type="checkbox" data-ml-field="${c.field}" aria-label="Apply ${c.label}" ${st.ticked.has(c.field) ? 'checked' : ''}/></td>
                        <th scope="row" style="padding:4px;font-weight:600;white-space:nowrap;">${c.label}</th>
                        <td style="padding:4px;color:var(--q-muted);" title="${c.current}">${c.current ? short(c.current) : html`<em>empty</em>`}</td>
                        <td style="padding:4px;" title="${c.proposed}">${short(c.proposed, c.field === 'abstract' ? 320 : 160)} <span class="od-src-chip">${SOURCE_LABEL[c.source]}</span></td>
                      </tr>`
                    )}
                  </tbody>
                </table>`
              : st.merged
                ? html`<p style="margin:0;">Your record already matches ${SOURCE_LABEL[st.merged.from.title ?? 'crossref']} for every field it holds.</p>`
                : ''
          }
          ${
            st.merged
              ? html`<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:12px;">
                  ${st.merged.citedBy !== null ? html`<span>Cited by ${st.merged.citedBy} (largest count reported)</span>` : ''}
                  ${safeUrl(st.merged.oaPdfUrl) ? html`<a class="aug-small-btn" href="${safeUrl(st.merged.oaPdfUrl)}" target="_blank" rel="noopener noreferrer">Open-access PDF ↗</a>` : ''}
                  ${safeUrl(st.merged.url) ? html`<a class="aug-small-btn" href="${safeUrl(st.merged.url)}" target="_blank" rel="noopener noreferrer">Publisher page ↗</a>` : ''}
                </div>`
              : ''
          }
          ${
            o && o.candidates.length && o.status !== 'matched'
              ? html`<ol class="ml-cands" style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px;">
                  ${o.candidates.map(
                    (c, i) => html`<li>
                      <strong>${c.work.title}</strong>
                      <div style="font-size:12px;color:var(--q-muted);">${c.work.authors.slice(0, 3).join('; ')}${c.work.authors.length > 3 ? ' et al.' : ''} · ${c.work.venue || '—'} · ${c.work.year ?? 'n.d.'}${c.work.doi ? html` · doi:${c.work.doi}` : ''} · <span class="od-src-chip">${SOURCE_LABEL[c.work.source]}</span> · similarity ${pct(c.score)}</div>
                      <button type="button" class="aug-small-btn" data-ml-pick="${i}">This is the one</button>
                    </li>`
                  )}
                </ol>`
              : ''
          }
          <form id="ml-manual" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <label for="ml-manual-q">Search with a DOI or title</label>
            <input id="ml-manual-q" value="${st.manual}" placeholder="10.1177/… or the article title" style="flex:1 1 240px;min-width:0;padding:5px;" />
            <button type="submit" class="aug-small-btn" ${st.phase !== 'done' ? 'disabled' : ''}>Search</button>
          </form>
          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <button type="button" class="aug-small-btn" data-ml-cancel>Close</button>
            <button type="button" class="aug-small-btn primary" data-ml-apply ${st.merged && st.ticked.size ? '' : 'disabled'}>Apply ${st.ticked.size} field${st.ticked.size === 1 ? '' : 's'}</button>
          </div>
          <p style="margin:0;font-size:11px;color:var(--q-muted);">Only the title, authors, year or DOI of this record (or a DOI printed in its PDF) are sent, to api.crossref.org and api.openalex.org. Values come from those services as they are; nothing is filled in by guesswork.</p>
        </div>`);

      body.querySelectorAll<HTMLInputElement>('[data-ml-field]').forEach((cb) =>
        cb.addEventListener('change', () => {
          if (cb.checked) st.ticked.add(cb.dataset.mlField!);
          else st.ticked.delete(cb.dataset.mlField!);
          h.rerender();
        })
      );
      body.querySelectorAll<HTMLButtonElement>('[data-ml-pick]').forEach((b) =>
        b.addEventListener('click', () => {
          const c = o?.candidates[Number(b.dataset.mlPick)];
          if (!c) return;
          if (c.work.doi) {
            st.manual = c.work.doi;
            void run(h, c.work.doi);
          } else {
            choose(mergeWorks([c.work]));
            h.rerender();
          }
        })
      );
      body.querySelector('#ml-manual')?.addEventListener('submit', (e) => {
        e.preventDefault();
        st.manual = (body.querySelector<HTMLInputElement>('#ml-manual-q')?.value ?? '').trim();
        if (st.manual) void run(h, st.manual);
      });
      body.querySelector('[data-ml-cancel]')?.addEventListener('click', () => h.close());
      body.querySelector('[data-ml-apply]')?.addEventListener('click', () => {
        if (!st.merged) return;
        opts.onApply(
          st.changes.filter((c) => st.ticked.has(c.field)),
          st.merged
        );
        h.close();
      });
    },
  });
  handle.rerender();
  void run(handle, st.manual || undefined);
}
