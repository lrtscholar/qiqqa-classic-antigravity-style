import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';
import { pdfWithText } from './native_library_fixture';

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

async function setup(page: Page, replacement = supplement) {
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
  await picker.setFiles([file('original.pdf', original), file('supplement.pdf', replacement)]);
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
        id: row.id, revision: row.browserPdfRevision, fileId: row.browserPdfId, name: row.browserPdfName, title: row.title,
        primary: bytes && Array.from(bytes), files: files.map((f: Uint8Array) => Array.from(f)),
        records: records.map((r) => ({ id: r.id, owner: r.doc_id, name: r.file_name, fileId: r.browserPdfId,
          displayName: r.browserPrimaryName, size: r.size_bytes })),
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

const details = (page: Page, id: string) =>
  page.evaluate((id) => JSON.parse(localStorage.getItem('folio_qiqqa_doc_extra_v5') ?? '{}')[id], id);

async function otherWindow(page: Page, errors: string[]) {
  const peer = await page.context().newPage();
  peer.on('pageerror', (error) => errors.push(error.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(peer);
  await expect(peer.locator('#status-toast')).toContainText('Loaded');
  await inspect(peer);
  return peer;
}

async function papers(page: Page) {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.locator('#qcp-input').fill('Research Studio');
  await page.locator('[data-qcp-id="research:studio"]').click();
  await page.locator('[data-section-nav=papers]').click();
  await page.locator('[data-rp-search]').fill(title);
  await expect(page.locator('[data-rp-open]').first()).toBeVisible();
}

async function copyReaderText(page: Page) {
  // Exercise Reader's copy listener without writing to the system clipboard.
  await layer(page).locator('span').first().evaluate((span) => {
    const range = document.createRange();
    range.selectNodeContents(span);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    span.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true }));
    selection.removeAllRanges();
  });
}

async function underline(page: Page, id: string, n: number) {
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

test('a page-three underline opens its real page in both warm and cold Readers', async ({ page, pageErrors }) => {
  await setup(page);
  const text = 'Cover sheet\fStudy methods\fPage three reference Indigo mountains';
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#att-add').click()]);
  await picker.setFiles(file('report.pdf', Buffer.from(pdfWithText(text))));
  const report = page.locator('.att-row').filter({ hasText: 'report.pdf' });
  await report.locator('summary').click();
  await report.locator('[data-att-primary]').click();
  await expect(page.locator('#status-toast')).toContainText('now the primary file');
  const before = await saved(page);
  await page.locator('#att-p-open').click();
  await expect(layer(page)).toContainText('Cover sheet');
  await underline(page, before.id, 3);
  for (const cold of [false, true]) {
    if (cold) {
      await page.reload();
      await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
    }
    await papers(page);
    await page.locator('[data-rp-section=annotations]').click();
    await page.getByRole('button', { name: 'Open p. 3' }).click();
    await expect(page.locator('#pr-total-pages-lbl')).toContainText('3');
    await expect(page.locator('#pr-page-input')).toHaveValue('3');
    await expect(page.locator('[data-pdf-text-layer="3"] span').first()).toBeInViewport();
    await expect.poll(() => page.locator('#pr-stage').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await saved(page)).toEqual(before);
  }
  expect(pageErrors).toEqual([]);
});

test('a custom name, annotations and saved evidence follow their original file through swaps and a restore', async ({ page, pageErrors }) => {
  await setup(page);
  const before = await saved(page);
  const custom = 'User-selected manuscript.pdf';
  await page.locator('#att-p-rename').click();
  await page.locator('#att-rn-file').fill(custom);
  await page.locator('#att-rn-form button[type=submit]').click();
  await expect.poll(async () => (await details(page, before.id)).primaryFileName).toBe(custom);
  await page.locator('#att-p-open').click();
  await expect(layer(page)).toContainText(originalText);
  await underline(page, before.id, 1);
  await papers(page);
  await page.locator('[data-rp-section=annotations]').click();
  const originalCard = page.locator('.rs-papers-source').filter({ hasText: originalText });
  await originalCard.locator('[data-rp-capture]').click();
  await page.locator('#rs-editor form').getByRole('button', { name: 'Save evidence' }).click();
  await expect(page.locator('#rs-editor')).toHaveCount(0);
  await page.keyboard.press('Control+Alt+b');
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#svm-export').click()]);
  const backup = await readFile((await download.path())!);
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
  await inspect(page);
  await promote(page);
  await expect(page.locator('#status-toast')).toContainText('now the primary file');
  await expect.poll(async () => (await details(page, before.id)).primaryFileName).toBe('supplement.pdf');
  const promoted = await saved(page);
  expect(promoted.records[0]).toMatchObject({ fileId: before.fileId, displayName: custom });
  await page.locator('#att-p-open').click();
  await expect(layer(page)).toContainText(supplementText);
  await expect(page.locator('.pdf-mark-underline')).toHaveCount(0);
  await underline(page, before.id, 1);
  await page.keyboard.press('Control+Alt+b');
  await page.locator('#svm-restore-file').setInputFiles({ name: 'earlier.json', mimeType: 'application/json', buffer: backup });
  await Promise.all([page.waitForEvent('load'), page.locator('#svm-restore-confirm').click()]);
  await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
  await inspect(page);
  await expect(page.locator('.att-row.is-primary')).toContainText('supplement.pdf');
  expect(await saved(page)).toEqual(promoted);
  expect((await details(page, before.id)).highlights[0].text).toContain(supplementText);
  await papers(page);
  await page.locator('[data-rp-section=annotations]').click();
  await expect(originalCard).toContainText('different PDF');
  await expect(originalCard.locator('[data-rp-page], [data-rp-capture]')).toHaveCount(0);
  await expect(page.locator('.rs-papers-source').filter({ hasText: supplementText }).locator('[data-rp-page]')).toHaveCount(1);
  await page.locator('[data-section-nav=evidence]').click();
  await expect(page.locator('[data-evidence]')).toContainText('different PDF');
  await expect(page.locator('[data-act=source]')).toHaveCount(0);
  await inspect(page);
  await promote(page);
  await expect(page.locator('.att-row.is-primary')).toContainText(custom);
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
  await inspect(page);
  await expect(page.locator('.att-row.is-primary')).toContainText(custom);
  const returned = await saved(page);
  expect(returned.fileId).toBe(before.fileId);
  expect(returned.revision).not.toBe(before.revision);
  expect(returned.primary).toEqual([...original]);
  expect(returned.files).toEqual([[...supplement]]);
  await papers(page);
  await page.locator('[data-section-nav=evidence]').click();
  await page.locator('[data-act=source]').click();
  await expect(layer(page)).toContainText(originalText);
  await expect(page.locator('.pdf-mark-underline').first()).toBeVisible();
  expect(pageErrors).toEqual([]);
});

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
  await papers(page);
  await page.locator('[data-rp-open]').first().click();
  await expect(layer(page)).toContainText(supplementText, { timeout: 15000 });
  await peer.close();
  expect(pageErrors).toEqual([]);
});

for (const jump of [false, true]) {
  test('a missed promotion clears old search hits on ' + (jump ? 'a stale annotation jump' : 'a direct Reader open'), async ({ page, pageErrors }) => {
    await page.context().addInitScript(() => {
      Object.defineProperty(window, 'BroadcastChannel', { value: undefined });
      window.addEventListener('storage', (event) => event.stopImmediatePropagation(), true);
    });
    await setup(page);
    const before = await saved(page);
    const peer = await otherWindow(page, pageErrors);
    await page.locator('#att-p-open').click();
    await expect(layer(page)).toContainText(originalText);
    await underline(page, before.id, 1);
    const metric = () => page.evaluate((id) =>
      JSON.parse(localStorage.getItem('folio_synthesis_matrix_v7') || '{}').cells?.[id]?.metric?.value, before.id);
    await expect.poll(metric).toContain('paper A');
    const originalMetric = await metric();
    const search = page.locator('#pr-pdf-search');
    await search.fill('Original');
    await search.press('Enter');
    const hits = page.locator('#pr-search-hits-drawer');
    await expect(hits).toContainText(originalText);
    await page.locator('#pr-root-focus').focus();
    await papers(page);
    await page.locator('[data-rp-section=annotations]').click();
    await promote(peer);
    await expect(peer.locator('#status-toast')).toContainText('now the primary file');
    if (jump) {
      await page.locator('[data-rp-page="1"]').first().click();
      await expect(page.getByText('This source belongs to a different PDF.', { exact: false }).first()).toBeVisible();
      await expect(page.locator('.pdf-mark-underline')).toHaveCount(0);
      await page.getByRole('button', { name: 'Open current PDF' }).click();
    } else await page.locator('[data-rp-open]').first().click();
    await expect(layer(page)).toContainText(supplementText);
    await expect(page.locator('.pdf-mark-underline')).toHaveCount(0);
    await expect(search).toHaveValue('');
    await expect(hits).not.toContainText(originalText);
    await search.fill('Original');
    await search.press('Enter');
    await expect(page.locator('#status-toast')).toContainText('No occurrences');
    await expect(hits).not.toContainText(originalText);
    await search.fill('Replaced');
    await search.press('Enter');
    await expect(hits).toContainText(supplementText);
    expect(await metric()).toBe(originalMetric);
    await peer.close();
    expect(pageErrors).toEqual([]);
  });
}

test('Writing identities retain the Reader file through Evidence, Notes, Writer and promotion', async ({ page, pageErrors }) => {
  await setup(page);
  const before = await saved(page);
  await page.locator('#att-p-open').click();
  await expect(layer(page)).toContainText(originalText);
  await underline(page, before.id, 1);
  await papers(page);
  await page.locator('[data-rp-section=annotations]').click();
  await page.locator('.rs-papers-source').filter({ hasText: originalText }).locator('[data-rp-capture]').click();
  await page.locator('#rs-editor form').getByRole('button', { name: 'Save evidence' }).click();
  await expect(page.locator('#rs-editor')).toHaveCount(0);
  await page.locator('[data-section-nav=writing]').click();
  await page.locator('[data-rw-insert]').click();
  await expect(page.locator('.rs-writing-editor')).toHaveValue(/\[@test\] \(p\. 1\)/);
  await page.locator('[data-rw-preview]').click();
  await expect(page.locator('.rs-writing-preview [data-rw-open]')).toHaveAttribute('data-rw-pdf', before.fileId);
  await page.locator('[data-rw-note]').click();
  await expect(page.locator('#obs-live-preview [data-folio-prov]')).toHaveAttribute('data-folio-prov', new RegExp('pdf=' + before.fileId));
  await runPaletteAction(page, 'Research Studio · Project draft');
  await page.locator('[data-rw-writer]').click();
  await page.locator('#rs-send-to-writer [data-append]').click();
  await expect(page.locator('#aos-w-body-ta')).toHaveValue(/\[@test\] \(p\. 1\)/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('folio_office_stats_lab_v1:default')!).writer.bindings.at(-1).pdfId))
    .toBe(before.fileId);
  await inspect(page);
  await promote(page);
  await expect(page.locator('#status-toast')).toContainText('now the primary file');
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
  await runPaletteAction(page, 'Research Studio · Project draft');
  await page.locator('[data-rw-preview]').click();
  await expect(page.locator('.rs-writing-preview')).toContainText('Original PDF unavailable');
  await expect(page.locator('.rs-writing-preview [data-rw-open]')).toHaveCount(0);
  await runPaletteAction(page, 'Obsidian');
  await page.locator('#obs-live-preview [data-folio-prov]').click();
  await expect(page.locator('#status-toast')).toContainText('different PDF');
  expect(pageErrors).toEqual([]);
});

test('Writing retains the Reader file behind a bulleted Stack locator through undo and promotion', async ({ page, pageErrors }) => {
  await page.context().addInitScript(() => {
    let text = '';
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (value: string) => { text = value; }, readText: async () => text,
    } });
  });
  await setup(page);
  const before = await saved(page);
  await page.locator('#att-p-open').click();
  await expect(layer(page)).toContainText(originalText);
  await copyReaderText(page);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('folio_clip_stack_v1') ?? '{}').clips?.[0]?.sourcePdfId))
    .toBe(before.fileId);
  await runPaletteAction(page, 'Research Studio · Project draft');
  const draft = page.locator('.rs-writing-editor');
  await draft.press('Control+Shift+v');
  await page.locator('#cs-picker-format').selectOption('bulleted');
  await page.locator('#cs-picker-q').press('Enter');
  await expect(draft).toHaveValue(/\[@test, p\. 1\]/);
  await draft.press('Control+a');
  await draft.press('Backspace');
  await draft.press('Control+z');
  await page.locator('[data-rw-preview]').click();
  const source = page.locator('.rs-writing-preview [data-rw-open]');
  await expect(source).toHaveAttribute('data-rw-pdf', before.fileId);
  await expect(source).toHaveAttribute('data-rw-page', '1');
  await page.locator('[data-rw-note]').click();
  await expect(page.locator('#obs-live-preview [data-folio-prov]')).toHaveAttribute('data-folio-prov', new RegExp('pdf=' + before.fileId));
  await inspect(page);
  await promote(page);
  await expect(page.locator('#status-toast')).toContainText('now the primary file');
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
  await runPaletteAction(page, 'Research Studio · Project draft');
  await page.locator('[data-rw-preview]').click();
  await expect(page.locator('.rs-writing-preview')).toContainText('Original PDF unavailable');
  await expect(source).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('a Reader clip keeps its PDF through a swap and can become Evidence when that file returns', async ({ page, pageErrors }) => {
  await setup(page);
  const before = await saved(page);
  await page.locator('#att-p-open').click();
  await expect(layer(page)).toContainText(originalText);
  await copyReaderText(page);
  const clips = () => page.evaluate(() => JSON.parse(localStorage.getItem('folio_clip_stack_v1') || '{}').clips);
  await expect.poll(clips).toEqual([expect.objectContaining({ sourceDocId: before.id, sourcePdfId: before.fileId,
    sourceLibraryId: 'default', page: 1, text: originalText })]);
  await inspect(page);
  await promote(page);
  await expect(page.locator('#status-toast')).toContainText('now the primary file');
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
  await page.keyboard.press('Control+Alt+v');
  await page.locator('.cs-card [data-act=jump]').click();
  await expect(page.locator('#status-toast')).toContainText('different PDF');
  // Give the library inspector its full width back after checking the split stack.
  await page.getByRole('button', { name: 'Unsplit', exact: true }).click();
  // Late clips keep their original identity. A different library can reuse
  // both the record ID and file without becoming this project's source.
  await page.evaluate(({ id, fileId }) => {
    for (const [sourceLibraryId, text] of [['default', 'Delayed passage'], ['elsewhere', 'Unrelated library']]) {
      window.dispatchEvent(new CustomEvent('folio:clip', { cancelable: true, detail: {
        sourceDocId: id, sourcePdfId: fileId, sourceLibraryId, text, page: 1,
      } }));
    }
  }, { id: before.id, fileId: before.fileId });
  await papers(page);
  await page.locator('[data-section-nav=evidence]').click();
  await page.locator('[data-clip-import]').click();
  const items = page.locator('#rs-clip-picker [data-clip]');
  await expect(items).toHaveCount(2);
  await expect(items.filter({ hasText: 'Delayed passage' })).toBeDisabled();
  const item = items.filter({ hasText: originalText });
  await expect(item).toBeDisabled();
  await expect(item).toContainText('different PDF');
  await page.keyboard.press('Escape');
  await inspect(page);
  await promote(page);
  await expect(page.locator('#status-toast')).toContainText('now the primary file');
  await papers(page);
  await page.locator('[data-section-nav=evidence]').click();
  await page.locator('[data-clip-import]').click();
  await expect(item).toBeEnabled();
  await item.click();
  await page.locator('#rs-editor form').getByRole('button', { name: 'Save evidence' }).click();
  await expect(page.locator('[data-evidence]')).toContainText(originalText);
  await page.locator('[data-act=source]').click();
  await expect(layer(page)).toContainText(originalText);
  expect(pageErrors).toEqual([]);
});

test('a peer promotion waits for intentional blur before saving an unrelated review draft', async ({ page, pageErrors }) => {
  await setup(page);
  const beta = 'An unrelated paper with pending comments';
  await page.locator('#hidden-file-picker').setInputFiles({
    name: 'beta.bib', mimeType: 'text/plain',
    buffer: Buffer.from('@article{beta, title={' + beta + '}, author={Example, Mara}, year={2010}}'),
  });
  await expect(page.locator('#status-toast')).toContainText('Imported 1 reference');
  const peer = await otherWindow(page, pageErrors);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('#lc-listview').getByText(beta, { exact: true }).first().click();
  await page.locator('[data-dm-tab=annotations]').click();
  const note = page.getByLabel('Personal review comments');
  const id = (await note.getAttribute('data-catalog-doc'))!;
  const draft = 'Still composing this private comment';
  await note.fill(draft);
  await note.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(4, 9));
  await expect(note).toBeFocused();
  expect((await details(page, id))?.comments).not.toBe(draft);
  await page.evaluate(() => {
    const channel = new BroadcastChannel('folio-browser-library');
    channel.onmessage = (event) => {
      if (event.data.primary) {
        document.body.dataset.peerPromotion = 'received';
        channel.close();
      }
    };
  });
  await promote(peer);
  await expect(peer.locator('#status-toast')).toContainText('now the primary file');
  await expect(page.locator('body')).toHaveAttribute('data-peer-promotion', 'received');
  // Wait through both asynchronous attachment-list and catalog reads.
  await expect.poll(async () => (await saved(page)).records[0]?.name).toBe('original.pdf');
  await expect(note).toBeFocused();
  await expect(note).toHaveValue(draft);
  expect(await note.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([4, 9]);
  expect((await details(page, id))?.comments).not.toBe(draft);
  await note.press('Tab');
  await expect.poll(async () => (await details(page, id))?.comments).toBe(draft);
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Loaded 2 references');
  expect((await details(page, id)).comments).toBe(draft);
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

// A legitimate correction may contain the same sentence at the same position.
// Keep the text layer identical and change the file bytes after the EOF marker.
const correction = Buffer.concat([original, Buffer.from('\n% corrected edition\n')]);

test('an edited reading note gains a verified page and keeps that file after replacement', async ({ page, pageErrors }) => {
  await setup(page);
  const before = await saved(page);
  await papers(page);
  await page.locator('[data-rp-detail] [data-rp-note]').click();
  const form = page.locator('#rs-editor form');
  await form.locator('[name=text]').fill('Method belongs to the original study');
  await form.getByRole('button', { name: 'Save evidence' }).click();
  await expect(form).toHaveCount(0);
  await page.locator('[data-section-nav=evidence]').click();
  const item = page.locator('[data-evidence]');
  await item.locator('[data-act=edit]').click();
  await form.locator('[name=page]').fill('1');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(form).toHaveCount(0);
  await expect(item.locator('[data-act=source]')).toBeVisible();
  const entry = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('folio_research_projects_v1')!).libraries[0].projects[0].evidence[0]);
  expect(await entry()).toMatchObject({ pdfId: before.fileId, page: 1 });
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
  await papers(page);
  await page.locator('[data-section-nav=evidence]').click();
  await item.locator('[data-act=source]').click();
  await expect(layer(page)).toContainText(originalText);
  await inspect(page);
  await promote(page);
  await expect(page.locator('#status-toast')).toContainText('now the primary file');
  await papers(page);
  await page.locator('[data-section-nav=evidence]').click();
  await item.locator('[data-act=edit]').click();
  await form.locator('[name=interpretation]').fill('Check this against the previous version');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(form).toHaveCount(0);
  await expect(item).toContainText('different PDF');
  await expect(item.locator('[data-act=source]')).toHaveCount(0);
  expect(await entry()).toMatchObject({ pdfId: before.fileId, page: 1 });
  expect(pageErrors).toEqual([]);
});

test('adding a page to an open note rejects a missed peer promotion and keeps the draft', async ({ page, pageErrors }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'BroadcastChannel', { value: undefined });
    window.addEventListener('storage', (event) => event.stopImmediatePropagation(), true);
  });
  await setup(page);
  const peer = await otherWindow(page, pageErrors);
  await papers(page);
  await page.locator('[data-rp-detail] [data-rp-note]').click();
  const form = page.locator('#rs-editor form');
  await form.locator('[name=text]').fill('Paper note');
  await form.getByRole('button', { name: 'Save evidence' }).click();
  await expect(form).toHaveCount(0);
  await page.locator('[data-section-nav=evidence]').click();
  await page.locator('[data-evidence] [data-act=edit]').click();
  await form.locator('[name=text]').fill('Still editing my original note');
  await form.locator('[name=page]').fill('1');
  await promote(peer);
  await expect(peer.locator('#status-toast')).toContainText('now the primary file');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(form).toContainText('Could not save');
  await expect(form.locator('[name=text]')).toHaveValue('Still editing my original note');
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('folio_research_projects_v1')!).libraries[0].projects[0].evidence[0]);
  expect(stored.text).toBe('Paper note');
  expect(stored.page).toBeUndefined();
  await peer.close();
  expect(pageErrors).toEqual([]);
});

test('repeated words retain the other PDF’s Matrix line when a highlight is erased', async ({ page, pageErrors }) => {
  await setup(page, correction);
  const before = await saved(page);
  const metric = () => page.evaluate((id) =>
    JSON.parse(localStorage.getItem('folio_synthesis_matrix_v7') || '{}').cells?.[id]?.metric, before.id);
  await page.locator('#att-p-open').click();
  await expect(layer(page)).toContainText(originalText);
  await underline(page, before.id, 1);
  const first = (await details(page, before.id)).highlights[0].id;
  await expect.poll(metric).toMatchObject({ contributors: [{ pdfId: before.fileId, annotationId: first }] });
  const originalLine = (await metric()).value;
  await papers(page);
  await page.locator('[data-rp-section=annotations]').click();
  await page.locator('[data-rp-capture]').first().click();
  await page.locator('#rs-editor form').getByRole('button', { name: 'Save evidence' }).click();
  await expect(page.locator('#rs-editor')).toHaveCount(0);
  await page.locator('[data-section-nav=evidence]').click();
  await page.locator('[data-act=source]').click();
  await expect(page.locator('.pdf-evidence-rect').first()).toBeVisible();
  await inspect(page);
  await promote(page);
  await expect(page.locator('#status-toast')).toContainText('now the primary file');
  const corrected = await saved(page);
  expect(corrected.fileId).not.toBe(before.fileId);
  await page.locator('#att-p-open').click();
  await expect(layer(page)).toContainText(originalText);
  await expect(page.locator('.pdf-mark-underline, .pdf-evidence-rect')).toHaveCount(0);
  await underline(page, before.id, 1);
  const second = (await details(page, before.id)).highlights[0].id;
  await expect.poll(metric).toMatchObject({ value: originalLine, contributors: [
    { pdfId: before.fileId, annotationId: first }, { pdfId: corrected.fileId, annotationId: second },
  ] });
  await page.locator('#pr-hl-eraser').click();
  await page.locator('.pdf-mark-underline').first().click();
  await expect(page.locator('.pdf-mark-underline')).toHaveCount(0);
  await expect.poll(metric).toMatchObject({
    value: originalLine, contributors: [{ pdfId: before.fileId, annotationId: first }],
  });
  await inspect(page);
  await promote(page);
  await expect(page.locator('#status-toast')).toContainText('now the primary file');
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
  expect((await metric()).value).toBe(originalLine);
  await papers(page);
  await page.locator('[data-rp-section=matrix]').click();
  await expect(page.locator('.rs-papers-source').first()).toContainText(originalText);
  await page.locator('[data-rp-matrix]').click();
  await page.locator('[data-sm-src-doc="' + before.id + '"]').first().click();
  await expect(page.locator('.pdf-evidence-rect').first()).toBeVisible();
  await expect(page.locator('.pdf-mark-underline').first()).toBeVisible();
  const peer = await otherWindow(page, pageErrors);
  await promote(peer);
  await expect(peer.locator('#status-toast')).toContainText('now the primary file');
  await expect(page.locator('#pr-root-focus')).toHaveAttribute('data-clip-pdf', corrected.fileId);
  await expect(layer(page)).toContainText(originalText);
  await expect(page.locator('.pdf-mark-underline, .pdf-evidence-rect')).toHaveCount(0);
  await peer.close();
  await papers(page);
  await page.locator('[data-rp-section=matrix]').click();
  await expect(page.locator('.rs-papers-source').first()).toContainText('different PDF');
  await page.locator('[data-rp-matrix]').click();
  const field = page.locator('[data-sm-doc="' + before.id + '"][data-sm-col=metric]');
  await expect(page.locator('[data-sm-src-unavailable]')).toBeVisible();
  await field.fill('My own interpretation.');
  await expect(page.locator('[data-sm-src-unavailable], [data-sm-src-doc]')).toHaveCount(0);
  await expect.poll(metric).toMatchObject({ value: 'My own interpretation.' });
  expect((await metric()).contributors).toBeUndefined();
  expect(pageErrors).toEqual([]);
});

test('native primary replacement opens its actual bytes and restores only that file’s marks', async ({ page, pageErrors }) => {
  const id = 'paper-native';
  const hashA = 'a'.repeat(64), hashB = 'b'.repeat(64);
  const pdfId = 'blake3-' + hashA;
  const files = { [hashA]: original.toString('base64'), [hashB]: supplement.toString('base64') };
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
        expected?: { doc_id: string; library_id: string; previous_blake3: string; next_blake3: string };
      }) => {
        if (cmd === 'bootstrap_library_state') return {
          active_library_id: library.id, libraries: [library], documents: [{ document: { ...doc }, tags: [] }],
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
        if (cmd === 'add_document_annotation') sessionStorage.setItem('annotation', JSON.stringify(args));
        return null;
      },
    } });
  }, { id, title, files, hashA, hashB });
  await boot(page);
  await expect(page.locator('#status-toast')).toContainText('Vault hydrated');
  await inspect(page);
  await page.locator('#att-p-open').click();
  await expect(layer(page)).toContainText(originalText);
  await copyReaderText(page);
  const clips = () => page.evaluate(() => JSON.parse(localStorage.getItem('folio_clip_stack_v1') || '{}').clips);
  await expect.poll(clips).toEqual([expect.objectContaining({
    sourceDocId: id, sourceLibraryId: 'library-native', sourcePdfId: pdfId, text: originalText,
  })]);
  await underline(page, id, 1);
  const annotation = await page.evaluate(() => JSON.parse(sessionStorage.getItem('annotation') || '{}'));
  expect(annotation).toMatchObject({ expectedBlake3: hashA, quote: originalText, page: 1 });
  expect(annotation.quads[0].w).toBeGreaterThan(0);
  await inspect(page);
  await promote(page);
  await expect(page.locator('.att-row.is-primary')).toContainText('supplement.pdf');
  for (const cold of [false, true]) {
    if (cold) {
      await page.reload();
      await expect(page.locator('#status-toast')).toContainText('Vault hydrated');
    }
    await papers(page);
    await page.locator('[data-rp-section=annotations]').click();
    const archived = page.locator('.rs-papers-source').filter({ hasText: originalText });
    await expect(archived).toContainText('different PDF');
    await expect(archived.locator('[data-rp-page], [data-rp-capture]')).toHaveCount(0);
    await page.locator('[data-rp-open]').first().click();
    await expect(layer(page)).toContainText(supplementText);
    await expect(page.locator('.pdf-mark-underline')).toHaveCount(0);
  }
  await papers(page);
  await page.locator('[data-section-nav=evidence]').click();
  await page.locator('[data-clip-import]').click();
  await expect(page.locator('#rs-clip-picker [data-clip]').filter({ hasText: originalText })).toBeDisabled();
  await page.keyboard.press('Escape');
  await inspect(page);
  await promote(page);
  await expect(page.locator('.att-row.is-primary')).toContainText('original.pdf');
  await papers(page);
  await page.locator('[data-rp-section=annotations]').click();
  await page.locator('[data-rp-page="1"]').click();
  await expect(layer(page)).toContainText(originalText);
  await expect(page.locator('.pdf-mark-underline').first()).toBeVisible();
  expect(pageErrors).toEqual([]);
});
