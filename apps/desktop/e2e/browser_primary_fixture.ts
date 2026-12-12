import type { Page } from '@playwright/test';
import { boot, clickToolbarButton, expect, runPaletteAction } from './fixtures';

/** Builds a one-page PDF whose text layer must contain `text`. Offsets are computed so PDF.js parses the xref cleanly. */
function makePdf(text: string): Buffer {
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const stream = `BT /F1 24 Tf 72 700 Td (${text}) Tj ET`;
  objs[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

export const originalText = 'Original paper A';
export const supplementText = 'Replaced paper B';
export const original = makePdf(originalText);
export const supplement = makePdf(supplementText);
export const title = 'Distinct files under the same paper';
export const file = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/pdf', buffer });
export const layer = (p: Page) => p.locator('[data-pdf-text-layer="1"]').first();

export async function inspect(page: Page) {
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('#lc-listview').getByText(title, { exact: true }).first().click();
  await expect(page.locator('#att-add')).toBeAttached();
}

export async function setup(page: Page, replacement = supplement, primary = original) {
  await page.context().addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
  await boot(page);
  await page.locator('#hidden-file-picker').setInputFiles({
    name: 'paper.bib', mimeType: 'text/plain',
    buffer: Buffer.from('@article{test, title={' + title + '}, author={Example, Anne}, year={2000}}'),
  });
  await expect(page.locator('#status-toast')).toContainText('Imported 1 reference');
  await inspect(page);
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#att-add').click()]);
  expect(original.length).toBe(supplement.length);
  await picker.setFiles([file('original.pdf', primary), file('supplement.pdf', replacement)]);
  await expect(page.locator('#status-toast')).toContainText('Added 2 files');
  await expect(page.locator('[data-att-primary]')).toHaveCount(1);
}

export async function saved(page: Page) {
  return page.evaluate(async () => {
    const request = <T>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const library = await request(indexedDB.open('folio-studio-browser-library'));
    const attachments = await request(indexedDB.open('folio-studio-browser-attachments'));
    try {
      const [row] = await request(library.transaction('docs').objectStore('docs').getAll());
      const bytes = await request(library.transaction('pdfs').objectStore('pdfs').get(row.id));
      const records = await request(attachments.transaction('meta').objectStore('meta').getAll());
      const files = await request(attachments.transaction('files').objectStore('files').getAll());
      return {
        id: row.id, revision: row.browserPdfRevision, fileId: row.browserPdfId, name: row.browserPdfName, title: row.title,
        primary: bytes && Array.from(bytes), files: files.map((f: Uint8Array) => Array.from(f)),
        records: records.map((r) => ({ id: r.id, owner: r.doc_id, name: r.file_name, fileId: r.browserPdfId,
          displayName: r.browserPrimaryName, size: r.size_bytes })),
      };
    } finally { library.close(); attachments.close(); }
  });
}

export async function promote(page: Page) {
  const button = page.locator('[data-att-primary]').first();
  await page.locator('.att-more').filter({ has: button }).first().locator('summary').click();
  await button.click();
}

export async function checkSwap(page: Page, prior: Awaited<ReturnType<typeof saved>>) {
  await expect(page.locator('#status-toast')).toContainText('now the primary file');
  const after = await saved(page);
  expect(after.revision).toBeTruthy();
  expect(after.revision).not.toBe(prior.revision);
  expect(after.fileId).not.toBe(prior.fileId);
  expect(after.records[0].fileId).toBe(prior.fileId);
  expect(after.primary).toEqual([...supplement]);
  expect(after.files).toEqual([[...original]]);
  expect(after.records).toHaveLength(1);
  expect(after.records[0]).toMatchObject({ name: 'original.pdf', size: original.length, owner: prior.id });
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
  expect(await saved(page)).toEqual(after);
  await inspect(page);
  await expect(page.locator('.att-row.is-primary')).toContainText('supplement.pdf');
  await expect(page.locator('.att-row:not(.is-primary)')).toContainText('original.pdf');
}

export const details = (page: Page, id: string) =>
  page.evaluate((id) => JSON.parse(localStorage.getItem('folio_qiqqa_doc_extra_v5') ?? '{}')[id], id);

export async function otherWindow(page: Page, errors: string[]) {
  const peer = await page.context().newPage();
  peer.on('pageerror', (error) => errors.push(error.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(peer);
  await expect(peer.locator('#status-toast')).toContainText('Loaded');
  await inspect(peer);
  return peer;
}

export async function papers(page: Page) {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.locator('#qcp-input').fill('Research Studio');
  await page.locator('[data-qcp-id="research:studio"]').click();
  await page.locator('[data-section-nav=papers]').click();
  await page.locator('[data-rp-search]').fill(title);
  await expect(page.locator('[data-rp-open]').first()).toBeVisible();
}

export async function copyReaderText(page: Page) {
  // Exercise Reader's copy listener without writing to the system clipboard.
  const text = page.locator('#pr-stage [data-pdf-text-layer="1"] span').filter({ hasText: originalText }).first();
  await expect(text).toBeVisible();
  // A trial click scrolls to the current text layer and retries if PDF.js
  // replaces that layer while preparing the page.
  await text.click({ trial: true });
  await expect.poll(() => text.evaluate((span, expected) => {
    const range = document.createRange();
    range.selectNodeContents(span);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const selected = selection.toString().trim();
    if (selected !== expected || !span.contains(selection.anchorNode)) return selected + ' (not ready)';
    span.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true }));
    selection.removeAllRanges();
    return selected;
  }, originalText)).toBe(originalText);
}

export async function underline(page: Page, id: string, n: number) {
  const button = page.locator('[data-markup-style=underline]');
  // The tool persists between files. Clicking an active highlighter opens its colour menu.
  if (!await button.isVisible()) await clickToolbarButton(page, '#pr-tool-hl');
  await button.click();
  const span = page.locator('[data-pdf-text-layer="' + n + '"] span').first();
  await page.locator('#pr-stage [data-page-sheet="' + n + '"]').scrollIntoViewIfNeeded();
  await expect(span).toBeVisible();
  await span.scrollIntoViewIfNeeded();
  // A trial click waits for PDF.js and the fit-width observer to finish laying out the text.
  await span.click({ trial: true, force: false });
  const b = (await span.boundingBox())!;
  await page.mouse.move(b.x + 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('[data-pdf-hl-layer="' + n + '"] .pdf-mark-underline').first()).toBeVisible();
  await expect.poll(async () => (await details(page, id))?.highlights?.[0]?.page).toBe(n);
}

export async function nativePdfPair(page: Page, primary = original) {
  const id = 'paper-native';
  const hashA = 'a'.repeat(64), hashB = 'b'.repeat(64);
  const pdfId = 'blake3-' + hashA;
  const files = { [hashA]: primary.toString('base64'), [hashB]: supplement.toString('base64') };
  await page.route('http://studio-pdf.localhost/**', (route) => {
    const hash = new URL(route.request().url()).pathname.slice(1, -4);
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' }, contentType: 'application/pdf',
      body: Buffer.from(files[hash], 'base64'),
    });
  });
  // Simulate only the local commands used by the Reader and Attachments. Boot and
  // reopen keep the document ID, while Get PDF and Set primary use the actual hash.
  await page.addInitScript(({ id, title, files, hashA, hashB }) => {
    const library = { id: 'library-native', title: 'Desktop library', watch_folders: [] };
    const doc = {
      id, title, library_id: library.id, doc_kind: 'pdf', content_blake3: sessionStorage.getItem('primary') || hashA,
      authors_display: 'Example', year: 2000, venue: '', citekey: 'Example2000', rating: 0, reading_stage: 'Unread',
      page_or_spine_cnt: 1, abstract_text: '',
    };
    const attachment = () => {
      const content_blake3 = doc.content_blake3 === hashA ? hashB : hashA;
      const name = content_blake3 === hashA ? 'original' : 'supplement';
      return {
        id: name, kind: 'stored', doc_id: id, library_id: library.id, content_blake3, title: name,
        file_name: name + '.pdf', ext: 'pdf', size_bytes: 600, mime: 'application/pdf', highlights: [],
      };
    };
    Object.defineProperty(window, '__TAURI_EVENT_PLUGIN_INTERNALS__', { value: { unregisterListener() {} } });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
      transformCallback: () => 1,
      invoke: async (cmd: string, args: {
        attachmentId?: string;
        blake3: string;
        expectedBlake3?: string; docId?: string; libraryId?: string;
        targetDocId?: string; fileId?: string; page?: number;
        sourcePage?: number; targetPage?: number; label?: string; caption?: string;
        deleted?: boolean; marks?: { id: string; anchor_id: string; modified_at_ms: number }[];
        expected?: { doc_id: string; library_id: string; previous_blake3: string; next_blake3: string };
      }) => {
        if (cmd === 'bootstrap_library_state') return {
          active_library_id: library.id, libraries: [library], documents: [{ document: { ...doc }, tags: [] }],
          document_count: 1,
          notebooks: [], default_notebook_id: 'notes', due_cards: [],
        };
        if (cmd === 'get_attachment_index') return { attachments: [attachment()], primary_bytes: { [id]: 600 } };
        if (cmd === 'list_doc_attachments') return [{ attachment: attachment(), exists: true }];
        if (cmd === 'set_attachment_primary' && args.attachmentId === attachment().id) {
          const expected = args.expected;
          if (!expected || expected.library_id !== library.id || expected.doc_id !== id ||
              expected.previous_blake3 !== doc.content_blake3 || expected.next_blake3 !== attachment().content_blake3) {
            throw new Error('The files changed.');
          }
          doc.content_blake3 = attachment().content_blake3;
          sessionStorage.setItem('primary', doc.content_blake3);
          return { ...doc };
        }
        if (cmd === 'read_cas_blob_base64') return files[args.blake3];
        if (cmd === 'add_document_annotation') {
          if (args.expectedBlake3 !== doc.content_blake3 || args.docId !== id || args.libraryId !== library.id) {
            throw new Error('Wrong annotation file');
          }
          if (sessionStorage.getItem('reject-annotation-page') === String(args.page)) throw new Error('Page save refused');
          sessionStorage.setItem('annotation', JSON.stringify(args));
          const marks = JSON.parse(sessionStorage.getItem('annotations') || '[]');
          sessionStorage.setItem('annotations', JSON.stringify([...marks, args]));
          if (sessionStorage.getItem('hold-insert') && args.page === 1) {
            await new Promise<void>((resolve) => window.addEventListener('finish-insert', () => resolve(), { once: true }));
          }
          return { id: 'mark-' + marks.length, anchor_id: 'anchor-' + marks.length, library_id: library.id, modified_at_ms: 1 };
        }
        if (cmd === 'set_document_annotations_deleted') {
          if (args.libraryId !== library.id || args.docId !== id || args.expectedBlake3 !== doc.content_blake3 ||
              !args.marks?.length || typeof args.deleted !== 'boolean') throw new Error('Wrong annotation change');
          if (sessionStorage.getItem('reject-erase')) throw new Error('Vault refused annotation change');
          const before = JSON.parse(sessionStorage.getItem('annotation-changes') || '[]');
          sessionStorage.setItem('annotation-changes', JSON.stringify([...before, args]));
          const deleted = new Set<string>(JSON.parse(sessionStorage.getItem('deleted-marks') || '[]'));
          for (const mark of args.marks) {
            if (deleted.has(mark.id) === args.deleted) throw new Error('Stale annotation');
            if (args.deleted) deleted.add(mark.id);
            else deleted.delete(mark.id);
          }
          sessionStorage.setItem('deleted-marks', JSON.stringify([...deleted]));
          return args.marks.map((mark) => ({ ...mark, modified_at_ms: mark.modified_at_ms + 1 })).reverse();
        }
        if (cmd === 'pin_document_portal') {
          if (sessionStorage.getItem('reject-pin')) throw new Error('Pin refused by the vault');
          if (args.libraryId !== library.id || args.docId !== id || args.expectedBlake3 !== doc.content_blake3 ||
              !args.sourcePage || !args.targetPage || !args.label || !args.caption) throw new Error('Wrong portal target');
          sessionStorage.setItem('pin:' + doc.content_blake3, JSON.stringify(args));
          return { id: 'portal-user', library_id: library.id };
        }
        if (cmd === 'open_workspace_pane_window') {
          sessionStorage.setItem('reader-window', JSON.stringify(args));
          return true;
        }
        if (cmd === 'open_portal_window') {
          if (args.libraryId !== library.id || args.targetDocId !== id || args.fileId !== 'blake3-' + doc.content_blake3 ||
              !args.page) throw new Error('Wrong portal window');
          sessionStorage.setItem('portal-window', JSON.stringify(args));
          return true;
        }
        if (cmd === 'get_document_detail') {
          const pin = JSON.parse(sessionStorage.getItem('pin:' + doc.content_blake3) || 'null');
          const rows = JSON.parse(sessionStorage.getItem('annotations') || '[]') as {
            quote: string; page: number; expectedBlake3: string; colorArgb: number; quads: unknown[];
          }[];
          const deleted = new Set<string>(JSON.parse(sessionStorage.getItem('deleted-marks') || '[]'));
          const annotations = rows.flatMap((row, i) => deleted.has('mark-' + i) ? [] : [[
            { id: 'mark-' + i, anchor_id: 'anchor-' + i, library_id: library.id, modified_at_ms: 1,
              body_md: '', color_argb: row.colorArgb, tags: [] },
            { id: 'anchor-' + i, library_id: library.id, target_id: id, quote: { exact: row.quote },
              locator: { kind: 'pdf_region', page: row.page, content_blake3: row.expectedBlake3, quads: row.quads } },
          ]]);
          return {
            document: { ...doc }, annotations, smart_jumps: [], epub_chapters: [],
            portals: pin ? [{ id: 'portal-user', label: pin.label, target_anchor_id: 'target' }] : [],
            portal_targets: pin ? [{ id: 'target', target_id: id, library_id: library.id,
              locator: { kind: 'pdf_region', page: pin.targetPage, content_blake3: doc.content_blake3 },
              quote: { exact: pin.caption } }] : [],
          };
        }
        return null;
      },
    } });
  }, { id, title, files, hashA, hashB });
  return { id, hashA, hashB, pdfId };
}
