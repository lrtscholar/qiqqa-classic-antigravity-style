// "Rename files from item data": a preview table (old name → new name, one checkbox per file),
// then the renames, then Undo. Linked files are renamed on disk only when the user ticks that
// option and confirms; stored files keep their new name for opening in other apps and exports.

import { isTauriRuntime, type DocRecord } from './bridge';
import { attachmentHost, attachmentsOf, primaryFileNameOf, renameAttachment, renameLinkedFile, type AttachmentRecord } from './attachments_core';
import { loadFileRenamePrefs } from './attachment_prefs';
import { planRenames, type RenameRow } from './file_rename_plan';
import { html, setHtml } from './html_util';
import { askConfirm } from './library_tree_ui';
import { parseRenameTemplate, renameFieldsOf, renderRenameTemplate } from './rename_template';
import { openStudioModal } from './ui_modal';

export interface Applied {
  row: RenameRow;
  ok: boolean;
  error?: string;
  /** For undo: the attachment as it was (stored/linked), or the old primary name. */
  before?: AttachmentRecord;
  oldPrimary?: string | undefined;
}

function buildRows(docs: DocRecord[], includeExtras: boolean): RenameRow[] {
  const h = attachmentHost();
  const t = parseRenameTemplate(loadFileRenamePrefs().template);
  return planRenames(
    docs.map((d) => {
      const ex = h.getExtra(d);
      return {
        docId: d.id,
        title: d.title,
        primaryName: d.doc_kind === 'vanilla' ? null : primaryFileNameOf(d, ex),
        primaryExt: d.doc_kind.startsWith('epub') ? 'epub' : 'pdf',
        extras: attachmentsOf(d.id),
        stem: renderRenameTemplate(t, renameFieldsOf(d, ex)),
      };
    }),
    includeExtras
  );
}

/** Applies one planned rename (also used by the rename after an edit). */
export async function applyRenameRow(row: RenameRow, docs: Map<string, DocRecord>): Promise<Applied> {
  const h = attachmentHost();
  let error = '';
  const report = (m: string) => (error = m);
  if (row.target.kind === 'primary') {
    const doc = docs.get(row.target.docId);
    if (!doc) return { row, ok: false, error: 'the item is gone' };
    const ex = h.getExtra(doc);
    const oldPrimary = ex.primaryFileName;
    ex.primaryFileName = row.to;
    return { row, ok: true, oldPrimary };
  }
  const a = row.target.attachment;
  const r = a.kind === 'linked' ? await renameLinkedFile(a, row.to, report) : await renameAttachment(a, { fileName: row.to }, report);
  return r.ok ? { row, ok: true, before: a } : { row, ok: false, error: error || r.error };
}

/** Puts back the names a batch of renames changed (newest first); returns how many. */
export async function undoRenames(applied: Applied[], docs: Map<string, DocRecord>): Promise<number> {
  const h = attachmentHost();
  let n = 0;
  for (const a of [...applied].reverse()) {
    if (!a.ok) continue;
    if (a.row.target.kind === 'primary') {
      const doc = docs.get(a.row.target.docId);
      if (doc) {
        h.getExtra(doc).primaryFileName = a.oldPrimary;
        n++;
      }
      continue;
    }
    const before = a.before!;
    const cur = attachmentsOf(before.doc_id).find((x) => x.id === before.id) ?? before;
    const r = before.kind === 'linked' ? await renameLinkedFile(cur, before.file_name, h.toast) : await renameAttachment(cur, { fileName: before.file_name }, h.toast);
    if (r.ok) n++;
  }
  h.saveExtras();
  return n;
}

/** Opens the preview for the given records. */
export function openRenameFromMetadataDialog(docs: DocRecord[]): void {
  const h = attachmentHost();
  const byId = new Map(docs.map((d) => [d.id, d]));
  let includeExtras = false;
  let renameOnDisk = false;
  let rows = buildRows(docs, includeExtras);
  let picked = new Set(rows.map((_, i) => i).filter((i) => !rows[i].unchanged));
  let applied: Applied[] | null = null;
  let busy = false;
  const template = loadFileRenamePrefs().template;
  openStudioModal({
    id: 'att-rename-batch',
    title: `Rename files from item data (${docs.length} item${docs.length === 1 ? '' : 's'})`,
    width: '920px',
    render: (body, handle) => {
      const active = rows.filter((r, i) => picked.has(i) && !r.unchanged && (!r.onDisk || renameOnDisk));
      setHtml(body, html`<div class="att-form">
        <p class="att-note">Template: <code>${template}</code> (change it in Settings → Files and attachments).</p>
        <label class="att-check"><input type="checkbox" id="rn-extras" ${includeExtras ? 'checked' : ''} ${applied ? 'disabled' : ''} /> Also rename the items' other files (supplements are left alone by default)</label>
        ${isTauriRuntime() && rows.some((r) => r.onDisk)
          ? html`<label class="att-check"><input type="checkbox" id="rn-disk" ${renameOnDisk ? 'checked' : ''} ${applied ? 'disabled' : ''} /> Rename linked files on disk (${String(rows.filter((r) => r.onDisk).length)} file(s); you will be asked to confirm)</label>`
          : ''}
        <div class="att-table-wrap"><table class="att-table"><thead><tr><th scope="col">Rename</th><th scope="col">Item</th><th scope="col">Now</th><th scope="col">New name</th>${applied ? html`<th scope="col">Result</th>` : ''}</tr></thead><tbody>
          ${rows.map((r, i) => {
            const res = applied?.find((a) => a.row === r);
            return html`<tr><td><input type="checkbox" data-rn-pick="${String(i)}" aria-label="Rename ${r.from}" ${picked.has(i) && !r.unchanged ? 'checked' : ''} ${r.unchanged || applied || (r.onDisk && !renameOnDisk) ? 'disabled' : ''} /></td>
              <td>${r.itemTitle.slice(0, 60)}</td><td>${r.from || '(no name)'}${r.onDisk ? ' (linked)' : ''}</td><td>${r.unchanged ? html`<span class="att-note">unchanged</span>` : r.to}</td>
              ${applied ? html`<td>${res ? (res.ok ? html`<span class="att-ok">Renamed</span>` : html`<span class="att-bad">${res.error ?? 'failed'}</span>`) : ''}</td>` : ''}</tr>`;
          })}
          ${rows.length ? '' : html`<tr><td colspan="4" class="att-note">Nothing to rename: these items have no files, or the template gives an empty name for them.</td></tr>`}
        </tbody></table></div>
        <div class="lm-actions">
          <button type="button" class="aug-small-btn" id="rn-close">Close</button>
          ${applied
            ? html`<button type="button" class="aug-small-btn" id="rn-undo" ${busy ? 'disabled' : ''}>Undo these renames</button>`
            : html`<button type="button" class="aug-small-btn primary" id="rn-apply" ${active.length && !busy ? '' : 'disabled'}>Rename ${String(active.length)} file(s)</button>`}
        </div>
      </div>`);
      body.querySelector('#rn-close')?.addEventListener('click', () => handle.close());
      body.querySelector<HTMLInputElement>('#rn-extras')?.addEventListener('change', (e) => {
        includeExtras = (e.target as HTMLInputElement).checked;
        rows = buildRows(docs, includeExtras);
        picked = new Set(rows.map((_, i) => i).filter((i) => !rows[i].unchanged));
        handle.rerender();
      });
      body.querySelector<HTMLInputElement>('#rn-disk')?.addEventListener('change', (e) => {
        renameOnDisk = (e.target as HTMLInputElement).checked;
        handle.rerender();
      });
      body.querySelectorAll<HTMLInputElement>('[data-rn-pick]').forEach((c) =>
        c.addEventListener('change', () => {
          const i = Number(c.dataset.rnPick);
          if (c.checked) picked.add(i);
          else picked.delete(i);
          handle.rerender();
        })
      );
      body.querySelector('#rn-apply')?.addEventListener('click', async () => {
        const onDisk = active.filter((r) => r.onDisk);
        if (onDisk.length && !(await askConfirm('Rename files on disk?', `${onDisk.length} linked file(s) will be renamed in their folders (for example "${onDisk[0].from}" → "${onDisk[0].to}"). Other programs that point at the old names will not find them. You can undo this from this dialog.`, 'Rename on disk'))) return;
        busy = true;
        handle.rerender();
        const out: Applied[] = [];
        for (const r of active) out.push(await applyRenameRow(r, byId));
        h.saveExtras();
        applied = out;
        busy = false;
        const ok = out.filter((a) => a.ok).length;
        h.toast(`Renamed ${ok} file${ok === 1 ? '' : 's'}${ok < out.length ? `; ${out.length - ok} failed (see the dialog)` : ''}.`);
        h.rerender();
        handle.rerender();
      });
      body.querySelector('#rn-undo')?.addEventListener('click', async () => {
        if (!applied) return;
        busy = true;
        handle.rerender();
        const n = await undoRenames(applied, byId);
        h.toast(`Undid ${n} rename${n === 1 ? '' : 's'}.`);
        applied = null;
        busy = false;
        rows = buildRows(docs, includeExtras);
        picked = new Set(rows.map((_, i) => i).filter((i) => !rows[i].unchanged));
        h.rerender();
        handle.rerender();
      });
    },
  });
}
