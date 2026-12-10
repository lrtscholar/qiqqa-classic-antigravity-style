// Duplicate merge dialog (Zotero "Merge items", JabRef "Merge entries"): pick the record to keep;
// it takes the fields it lacks, every tag, the best rating, and the other citekeys as aliases.

import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { html, setHtml, type SafeHtml } from './html_util';
import { openStudioModal } from './ui_modal';
import { annotationCount, hasFile, isEpub, pickDefaultKeep, planDuplicateMerge, type MergePlan } from './library_dupes_core';
import { ensureBrowserPdfBytes } from './browser_library_store';

const FIELD_LABELS: Record<string, string> = {
  authors_display: 'Authors',
  year: 'Year',
  venue: 'Publication',
  doi: 'DOI',
  abstract_text: 'Abstract',
  volume: 'Volume',
  number: 'Issue',
  pages: 'Pages',
  publisher: 'Publisher',
};

/** The note for copies whose file could not be compared with the kept one (they stay unmerged). */
export function uncheckedNoteMarkup(unchecked: DocRecord[]): SafeHtml {
  if (!unchecked.length) return html``;
  const keys = (docs: DocRecord[]) => docs.map((d) => `@${d.citekey}`).join(', ');
  const stays = (n: number) => (n === 1 ? 'that copy stays' : 'those copies stay');
  const epubs = unchecked.filter(isEpub);
  const pdfs = unchecked.filter((d) => !isEpub(d));
  return html`<div role="status" class="dm-unchecked">
    ${pdfs.length
      ? html`<p>
          The PDF of ${keys(pdfs)} could not be read from this browser's storage, so it can't be compared with the kept file.
          If it still can't be read when you merge, ${stays(pdfs.length)} in the library.
        </p>`
      : ''}
    ${epubs.length ? html`<p>The EPUB of ${keys(epubs)} can't be compared with the kept file in this browser, so ${stays(epubs.length)} in the library.</p>` : ''}
  </div>`;
}

/** Shown while the stored files are read and compared. */
export function comparingMarkup(count: number): SafeHtml {
  return html`<p role="status" class="dm-comparing">Comparing the files of ${String(count)} copies…</p>
    <div class="zi-actions">
      <button class="aug-small-btn" id="dm-cancel">Cancel</button>
    </div>`;
}

/**
 * Opens the merge dialog at once with "Comparing files…" (aria-busy), then loads the stored PDFs
 * (browser build) and shows the plan, so two copies of the same PDF are recognised as the same
 * file and their annotations move with their positions. Resolves once the plan is shown, or the
 * dialog was closed while comparing.
 */
export async function openDuplicateMergeDialog(opts: {
  docs: DocRecord[];
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  onMerge: (plan: MergePlan, others: DocRecord[]) => void;
  /** Loads a record's stored PDF into memory (defaults to this browser's storage; a no-op on desktop). */
  loadPdf?: (d: DocRecord) => Promise<unknown>;
  /** The modal to show the dialog in (tests pass a recording one). */
  openModal?: typeof openStudioModal;
}): Promise<void> {
  const loadPdf = opts.loadPdf ?? ensureBrowserPdfBytes;
  let comparing = true;
  let closed = false;
  let keepId = '';
  let confirmedLoss = false;
  const handle = (opts.openModal ?? openStudioModal)({
    id: 'lc-dup-merge',
    title: `Merge ${opts.docs.length} copies of the same paper`,
    width: '760px',
    onClose: () => {
      closed = true;
    },
    render: (body, handle) => {
      if (comparing) {
        body.setAttribute('aria-busy', 'true');
        setHtml(body, comparingMarkup(opts.docs.length));
        body.querySelector('#dm-cancel')?.addEventListener('click', () => handle.close());
        return;
      }
      body.removeAttribute('aria-busy');
      const keep = opts.docs.find((d) => d.id === keepId) ?? opts.docs[0];
      const others = opts.docs.filter((d) => d.id !== keep.id);
      const plan = planDuplicateMerge(keep, others, opts.getExtra);
      const fileFrom = others.find((d) => d.id === plan.fileFromId);
      const lossDocs = others.filter((d) => plan.differentFileIds.includes(d.id) && !plan.uncheckedFileIds.includes(d.id) && hasFile(d));
      const uncheckedDocs = others.filter((d) => plan.uncheckedFileIds.includes(d.id));
      const filled = [...Object.keys(plan.fill), ...Object.keys(plan.extraFill)].map((k) => FIELD_LABELS[k] ?? k);
      setHtml(
        body,
        html`
          <fieldset style="border:none;margin:0 0 8px;padding:0;">
            <legend style="font-weight:700;margin-bottom:4px;">Keep which record?</legend>
            ${opts.docs.map((d) => {
              const ann = annotationCount(opts.getExtra(d));
              return html`<label style="display:flex;gap:8px;align-items:flex-start;padding:5px;border:1px solid var(--q-verydark);margin-bottom:4px;border-radius:4px;cursor:pointer;">
                <input type="radio" name="dm-keep" value="${d.id}" ${d.id === keep.id ? 'checked' : ''} />
                <span>
                  <strong>${d.title}</strong><br />
                  <span style="font-size:12px;color:var(--q-muted);">${[d.authors_display, d.year ? String(d.year) : '', d.venue, d.doi ?? '', `@${d.citekey}`, !hasFile(d) ? 'no file' : d.doc_kind === 'pdf' ? 'PDF' : 'EPUB', `${ann} annotation${ann === 1 ? '' : 's'}`]
                    .filter(Boolean)
                    .join(' · ')}</span>
                </span>
              </label>`;
            })}
          </fieldset>
          <div style="background:var(--q-verylight);border:1px solid var(--q-verydark);padding:8px;border-radius:4px;font-size:12.5px;line-height:1.55;">
            <div><strong>Fills in:</strong> ${filled.length ? filled.join(', ') : 'nothing (the kept record already has every field)'}</div>
            <div><strong>Tags after merge:</strong> ${plan.tags.join('; ') || '(none)'}</div>
            <div><strong>Rating:</strong> ${plan.rating ? '★'.repeat(plan.rating) : 'none'}${plan.isFavourite ? ' · favourite' : ''}</div>
            <div><strong>Citekey kept:</strong> @${keep.citekey}${plan.aliases.length ? html`; old keys saved as BibLaTeX <code>ids</code> aliases: ${plan.aliases.map((a) => `@${a}`).join(', ')}` : ''}</div>
            ${fileFrom ? html`<div><strong>File:</strong> the kept record has no file, so it takes the ${fileFrom.doc_kind === 'pdf' ? 'PDF' : 'EPUB'} from @${fileFrom.citekey}.</div>` : ''}
            <div><strong>Annotations:</strong> ${plan.annotationsMoved} move across with their page positions${plan.annotationsAsText ? `; ${plan.annotationsAsText} made on a different file are copied into the kept record's comments as text (ink drawings can't be copied)` : ''}.</div>
            <div><strong>Removed afterwards:</strong> ${others.length} record${others.length === 1 ? '' : 's'}.</div>
          </div>
          ${uncheckedNoteMarkup(uncheckedDocs)}
          ${lossDocs.length
            ? html`<div role="alert" style="margin-top:8px;padding:8px;border:1px solid var(--q-danger, #b3261e);border-radius:4px;font-size:12.5px;">
                <strong>${lossDocs.map((d) => `@${d.citekey}`).join(', ')} ha${lossDocs.length === 1 ? 's' : 've'} a different file from the one you keep.</strong>
                Merging removes ${lossDocs.length === 1 ? 'that file' : 'those files'} from the library. Export ${lossDocs.length === 1 ? 'it' : 'them'} first if you need ${lossDocs.length === 1 ? 'it' : 'them'}, or keep that record instead.
                <label style="display:flex;gap:6px;align-items:center;margin-top:6px;cursor:pointer;">
                  <input type="checkbox" id="dm-confirm-loss" ${confirmedLoss ? 'checked' : ''} /> Remove the different file${lossDocs.length === 1 ? '' : 's'} and merge
                </label>
              </div>`
            : ''}
          <div style="display:flex;justify-content:flex-end;gap:6px;margin-top:10px;">
            <button class="aug-small-btn" id="dm-cancel">Cancel</button>
            <button class="aug-small-btn primary" id="dm-merge" ${lossDocs.length && !confirmedLoss ? 'disabled' : ''}>Merge into the kept record</button>
          </div>`
      );
      body.querySelectorAll<HTMLInputElement>('input[name="dm-keep"]').forEach((r) =>
        r.addEventListener('change', () => {
          keepId = r.value;
          confirmedLoss = false;
          handle.rerender();
          body.querySelector<HTMLInputElement>(`input[name="dm-keep"][value="${CSS.escape(keepId)}"]`)?.focus();
        })
      );
      body.querySelector<HTMLInputElement>('#dm-confirm-loss')?.addEventListener('change', (e) => {
        confirmedLoss = (e.target as HTMLInputElement).checked;
        const btn = body.querySelector<HTMLButtonElement>('#dm-merge');
        if (btn) btn.disabled = !confirmedLoss;
      });
      body.querySelector('#dm-cancel')?.addEventListener('click', () => handle.close());
      body.querySelector('#dm-merge')?.addEventListener('click', () => {
        handle.close();
        opts.onMerge(plan, others);
      });
    },
  });
  // A file that can't be read stays 'unknown' and is reported in the plan, never as "different".
  await Promise.allSettled(opts.docs.map((d) => loadPdf(d)));
  if (closed) return;
  comparing = false;
  keepId = pickDefaultKeep(opts.docs, opts.getExtra)?.id ?? opts.docs[0]?.id ?? '';
  handle.rerender();
  handle.body.querySelector<HTMLInputElement>('input[name="dm-keep"]:checked')?.focus();
}
