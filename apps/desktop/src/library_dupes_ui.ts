// Duplicate merge dialog (Zotero "Merge items", JabRef "Merge entries"): pick the record to keep;
// it takes the fields it lacks, every tag, the best rating, and the other citekeys as aliases.

import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { html, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';
import { planDuplicateMerge, type MergePlan } from './library_dupes_core';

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

export function openDuplicateMergeDialog(opts: {
  docs: DocRecord[];
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  onMerge: (plan: MergePlan, others: DocRecord[]) => void;
}) {
  let keepId = opts.docs[0]?.id ?? '';
  openStudioModal({
    id: 'lc-dup-merge',
    title: `Merge ${opts.docs.length} copies of the same paper`,
    width: '760px',
    render: (body, handle) => {
      const keep = opts.docs.find((d) => d.id === keepId) ?? opts.docs[0];
      const others = opts.docs.filter((d) => d.id !== keep.id);
      const plan = planDuplicateMerge(keep, others, opts.getExtra);
      const filled = [...Object.keys(plan.fill), ...Object.keys(plan.extraFill)].map((k) => FIELD_LABELS[k] ?? k);
      setHtml(
        body,
        html`
          <fieldset style="border:none;margin:0 0 8px;padding:0;">
            <legend style="font-weight:700;margin-bottom:4px;">Keep which record?</legend>
            ${opts.docs.map((d) => {
              const ex = opts.getExtra(d);
              const ann = (ex.highlights?.length ?? 0) + (ex.boxAnnotations?.length ?? 0);
              return html`<label style="display:flex;gap:8px;align-items:flex-start;padding:5px;border:1px solid var(--q-verydark);margin-bottom:4px;border-radius:4px;cursor:pointer;">
                <input type="radio" name="dm-keep" value="${d.id}" ${d.id === keep.id ? 'checked' : ''} />
                <span>
                  <strong>${d.title}</strong><br />
                  <span style="font-size:12px;color:var(--q-muted);">${[d.authors_display, d.year ? String(d.year) : '', d.venue, d.doi ?? '', `@${d.citekey}`, d.doc_kind === 'vanilla' ? 'no file' : d.doc_kind.toUpperCase(), `${ann} annotation${ann === 1 ? '' : 's'}`]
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
            <div><strong>Annotations:</strong> ${plan.highlightsMoved + plan.boxesMoved} from the other copies. They move across when the file is identical; otherwise highlight text is copied into the kept record's comments so page anchors are not misplaced.</div>
            <div><strong>Removed afterwards:</strong> ${others.length} record${others.length === 1 ? '' : 's'}.</div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:6px;margin-top:10px;">
            <button class="aug-small-btn" id="dm-cancel">Cancel</button>
            <button class="aug-small-btn primary" id="dm-merge">Merge into the kept record</button>
          </div>`
      );
      body.querySelectorAll<HTMLInputElement>('input[name="dm-keep"]').forEach((r) =>
        r.addEventListener('change', () => {
          keepId = r.value;
          handle.rerender();
          body.querySelector<HTMLInputElement>(`input[name="dm-keep"][value="${CSS.escape(keepId)}"]`)?.focus();
        })
      );
      body.querySelector('#dm-cancel')?.addEventListener('click', () => handle.close());
      body.querySelector('#dm-merge')?.addEventListener('click', () => {
        handle.close();
        opts.onMerge(plan, others);
      });
    },
  });
}
