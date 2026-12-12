// The item pane's Attachments section: the primary file and every extra attachment with Open,
// Show file, Rename, Set as primary, Convert linked ↔ stored, Locate… for missing linked files,
// and Remove (to the item's removed attachments, restorable). Also the library context-menu
// entries for files.

import { desktopStep, isTauriRuntime, pickNativeFiles, pickNativeSavePath, triggerBrowserDownload, type DocRecord } from './bridge';
import {
  DESKTOP_ONLY_FILES,
  addAttachmentBytes,
  addAttachmentPath,
  attachmentHost,
  convertLinkedToStored,
  convertStoredToLinked,
  formatBytes,
  isViewable,
  kindLabel,
  listAttachmentViews,
  openAttachmentExternally,
  primaryFileNameOf,
  purgeAttachment,
  readAttachmentBytes,
  relinkAttachment,
  renameAttachment,
  renameLinkedFile,
  restoreAttachment,
  setAttachmentPrimaryDesktop,
  showAttachmentFile,
  trashAttachment,
  type AttachmentRecord,
  type AttachmentView,
} from './attachments_core';
import { loadFileRenamePrefs } from './attachment_prefs';
import { openAttachmentViewer } from './attachment_viewer';
import { html, setHtml, type SafeHtml } from './html_util';
import { parseRenameTemplate, renameFieldsOf, renderRenameTemplate, withExtension } from './rename_template';
import { openStudioModal } from './ui_modal';
import { openFindFullTextDialog } from './fulltext_ui';
import { openRenameFromMetadataDialog } from './file_rename_ui';

const host = () => attachmentHost();

/** The template name for an item's file with this extension ('' when the template gives nothing). */
export function templateNameFor(doc: DocRecord, ext: string): string {
  const t = parseRenameTemplate(loadFileRenamePrefs().template);
  const stem = renderRenameTemplate(t, renameFieldsOf(doc, host().getExtra(doc)));
  return stem ? withExtension(stem, ext) : '';
}

/** Names a newly captured primary file from the template, when that setting is on and it has none. */
export function nameNewPrimaryFile(doc: DocRecord): boolean {
  if (!loadFileRenamePrefs().renameNewFiles || doc.doc_kind === 'vanilla') return false;
  const ex = host().getExtra(doc);
  if (ex.primaryFileName) return false;
  const name = templateNameFor(doc, doc.doc_kind.startsWith('epub') ? 'epub' : 'pdf');
  if (!name) return false;
  ex.primaryFileName = name;
  host().saveExtras();
  return true;
}

async function afterChange(): Promise<void> {
  if (isTauriRuntime()) await host().hydrate();
  host().rerender();
}

/** Adds files chosen by the user. The first PDF or EPUB of a reference becomes its primary file. */
async function addFiles(doc: DocRecord, linked: boolean): Promise<void> {
  const h = host();
  if (isTauriRuntime()) {
    const paths = await pickNativeFiles({ title: linked ? 'Link files to this item' : 'Add files to this item', multiple: true, extensions: ['*'] });
    if (!paths?.length) return;
    let n = 0;
    for (const p of paths) {
      const isBook = /\.(pdf|epub)$/i.test(p);
      if (!linked && isBook && doc.doc_kind === 'vanilla' && n === 0) {
        const r = await desktopStep('attach_file_to_vanilla', { docId: doc.id, filePath: p }, 'attach the file', h.toast);
        if (r.ok) {
          n++;
          await h.hydrate();
          const fresh = h.docs().find((d) => d.id === doc.id);
          if (fresh) nameNewPrimaryFile(fresh);
          continue;
        }
      }
      const r = await addAttachmentPath(doc.id, h.libraryId(), p, linked, h.toast);
      if (r.ok) n++;
    }
    if (n) h.toast(`${linked ? 'Linked' : 'Added'} ${n} file${n === 1 ? '' : 's'} to "${doc.title.slice(0, 50)}".`);
    await afterChange();
    return;
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.addEventListener('change', async () => {
    const files = [...(input.files ?? [])];
    let n = 0;
    for (const f of files) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (doc.doc_kind === 'vanilla' && /\.pdf$/i.test(f.name) && n === 0) {
        doc.doc_kind = 'pdf';
        doc.localPdfBytes = bytes;
        doc.browserPdfName = f.name;
        doc.browserStoredPdf = false;
        if (await h.persistDoc(doc)) {
          nameNewPrimaryFile(doc);
          n++;
          continue;
        }
      }
      const r = await addAttachmentBytes(doc, h.libraryId(), f.name, bytes, h.toast);
      if (r.ok) n++;
    }
    if (n) h.toast(`Added ${n} file${n === 1 ? '' : 's'} to "${doc.title.slice(0, 50)}" (kept in this browser).`);
    h.rerender();
  });
  input.click();
}

/** Opens a file in Folio when it can, else in the system's app (desktop) or as a download. */
async function openAttachment(doc: DocRecord, a: AttachmentRecord): Promise<void> {
  if (isViewable(a)) return openAttachmentViewer(a, doc.title);
  if (isTauriRuntime()) {
    await openAttachmentExternally(doc.id, a, null, host().toast);
    return;
  }
  const bytes = await readAttachmentBytes(a);
  if (!bytes.ok) return host().toast(`Could not read the file: ${bytes.error}`);
  triggerBrowserDownload(a.browserPrimaryName || a.file_name || `${a.title}.${a.ext}`, bytes.value, a.mime || 'application/octet-stream');
}

function openRenameDialog(doc: DocRecord, a: AttachmentRecord | null): void {
  const h = host();
  const ex = h.getExtra(doc);
  const ext = a ? a.ext : doc.doc_kind.startsWith('epub') ? 'epub' : 'pdf';
  let title = a ? a.title : '';
  let fileName = a ? a.browserPrimaryName || a.file_name : primaryFileNameOf(doc, ex);
  let error = '';
  const linked = a?.kind === 'linked';
  openStudioModal({
    id: 'att-rename',
    title: a ? 'Rename attachment' : 'Rename the primary file',
    width: '560px',
    render: (body, handle) => {
      setHtml(body, html`<form class="att-form" id="att-rn-form">
        ${a ? html`<label>Title (shown in Folio)<input type="text" id="att-rn-title" value="${title}" required /></label>` : ''}
        <label>File name<input type="text" id="att-rn-file" value="${fileName}" /></label>
        <div class="att-actions"><button type="button" class="aug-small-btn" id="att-rn-tpl">Use the file-name template</button></div>
        ${linked ? html`<p class="att-note">This is a linked file: saving renames the file on disk, in its folder.</p>` : html`<p class="att-note">Stored files keep this name when you open them in another app or export them.</p>`}
        ${error ? html`<p class="att-bad" role="alert">${error}</p>` : ''}
        <div class="lm-actions"><button type="button" class="aug-small-btn" id="att-rn-cancel">Cancel</button><button type="submit" class="aug-small-btn primary">Save</button></div>
      </form>`);
      const read = () => {
        title = body.querySelector<HTMLInputElement>('#att-rn-title')?.value ?? title;
        fileName = body.querySelector<HTMLInputElement>('#att-rn-file')?.value ?? fileName;
      };
      body.querySelector('#att-rn-cancel')?.addEventListener('click', () => handle.close());
      body.querySelector('#att-rn-tpl')?.addEventListener('click', () => {
        read();
        const name = templateNameFor(doc, ext);
        if (name) fileName = name;
        else error = 'The template gives an empty name for this item (its fields are empty).';
        handle.rerender();
      });
      body.querySelector('#att-rn-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        read();
        const clean = withExtension(fileName.replace(new RegExp(`\\.${ext}$`, 'i'), ''), ext);
        if (!a) {
          ex.primaryFileName = clean;
          h.saveExtras();
          handle.close();
          h.toast(`The primary file is now named "${clean}".`);
          h.rerender();
          return;
        }
        if (linked && clean !== a.file_name) {
          const r = await renameLinkedFile(a, clean, (m) => (error = m));
          if (!r.ok) return handle.rerender();
        }
        const r = await renameAttachment(a, { title, fileName: linked ? undefined : clean }, (m) => (error = m));
        if (!r.ok) return handle.rerender();
        handle.close();
        await afterChange();
      });
    },
  });
}

async function locate(a: AttachmentRecord): Promise<void> {
  const paths = await pickNativeFiles({ title: `Locate "${a.file_name || a.title}"`, extensions: [a.ext && a.ext !== 'bin' ? a.ext : '*'] });
  if (!paths?.length) return;
  const r = await relinkAttachment(a, paths[0], host().toast);
  if (r.ok) host().toast(`Relinked "${a.title}".`);
  await afterChange();
}

async function toLinked(a: AttachmentRecord): Promise<void> {
  const dest = await pickNativeSavePath({ title: 'Save the file where?', defaultPath: a.file_name || `${a.title}.${a.ext}`, extensions: [a.ext || '*'] });
  if (!dest) return;
  const r = await convertStoredToLinked(a, dest, host().toast);
  if (r.ok) host().toast(`"${a.title}" is now a linked file at ${dest}.`);
  await afterChange();
}

async function setPrimary(doc: DocRecord, a: AttachmentRecord, previousHash: DocRecord['content_blake3']): Promise<void> {
  const h = host();
  const name = primaryFileNameOf(doc, h.getExtra(doc));
  const prev = name.replace(/\.(pdf|epub)$/i, '');
  if (isTauriRuntime()) {
    if (doc.content_blake3 !== previousHash || !a.content_blake3 ||
        a.library_id !== h.libraryId() || a.doc_id !== doc.id || !h.docs().includes(doc)) {
      return h.toast('The paper changed. Reopen its attachments before trying again.');
    }
    const r = await setAttachmentPrimaryDesktop(a, doc.doc_kind === 'vanilla' ? '' : `Previous: ${prev}`, h.toast, previousHash);
    if (!r.ok) return;
    if (doc.content_blake3 !== previousHash || r.value?.content_blake3 !== a.content_blake3 ||
        !h.adoptDesktopPrimary?.(doc, r.value)) {
      await afterChange();
      return h.toast('The primary file changed. Review the updated attachments before continuing.');
    }
  } else {
    if (!h.promotePdf) return h.toast('The browser library is not ready.');
    const r = await h.promotePdf(doc, a, name);
    if (!r.ok) return h.toast(`Could not make it the primary file: ${r.error}`);
  }
  const ex = h.getExtra(h.docs().find((row) => row.id === doc.id) ?? doc);
  ex.primaryFileName = a.browserPrimaryName || a.file_name || undefined;
  h.saveExtras();
  h.toast(`"${a.title}" is now the primary file; the previous one is kept as an attachment.`);
  await afterChange();
}

function rowActions(v: AttachmentView): SafeHtml {
  const a = v.attachment;
  const desk = isTauriRuntime();
  const canPrimary = a.kind === 'stored' && (a.ext === 'pdf' || (desk && a.ext === 'epub'));
  return html`<div class="att-actions">
      <button type="button" class="aug-small-btn primary" data-att-open="${a.id}" ${!v.exists ? 'disabled' : ''}>Open</button>
      ${desk ? html`<button type="button" class="aug-small-btn" data-att-ext="${a.id}" ${!v.exists ? 'disabled' : ''}>Open in another app</button>` : ''}
      ${desk ? html`<button type="button" class="aug-small-btn" data-att-show="${a.id}" ${!v.exists ? 'disabled' : ''}>Show file</button>` : ''}
      ${desk && a.kind === 'linked' ? html`<button type="button" class="aug-small-btn" data-att-locate="${a.id}">Locate…</button>` : ''}
    </div>
    <details class="att-more"><summary>More actions</summary><div class="att-actions">
      <button type="button" class="aug-small-btn" data-att-rename="${a.id}">Rename…</button>
      ${canPrimary ? html`<button type="button" class="aug-small-btn" data-att-primary="${a.id}">Set as primary file</button>` : ''}
      ${desk && a.kind === 'linked' ? html`<button type="button" class="aug-small-btn" data-att-tostored="${a.id}" ${!v.exists ? 'disabled' : ''}>Convert to stored file</button>` : ''}
      ${desk && a.kind === 'stored' ? html`<button type="button" class="aug-small-btn" data-att-tolinked="${a.id}">Convert to linked file…</button>` : ''}
      <button type="button" class="aug-small-btn" data-att-trash="${a.id}">Remove</button>
    </div></details>`;
}

/** Mounts the Attachments section for one item. */
export function mountAttachmentsSection(el: HTMLElement, doc: DocRecord): void {
  const h = host();
  let showRemoved = false;
  let views: AttachmentView[] = [];
  const render = () => {
    const ex = h.getExtra(doc);
    const live = views.filter((v) => !v.attachment.deleted_hlc);
    const removed = views.filter((v) => v.attachment.deleted_hlc);
    const primary = doc.doc_kind !== 'vanilla';
    const desk = isTauriRuntime();
    setHtml(el, html`<section class="lm-pane-sec" aria-label="Attachments">
      <div class="lm-pane-head"><span class="lm-pane-title">Attachments (${String(live.length + (primary ? 1 : 0))})</span>
        <span class="att-actions"><button type="button" class="aug-small-btn" id="att-add">Add file…</button>
        ${desk ? html`<button type="button" class="aug-small-btn" id="att-link">Link file…</button>` : ''}
        ${primary ? '' : html`<button type="button" class="aug-small-btn" id="att-find">Find full text</button>`}</span></div>
      ${desk ? '' : html`<p class="att-note">${DESKTOP_ONLY_FILES}</p>`}
      <ul class="att-list">
        ${primary
          ? html`<li class="att-row is-primary"><div class="att-head"><span class="att-title" title="${primaryFileNameOf(doc, ex)}">${primaryFileNameOf(doc, ex)}</span></div>
              <span class="att-meta">Primary file · ${doc.doc_kind.startsWith('epub') ? 'EPUB' : 'PDF'}</span>
              <div class="att-actions"><button type="button" class="aug-small-btn primary" id="att-p-open">Open</button>
                ${desk ? html`<button type="button" class="aug-small-btn" id="att-p-ext">Open in another app</button><button type="button" class="aug-small-btn" id="att-p-show">Show file</button>` : ''}
                <button type="button" class="aug-small-btn" id="att-p-rename">Rename file…</button></div></li>`
          : ''}
        ${live.map((v) => {
          const a = v.attachment;
          return html`<li class="att-row ${v.exists ? '' : 'is-missing'}"><div class="att-head"><span class="att-title" title="${a.browserPrimaryName || a.file_name}">${a.title}</span></div>
            ${a.browserPrimaryName && a.browserPrimaryName !== a.file_name && html`<span class="att-meta">${a.browserPrimaryName}</span>`}
            <span class="att-meta">${kindLabel(a)}${a.size_bytes ? ` · ${formatBytes(a.size_bytes)}` : ''}${a.file_name && a.file_name !== a.title ? ` · ${a.file_name}` : ''}${a.kind === 'snapshot' && a.highlights.length ? ` · ${a.highlights.length} highlight${a.highlights.length === 1 ? '' : 's'}` : ''}</span>
            ${v.exists ? '' : html`<span class="att-warn" role="alert">${a.kind === 'linked' ? `File not found${v.path ? ` at ${v.path}` : ' (set the linked attachment base directory in Settings → Files and attachments)'}. Use Locate… to find it.` : 'The file is not on this computer yet (it may still be syncing).'}</span>`}
            ${rowActions(v)}</li>`;
        })}
        ${!primary && !live.length ? html`<li class="att-note">No files yet. Add one, or use Find full text to look for an open-access PDF.</li>` : ''}
      </ul>
      ${removed.length
        ? html`<details class="att-more" ${showRemoved ? 'open' : ''} id="att-removed"><summary>Removed attachments (${String(removed.length)})</summary><ul class="att-list">
            ${removed.map((v) => html`<li class="att-row"><div class="att-head"><span class="att-title">${v.attachment.title}</span>
              <button type="button" class="aug-small-btn" data-att-restore="${v.attachment.id}">Restore</button>
              <button type="button" class="aug-small-btn" data-att-purge="${v.attachment.id}">Delete permanently</button></div></li>`)}
          </ul></details>`
        : ''}
    </section>`);
    wire();
  };
  const find = (id: string) => views.find((v) => v.attachment.id === id)?.attachment;
  const reload = async () => {
    views = await listAttachmentViews(doc.id, true);
    if (el.isConnected) render();
  };
  const on = (sel: string, fn: (a: AttachmentRecord) => void | Promise<void>) =>
    el.querySelectorAll<HTMLButtonElement>(sel).forEach((b) =>
      b.addEventListener('click', async () => {
        const id = Object.values(b.dataset)[0] ?? '';
        const a = find(id);
        if (a) {
          await fn(a);
          await reload();
        }
      })
    );
  const wire = () => {
    el.querySelector('#att-add')?.addEventListener('click', () => void addFiles(doc, false).then(reload));
    el.querySelector('#att-link')?.addEventListener('click', () => void addFiles(doc, true).then(reload));
    el.querySelector('#att-find')?.addEventListener('click', () => openFindFullTextDialog([doc]));
    el.querySelector('#att-p-open')?.addEventListener('click', () => h.openInReader(doc.id));
    el.querySelector('#att-p-ext')?.addEventListener('click', () => void openAttachmentExternally(doc.id, null, primaryFileNameOf(doc, h.getExtra(doc)), h.toast));
    el.querySelector('#att-p-show')?.addEventListener('click', () => void showAttachmentFile(doc.id, null, h.toast));
    el.querySelector('#att-p-rename')?.addEventListener('click', () => openRenameDialog(doc, null));
    el.querySelector<HTMLDetailsElement>('#att-removed')?.addEventListener('toggle', (e) => {
      showRemoved = (e.target as HTMLDetailsElement).open;
    });
    on('[data-att-open]', (a) => openAttachment(doc, a));
    on('[data-att-ext]', async (a) => {
      await openAttachmentExternally(doc.id, a, null, h.toast);
    });
    on('[data-att-show]', async (a) => {
      await showAttachmentFile(doc.id, a, h.toast);
    });
    on('[data-att-locate]', (a) => locate(a));
    on('[data-att-rename]', (a) => openRenameDialog(doc, a));
    const displayedHash = doc.content_blake3;
    on('[data-att-primary]', (a) => setPrimary(doc, a, displayedHash));
    on('[data-att-tostored]', async (a) => {
      const r = await convertLinkedToStored(a, h.toast);
      if (r.ok) h.toast(`"${a.title}" is now stored in Folio (the file on disk was left where it is).`);
    });
    on('[data-att-tolinked]', (a) => toLinked(a));
    on('[data-att-trash]', async (a) => {
      const r = await trashAttachment(a, h.toast);
      if (r.ok) h.toast(`Removed "${a.title}". Restore it under Removed attachments.`);
      h.rerender();
    });
    on('[data-att-restore]', async (a) => {
      await restoreAttachment(a, h.toast);
      h.rerender();
    });
    on('[data-att-purge]', async (a) => {
      const r = await purgeAttachment(a, h.toast);
      if (r.ok) h.toast(`Deleted "${a.title}"${a.kind === 'linked' ? ' (the linked file on disk was left alone)' : ' and its stored file'}.`);
      h.rerender();
    });
  };
  render();
  void reload();
}

/** Library context-menu entries for the selected records. */
export function attachmentMenuItems(targets: DocRecord[]): { label: string; onClick: () => void }[] {
  const many = targets.length > 1 ? ` (${targets.length})` : '';
  return [
    { label: `Find full text${many}`, onClick: () => openFindFullTextDialog(targets) },
    { label: `Rename files from item data${many}…`, onClick: () => openRenameFromMetadataDialog(targets) },
    ...(isTauriRuntime() && targets.length === 1 && targets[0].doc_kind !== 'vanilla'
      ? [{ label: 'Show file', onClick: () => void showAttachmentFile(targets[0].id, null, host().toast) }]
      : []),
  ];
}
