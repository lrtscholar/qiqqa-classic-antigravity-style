// Settings → Files and attachments: the file-name template (with live preview and syntax help),
// renaming of newly saved files, the linked-attachment base directory (desktop), custom
// full-text resolvers, and whole-library tools (Find full text, rename files, check files).
// Also the file check dialog: missing linked files, missing stored files, orphaned files in
// Folio's content store, and the largest items.

import { desktopStep, invokeDesktop, isTauriRuntime, pickNativeFolder, type DocRecord } from './bridge';
import { DESKTOP_ONLY_FILES, attachmentHost, formatBytes, loadAttachmentIndex } from './attachments_core';
import {
  loadAttachmentBaseDir,
  loadFileRenamePrefs,
  loadFullTextPrefs,
  saveAttachmentBaseDir,
  saveFileRenamePrefs,
  saveFullTextPrefs,
  validateResolverUrl,
} from './attachment_prefs';
import { openRenameFromMetadataDialog } from './file_rename_ui';
import { openFindFullTextDialog } from './fulltext_ui';
import { html, setHtml } from './html_util';
import { askConfirm } from './library_tree_ui';
import { DEFAULT_RENAME_TEMPLATE, RENAME_VARIABLES, parseRenameTemplate, renameFieldsOf, renderRenameTemplate, withExtension } from './rename_template';
import { openStudioModal } from './ui_modal';

export function mountFilesSettings(el: HTMLElement): void {
  const h = attachmentHost();
  let draft = loadFileRenamePrefs().template;
  let resolverError = '';
  let saved = '';
  const sample = (): DocRecord | undefined => h.docs().find((d) => d.authors_display && d.year) ?? h.docs()[0];
  const render = () => {
    const prefs = loadFileRenamePrefs();
    const parsed = parseRenameTemplate(draft);
    const doc = sample();
    const preview = parsed.ok && doc ? withExtension(renderRenameTemplate(parsed, renameFieldsOf(doc, h.getExtra(doc))), 'pdf', '(empty)') : '';
    const base = loadAttachmentBaseDir();
    const resolvers = loadFullTextPrefs().resolvers;
    setHtml(el, html`<div class="att-form">
      <h4>File names</h4>
      <label>File-name template<textarea id="fs-tpl" spellcheck="false" aria-describedby="fs-tpl-help">${draft}</textarea></label>
      ${parsed.ok
        ? html`<div class="att-tpl-preview" aria-live="polite">${doc ? html`Example (“${doc.title.slice(0, 50)}”): <strong>${preview}</strong>` : 'Add a paper to see an example.'}</div>`
        : html`<p class="att-bad" role="alert">${parsed.error}</p>`}
      <details id="fs-tpl-help"><summary>Template syntax</summary>
        <p class="att-note"><code>{variable|option=value}</code> inserts item data; <code>[ … ]</code> is dropped whole when a variable inside it is empty; <code>\\{</code> <code>\\[</code> <code>\\|</code> write the characters themselves.</p>
        <p class="att-note">Variables: ${RENAME_VARIABLES.join(', ')}.</p>
        <p class="att-note">Options: case=lower|upper|title|sentence|snake|kebab|camel, prefix=, suffix= (only when the value is not empty), words=N, chars=N, sep= (replaces spaces). Names (author, authors, editors, creators): max=N, etal=, join=, and=, form=family|initials|full|family-initials.</p>
        <p class="att-note">Examples: <code>${DEFAULT_RENAME_TEMPLATE}</code> · <code>{citekey}</code> · <code>{year}_{authors|max=3|form=family|join=_|and=_|etal=_etal}_{title|words=6|case=snake}</code> · <code>[{journalabbr} ]{year} {shorttitle}</code></p>
      </details>
      <label class="att-check"><input type="checkbox" id="fs-auto" ${prefs.renameNewFiles ? 'checked' : ''} /> Name files saved from the web (browser extension, Find full text) and the first file added to an item with this template. Files already in the library keep their names.</label>
      <label class="att-check"><input type="checkbox" id="fs-on-edit" ${prefs.renameOnEdit ? 'checked' : ''} /> Rename files when an item's details change: files named with this template follow the new details. Stored files are renamed at once; linked files on disk only after you confirm. Files you named yourself keep their names.</label>
      <div class="lm-actions"><button type="button" class="aug-small-btn" id="fs-tpl-reset">Use the default</button><button type="button" class="aug-small-btn primary" id="fs-tpl-save" ${parsed.ok ? '' : 'disabled'}>Save template</button><span class="att-note" role="status">${saved}</span></div>

      <h4>Linked files</h4>
      ${isTauriRuntime()
        ? html`<p class="att-note">Linked attachment base directory: files inside it are recorded relative to it, so links keep working when the folder moves or when another computer has the same folder elsewhere. It cannot be inside Folio's data folder.</p>
          <div class="att-actions"><code>${base || '(not set: links are absolute paths)'}</code>
            <button type="button" class="aug-small-btn" id="fs-base">Choose…</button>${base ? html`<button type="button" class="aug-small-btn" id="fs-base-clear">Clear</button><button type="button" class="aug-small-btn" id="fs-relink">Find moved files in it</button>` : ''}</div>`
        : html`<p class="att-note">${DESKTOP_ONLY_FILES}</p>`}

      <h4>Find full text</h4>
      <p class="att-note">Your own resolvers are asked after OpenAlex, Unpaywall, arXiv / PubMed Central and the item URL. Use an https address with <code>{doi}</code> where the DOI goes, for a service that returns the PDF itself (for example your library's open-access link resolver).</p>
      <ul class="att-resolvers">${resolvers.map((r, i) => html`<li><strong>${r.name}</strong><code>${r.url}</code><button type="button" class="aug-small-btn" data-fs-rm="${String(i)}" aria-label="Remove ${r.name}">Remove</button></li>`)}
        ${resolvers.length ? '' : html`<li class="att-note">No custom resolvers.</li>`}</ul>
      <form class="att-actions" id="fs-res-form"><input type="text" id="fs-res-name" class="lm-ask-input" placeholder="Name" aria-label="Resolver name" /><input type="text" id="fs-res-url" class="lm-ask-input" placeholder="https://resolver.example/pdf?doi={doi}" aria-label="Resolver address" /><button type="submit" class="aug-small-btn">Add resolver</button></form>
      ${resolverError ? html`<p class="att-bad" role="alert">${resolverError}</p>` : ''}

      <h4>Whole library</h4>
      <div class="att-actions">
        <button type="button" class="aug-small-btn" id="fs-ft-all">Find full text for items without a file…</button>
        <button type="button" class="aug-small-btn" id="fs-rn-all">Rename all files from item data…</button>
        ${isTauriRuntime() ? html`<button type="button" class="aug-small-btn" id="fs-check">Check files…</button>` : ''}
      </div>
    </div>`);
    const tpl = el.querySelector<HTMLTextAreaElement>('#fs-tpl');
    tpl?.addEventListener('input', () => {
      draft = tpl.value;
      saved = '';
      const pos = tpl.selectionStart;
      render();
      const again = el.querySelector<HTMLTextAreaElement>('#fs-tpl');
      again?.focus();
      again?.setSelectionRange(pos, pos);
    });
    el.querySelector('#fs-tpl-reset')?.addEventListener('click', () => {
      draft = DEFAULT_RENAME_TEMPLATE;
      render();
    });
    el.querySelector('#fs-tpl-save')?.addEventListener('click', () => {
      if (saveFileRenamePrefs({ ...loadFileRenamePrefs(), template: draft })) saved = 'Saved. Existing files keep their names until you rename them.';
      render();
    });
    el.querySelector<HTMLInputElement>('#fs-auto')?.addEventListener('change', (e) => {
      saveFileRenamePrefs({ ...loadFileRenamePrefs(), renameNewFiles: (e.target as HTMLInputElement).checked });
    });
    el.querySelector<HTMLInputElement>('#fs-on-edit')?.addEventListener('change', (e) => {
      saveFileRenamePrefs({ ...loadFileRenamePrefs(), renameOnEdit: (e.target as HTMLInputElement).checked });
    });
    el.querySelector('#fs-base')?.addEventListener('click', async () => {
      const dir = await pickNativeFolder('Linked attachment base directory');
      if (!dir) return;
      saveAttachmentBaseDir(dir);
      h.toast(`Linked files under ${dir} are now recorded relative to it.`);
      render();
    });
    el.querySelector('#fs-base-clear')?.addEventListener('click', () => {
      saveAttachmentBaseDir('');
      h.toast('Cleared the base directory. Links saved relative to it show as missing until you set it again.');
      render();
    });
    el.querySelector('#fs-relink')?.addEventListener('click', () => void relinkMoved());
    el.querySelectorAll<HTMLButtonElement>('[data-fs-rm]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = loadFullTextPrefs();
        p.resolvers.splice(Number(b.dataset.fsRm), 1);
        saveFullTextPrefs(p);
        render();
      })
    );
    el.querySelector('#fs-res-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = el.querySelector<HTMLInputElement>('#fs-res-name')?.value.trim() || 'Custom resolver';
      const url = el.querySelector<HTMLInputElement>('#fs-res-url')?.value.trim() ?? '';
      const err = validateResolverUrl(url);
      resolverError = err ?? '';
      if (!err) {
        const p = loadFullTextPrefs();
        p.resolvers.push({ name: name.slice(0, 80), url });
        saveFullTextPrefs(p);
      }
      render();
    });
    el.querySelector('#fs-ft-all')?.addEventListener('click', () => openFindFullTextDialog(h.docs().filter((d) => d.doc_kind === 'vanilla'), 'items without a file'));
    el.querySelector('#fs-rn-all')?.addEventListener('click', () => openRenameFromMetadataDialog(h.docs()));
    el.querySelector('#fs-check')?.addEventListener('click', () => openFileCheckDialog());
  };
  render();
}

async function relinkMoved(): Promise<void> {
  const h = attachmentHost();
  const base = loadAttachmentBaseDir();
  if (!base) return;
  const found = await desktopStep<[string, string][]>('find_moved_linked_files', { libraryId: h.libraryId(), baseDir: base }, 'look for moved files', h.toast);
  if (!found.ok) return;
  if (!found.value.length) return h.toast('No missing linked file was found under the base directory by its name.');
  if (!(await askConfirm('Relink moved files?', `${found.value.length} missing linked file(s) were found under ${base} with the same name (for example ${found.value[0][1]}). Relink them?`, 'Relink all'))) return;
  let n = 0;
  for (const [id, path] of found.value) {
    const r = await desktopStep('relink_attachment', { attachmentId: id, path, baseDir: base }, 'relink the file', h.toast);
    if (r.ok) n++;
  }
  await loadAttachmentIndex(h.libraryId());
  h.toast(`Relinked ${n} file${n === 1 ? '' : 's'}.`);
  h.rerender();
}

interface IntegrityItem {
  doc_id: string;
  attachment_id: string | null;
  title: string;
  path: string;
}

interface IntegrityReport {
  missing_linked: IntegrityItem[];
  missing_stored: IntegrityItem[];
  orphan_blobs: { hash: string; ext: string; size_bytes: number }[];
  orphan_bytes: number;
  library_bytes: number;
  per_doc: { doc_id: string; files: number; bytes: number }[];
}

/** Desktop: the file check (missing files, orphaned files, sizes) with fixes. */
export function openFileCheckDialog(): void {
  const h = attachmentHost();
  let report: IntegrityReport | null = null;
  let busy = true;
  const titleOf = (id: string) => h.docs().find((d) => d.id === id)?.title ?? '(item not in this view)';
  openStudioModal({
    id: 'att-check',
    title: 'Check files',
    width: '860px',
    render: (body, handle) => {
      if (busy && !report) {
        setHtml(body, html`<p role="status">Checking the library's files…</p>`);
        void invokeDesktop<IntegrityReport>('scan_attachment_integrity', { libraryId: h.libraryId(), baseDir: loadAttachmentBaseDir() || null }).then((r) => {
          busy = false;
          report = r;
          if (body.isConnected) handle.rerender();
        });
        return;
      }
      if (!report) {
        setHtml(body, html`<p class="att-bad" role="alert">The check could not run (the library could not be read).</p>`);
        return;
      }
      const r = report;
      const largest = [...r.per_doc].sort((a, b) => b.bytes - a.bytes).slice(0, 10);
      setHtml(body, html`<div class="att-form">
        <p>Files of this library take ${formatBytes(r.library_bytes) || '0 B'} in Folio's store. ${String(r.missing_linked.length)} linked file(s) missing, ${String(r.missing_stored.length)} stored file(s) missing, ${String(r.orphan_blobs.length)} orphaned file(s) (${formatBytes(r.orphan_bytes) || '0 B'}).</p>
        <h4>Missing linked files</h4>
        ${r.missing_linked.length
          ? html`<ul class="att-list">${r.missing_linked.map((m) => html`<li class="att-row is-missing"><span class="att-title">${m.title} · ${titleOf(m.doc_id).slice(0, 60)}</span><span class="att-meta">${m.path}</span></li>`)}</ul>
            <p class="att-note">Use Locate… in the item's Attachments section, or set the base directory and use "Find moved files in it" in Settings → Files and attachments.</p>`
          : html`<p class="att-note">None.</p>`}
        <h4>Missing stored files</h4>
        ${r.missing_stored.length
          ? html`<ul class="att-list">${r.missing_stored.map((m) => html`<li class="att-row is-missing"><span class="att-title">${m.title}</span><span class="att-meta">${m.attachment_id ? 'Attachment' : 'Primary file'} · not in the store yet: it comes with the next sync from the device that added it.</span></li>`)}</ul>`
          : html`<p class="att-note">None.</p>`}
        <h4>Orphaned files</h4>
        ${r.orphan_blobs.length
          ? html`<p class="att-note">Files in Folio's store that no item, attachment or recording uses (left by older versions or by items deleted on another device).</p>
            <button type="button" class="aug-small-btn" id="ck-orphans">Delete ${String(r.orphan_blobs.length)} orphaned file(s) (${formatBytes(r.orphan_bytes)})</button>`
          : html`<p class="att-note">None.</p>`}
        <h4>Largest items</h4>
        <div class="att-table-wrap"><table class="att-table"><thead><tr><th scope="col">Item</th><th scope="col">Files</th><th scope="col">Size</th></tr></thead><tbody>
          ${largest.map((s) => html`<tr><td>${titleOf(s.doc_id).slice(0, 80)}</td><td>${String(s.files)}</td><td>${formatBytes(s.bytes)}</td></tr>`)}
        </tbody></table></div>
        <div class="lm-actions"><button type="button" class="aug-small-btn" id="ck-again">Check again</button><button type="button" class="aug-small-btn primary" id="ck-close">Close</button></div>
      </div>`);
      body.querySelector('#ck-close')?.addEventListener('click', () => handle.close());
      body.querySelector('#ck-again')?.addEventListener('click', () => {
        report = null;
        busy = true;
        handle.rerender();
      });
      body.querySelector('#ck-orphans')?.addEventListener('click', async () => {
        if (!(await askConfirm('Delete orphaned files?', `${r.orphan_blobs.length} file(s) (${formatBytes(r.orphan_bytes)}) that nothing in Folio uses are deleted from its store. Each is checked again first.`, 'Delete'))) return;
        const res = await desktopStep<[number, number]>('remove_orphan_blobs', { keys: r.orphan_blobs.map((o) => [o.hash, o.ext]) }, 'delete the orphaned files', h.toast);
        if (res.ok) h.toast(`Deleted ${res.value[0]} orphaned file(s), ${formatBytes(res.value[1]) || '0 B'} freed.`);
        report = null;
        busy = true;
        handle.rerender();
      });
    },
  });
}
