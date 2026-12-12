import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { boot, expect, runPaletteAction, test } from './fixtures';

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

const originalText = 'Original paper A';
const supplementText = 'Replaced paper B';
const original = makePdf(originalText);
const supplement = makePdf(supplementText);
const title = 'Distinct files under the same paper';
const file = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/pdf', buffer });
const layer = (p: Page) => p.locator('[data-pdf-text-layer="1"]').first();

async function inspect(page: Page) {
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('#lc-listview').getByText(title, { exact: true }).first().click();
  await expect(page.locator('#att-add')).toBeAttached();
}

async function setup(page: Page) {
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
  await picker.setFiles([file('original.pdf', original), file('supplement.pdf', supplement)]);
  await expect(page.locator('#status-toast')).toContainText('Added 2 files');
  await expect(page.locator('[data-att-primary]')).toHaveCount(1);
}

async function saved(page: Page) {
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
        id: row.id, revision: row.browserPdfRevision, name: row.browserPdfName, title: row.title,
        primary: bytes && Array.from(bytes), files: files.map((f: Uint8Array) => Array.from(f)),
        records: records.map((r) => ({ id: r.id, owner: r.doc_id, name: r.file_name, size: r.size_bytes })),
      };
    } finally { library.close(); attachments.close(); }
  });
}

async function promote(page: Page) {
  const button = page.locator('[data-att-primary]').first();
  await page.locator('.att-more').filter({ has: button }).first().locator('summary').click();
  await button.click();
}

async function checkSwap(page: Page, prior: Awaited<ReturnType<typeof saved>>) {
  await expect(page.locator('#status-toast')).toContainText('now the primary file');
  const after = await saved(page);
  expect(after.revision).toBeTruthy();
  expect(after.revision).not.toBe(prior.revision);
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

for (const restore of [false, true]) {
  test('a cold primary swap preserves both PDFs after ' + (restore ? 'an in-place backup restore' : 'a reload'), async ({ page, pageErrors }) => {
    await setup(page);
    const before = await saved(page);
    expect(before.primary).toEqual([...original]);
    expect(before.files).toEqual([[...supplement]]);
    if (restore) {
      await page.keyboard.press('Control+Alt+b');
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#svm-export').click()]);
      const buffer = await readFile((await download.path())!);
      await page.locator('#svm-restore-file').setInputFiles({ name: 'local.json', mimeType: 'application/json', buffer });
      await Promise.all([page.waitForEvent('load'), page.locator('#svm-restore-confirm').click()]);
    } else await page.reload();
    await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
    await inspect(page);
    expect(await saved(page)).toEqual(before);
    await promote(page);
    await checkSwap(page, before);
    expect(pageErrors).toEqual([]);
  });
}

test('a warm Reader and Papers open the new equal-size PDF after a peer promotion without Web Locks', async ({ page, pageErrors }) => {
  await setup(page);
  const before = await saved(page);
  const peer = await page.context().newPage();
  peer.on('pageerror', (error) => pageErrors.push(error.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(peer);
  await inspect(peer);
  await page.locator('#att-p-open').click();
  await expect(layer(page)).toContainText(originalText, { timeout: 15000 });
  await promote(peer);
  await expect(layer(page)).toContainText(supplementText, { timeout: 15000 });
  await checkSwap(peer, before);
  await runPaletteAction(page, 'Research Studio');
  await page.locator('[data-section-nav=papers]').click();
  await page.locator('[data-rp-search]').fill(title);
  await page.locator('[data-rp-open]').first().click();
  await expect(layer(page)).toContainText(supplementText, { timeout: 15000 });
  await peer.close();
  expect(pageErrors).toEqual([]);
});

test('a failed original read, archive, primary write or cleanup cannot remove a file', async ({ page, pageErrors }) => {
  await setup(page);
  const before = await saved(page);
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
  await inspect(page);
  for (const stage of ['read', 'archive', 'primary', 'cleanup']) {
    await page.evaluate((stage) => {
      const proto = IDBObjectStore.prototype;
      const get = proto.get;
      const add = proto.add;
      const put = proto.put;
      const remove = proto.delete;
      const fail = (store: IDBObjectStore, when: string, method: string) => {
        if (stage !== when || store.name !== method) return;
        Object.assign(proto, { get, add, put, delete: remove });
        throw new DOMException('Denied ' + stage, 'QuotaExceededError');
      };
      proto.get = function (id) { fail(this, 'read', 'pdfs'); return get.call(this, id); };
      proto.add = function (data, id) { fail(this, 'archive', 'files'); return add.call(this, data, id); };
      proto.put = function (data, id) { fail(this, 'primary', 'pdfs'); return put.call(this, data, id); };
      proto.delete = function (id) { fail(this, 'cleanup', 'files'); return remove.call(this, id); };
    }, stage);
    await promote(page);
    await expect(page.locator('#status-toast')).toContainText('Denied ' + stage);
    expect(await saved(page)).toEqual(before);
  }
  await page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open('folio-studio-browser-library');
      open.onsuccess = () => resolve(open.result);
    });
    const tx = db.transaction('pdfs', 'readwrite');
    tx.objectStore('pdfs').delete(id);
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); });
    db.close();
  }, before.id);
  await promote(page);
  await expect(page.locator('#status-toast')).toContainText('original primary file could not be read');
  expect((await saved(page)).files).toEqual(before.files);
  expect((await saved(page)).records).toEqual(before.records);
  expect(pageErrors).toEqual([]);
});

test('stale primary and attachment edits cannot replace a concurrent swap', async ({ page, pageErrors }) => {
  await page.context().addInitScript(() => {
    Object.defineProperty(window, 'BroadcastChannel', { value: undefined });
    window.addEventListener('storage', (event) => event.stopImmediatePropagation(), true);
  });
  await setup(page);
  const peer = await page.context().newPage();
  peer.on('pageerror', (error) => pageErrors.push(error.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(peer);
  await inspect(peer);
  const before = await saved(page);
  await page.locator('#att-p-open').click();
  await expect(layer(page)).toContainText(originalText, { timeout: 15000 });
  await inspect(page);
  await page.locator('.att-more summary').first().click();
  await page.locator('[data-att-rename]').click();
  await page.locator('#att-rn-file').fill('new-supplement.pdf');
  await page.locator('#att-rn-form button[type=submit]').click();
  await expect(page.locator('.att-row:not(.is-primary)')).toContainText('new-supplement.pdf');
  await promote(peer);
  await expect(peer.locator('#status-toast')).toContainText('changed the attachment');
  const renamed = await saved(page);
  expect(renamed.primary).toEqual(before.primary);
  expect(renamed.files).toEqual(before.files);
  expect(renamed.records).toHaveLength(1);
  await peer.reload();
  await expect(peer.locator('#status-toast')).toContainText('Loaded 1 reference');
  await inspect(peer);
  await Promise.all([promote(page), promote(peer)]);
  await Promise.all([page, peer].map((tab) => expect(tab.locator('#status-toast')).toContainText(/now the primary|Could not make/)));
  const messages = await Promise.all([page, peer].map((tab) => tab.locator('#status-toast').innerText()));
  expect(messages.filter((message) => message.includes('now the primary'))).toHaveLength(1);
  const after = await saved(page);
  expect(after.primary).toEqual([...supplement]);
  expect(after.files).toEqual([[...original]]);
  expect(after.records).toHaveLength(1);
  const stale = messages[0].includes('now the primary') ? peer : page;
  await stale.locator('#att-p-open').click();
  await expect(layer(stale)).toContainText(supplementText, { timeout: 15000 });
  await peer.close();
  expect(pageErrors).toEqual([]);
});
