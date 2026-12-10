import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';

/** Builds a PDF with cross-reference offsets, with '\f' separating pages of text. */
function pdfWithText(text: string): number[] {
  const pages = text.split('\f');
  const pageRefs = pages.map((_, i) => `${4 + 2 * i} 0 R`).join(' ');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageRefs}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  for (const [i, content] of pages.entries()) {
    // Keep lines short so PDF.js extracts all the text.
    const lines = content.split('\n').map((l, j) => `${j === 0 ? '/F1 16 Tf' : '/F1 11 Tf'} (${l}) Tj 0 -20 Td`).join(' ');
    const stream = `BT 54 740 Td ${lines} ET`;
    objs.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + 2 * i} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  }
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Array.from(out, (c) => c.charCodeAt(0));
}

const crossrefWork = {
  status: 'ok',
  message: {
    DOI: '10.2307/2393553',
    title: ['Absorptive Capacity: A New Perspective on Learning and Innovation'],
    author: [{ family: 'Cohen', given: 'Wesley M.' }, { family: 'Levinthal', given: 'Daniel A.' }],
    issued: { 'date-parts': [[1990]] },
    'container-title': ['Administrative Science Quarterly'],
    type: 'journal-article',
    volume: '35',
    issue: '1',
    page: '128-152',
  },
};

test('browser build keeps imported PDFs across reloads and fills details from Crossref and OpenAlex', async ({ page, pageErrors, externalRequests }) => {
  void externalRequests;
  await page.route(/^https:\/\/api\.crossref\.org\/works\/10\.2307%2F2393553/, (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(crossrefWork) })
  );
  await page.route(/^https:\/\/api\.openalex\.org\/works\/doi:10\.2307\/2393553/, (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Absorptive capacity: a new perspective on learning and innovation', doi: 'https://doi.org/10.2307/2393553', publication_year: 1990, abstract_inverted_index: { Firms: [0], learn: [1] }, cited_by_count: 40000 }),
    })
  );
  await boot(page);
  const bytes = pdfWithText('Absorptive Capacity: A New Perspective on Learning and Innovation\nAdministrative Science Quarterly doi:10.2307/2393553');
  await page.evaluate((b) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(b)], 'cohen_levinthal_scan.pdf', { type: 'application/pdf' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, bytes);
  await expect(page.locator('#status-toast')).toContainText('saved in this browser');

  // The record and its PDF survive a reload.
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText(/Loaded 1 reference saved in this browser/);

  await runPaletteAction(page, 'Library');
  await page.locator('text=cohen levinthal scan').first().click();
  await runPaletteAction(page, 'Look up details of the selected record');
  const dialog = page.locator('#reference-lookup-modal');
  await expect(dialog.getByRole('status')).toContainText('Matched through the DOI printed in the PDF');
  await expect(dialog).toContainText('Administrative Science Quarterly');
  await expect(dialog).toContainText('Firms learn');
  // Crossref supplies the bibliographic fields; OpenAlex fills the abstract Crossref lacks.
  await expect(dialog.locator('tr', { hasText: 'Abstract' })).toContainText('OpenAlex');
  await expect(dialog.locator('tr', { hasText: 'Pages' })).toContainText('Crossref');
  await dialog.getByRole('button', { name: /^Apply \d+ fields?$/ }).click();
  await expect(page.locator('#status-toast')).toContainText(/Updated \d+ fields/);

  await page.waitForTimeout(400);
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText(/Loaded 1 reference/);
  const stored = await page.evaluate(
    () =>
      new Promise<{ title: string; doi: string | null; year: number | null; browserStoredPdf?: boolean }[]>((resolve, reject) => {
        const req = indexedDB.open('folio-studio-browser-library');
        req.onsuccess = () => {
          const get = req.result.transaction('docs').objectStore('docs').getAll();
          get.onsuccess = () => resolve(get.result);
          get.onerror = () => reject(get.error);
        };
        req.onerror = () => reject(req.error);
      })
  );
  expect(stored).toHaveLength(1);
  expect(stored[0].doi).toBe('10.2307/2393553');
  expect(stored[0].year).toBe(1990);
  expect(stored[0].title).toBe('Absorptive Capacity: A New Perspective on Learning and Innovation');
  expect(stored[0].browserStoredPdf).toBe(true);
  expect(pageErrors).toEqual([]);
});

test('bookmarklet captures ask before saving and offer the record a look-up', async ({ page, pageErrors }) => {
  const capture = { t: 'Dynamic capabilities and strategic management', a: ['Teece, David J.'], y: '1997', v: 'Strategic Management Journal', u: 'https://example.org/article' };
  await page.goto(`/#folio-capture=${encodeURIComponent(JSON.stringify(capture))}`);
  const dialog = page.locator('#web-capture-modal');
  await expect(dialog).toContainText('Dynamic capabilities and strategic management');
  await expect(dialog).toContainText('nothing has been saved yet');
  expect(page.url()).not.toContain('folio-capture');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#status-toast')).toContainText('Saved "Dynamic capabilities');
  await page.waitForTimeout(400);
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText(/Loaded 1 reference/);

  // Configuration offers the bookmarklet in the browser build.
  await page.keyboard.press('Shift+F1');
  await expect(page.locator('#cfg-bookmarklet')).toHaveAttribute('href', /^javascript:/);
  expect(pageErrors).toEqual([]);
});

test('a DOI the PDF only cites is offered for review, never applied as a match', async ({ page, pageErrors, externalRequests }) => {
  void externalRequests;
  await page.route(/^https:\/\/api\.crossref\.org\/works\/10\.2307%2F2393553/, (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(crossrefWork) })
  );
  await page.route(/^https:\/\/api\.openalex\.org\/works\/doi:/, (route) => route.fulfill({ status: 404, body: '{}' }));
  await page.route(/^https:\/\/api\.(crossref|openalex)\.org\/works\?/, (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok', message: { items: [] }, results: [] }) })
  );
  await boot(page);
  const bytes = pdfWithText('Knowledge Spillovers in Regional Clusters\nWorking paper. We build on Cohen and Levinthal\n(1990), doi:10.2307/2393553');
  await page.evaluate((b) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(b)], 'spillovers_wp.pdf', { type: 'application/pdf' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, bytes);
  await expect(page.locator('#status-toast')).toContainText('saved in this browser');
  await runPaletteAction(page, 'Library');
  await page.locator('text=spillovers wp').first().click();
  await runPaletteAction(page, 'Look up details of the selected record');
  const dialog = page.locator('#reference-lookup-modal');
  await expect(dialog.getByRole('status')).toContainText('whose titles do not match this PDF');
  await expect(dialog).toContainText('Absorptive Capacity');
  await expect(dialog.getByRole('button', { name: /^Apply \d+ fields?$/ })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'This is the one' }).first()).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('the browser build says plainly when an import could not be saved', async ({ page, pageErrors, externalRequests }) => {
  void externalRequests;
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true });
  });
  await boot(page);
  await page.evaluate((b) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(b)], 'unsaved.pdf', { type: 'application/pdf' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, pdfWithText('Unsaved paper'));
  await expect(page.locator('#status-toast')).toContainText('NOT saved in this browser');
  expect(pageErrors).toEqual([]);
});

test('Zotero-familiar Everything search indexes PDFs, opens the match and respects explicit fields', async ({ page, pageErrors }) => {
  await boot(page);
  await page.evaluate((b) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(b)], 'research_notes.pdf', { type: 'application/pdf' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, pdfWithText('Research notes\fThe quartzsignal marker is in the PDF text.'));
  await expect(page.locator('#status-toast')).toContainText('saved in this browser');
  await runPaletteAction(page, 'Open Active Research Library');
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  const layout = page.locator('[data-zotero-layout]');
  const search = layout.getByRole('searchbox', { name: 'Search the library' });
  const grid = layout.getByRole('treegrid', { name: 'Items' });
  await layout.getByRole('combobox', { name: 'Search mode' }).selectOption('everything');
  await search.fill('quartzsignal');
  await layout.getByRole('button', { name: 'Index PDF text (1)' }).click();
  const hit = grid.locator('.zl-td-title .qs-ft');
  await expect(hit).toContainText('Matched in full text (page 2)');
  await expect(hit.locator('mark')).toHaveText('quartzsignal');
  await expect(layout.locator('.qs-status')).toContainText('1 paper matched');
  expectAccessible(await audit(page), 'Zotero-familiar full-text results');

  await layout.getByRole('button', { name: 'Advanced', exact: true }).click();
  const builder = page.getByRole('dialog', { name: 'Advanced search' });
  await builder.getByRole('combobox', { name: 'Field', exact: true }).selectOption('title');
  await builder.getByRole('combobox', { name: 'Operator' }).selectOption('contains');
  await builder.locator('input[data-adv-value]').fill('quartzsignal');
  await builder.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(search).toHaveValue('title:"quartzsignal"');
  await expect(grid.locator('tbody [data-cat-id]')).toHaveCount(0);
  await expect(layout.locator('.qs-status')).toHaveCount(0);
  await search.fill('all:"quartzsignal"');
  await expect(layout.locator('#lc-listview')).toContainText('No items match this view.');

  await search.fill('"quartzsignal"');
  await hit.getByRole('button', { name: 'Open at page 2' }).press('Enter');
  await expect(page.locator('[data-pdf-text-layer="2"]')).toContainText('quartzsignal', { timeout: 15000 });
  await expect(page.locator('#pr-page-input')).toHaveValue('2');
  expect(pageErrors).toEqual([]);
});

test('desktop Everything opens a hit omitted from library hydration', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  const layout = page.locator('[data-zotero-layout]');
  const hitId = 'archived-native-record';
  const row = layout.locator('[data-cat-id="archived-native-record"]');
  await expect(row).toHaveCount(0);

  const pdf = Buffer.from(pdfWithText('Archived study\fThe basaltstamp marker is on page two.')).toString('base64');
  // Start in browser preview, then substitute only the native index and file commands for an
  // otherwise real library and reader. The engine test covers the 500-record hydration limit.
  await page.evaluate(({ hitId, pdf }) => {
    const nativeRecord = {
      id: hitId, doc_kind: 'pdf', content_blake3: 'a'.repeat(64), page_or_spine_cnt: 2,
      title: 'Archived study', authors_display: 'Kim, Sara', year: 2024, venue: 'Field journal',
      doi: null, arxiv_id: null, citekey: 'kim2024archive', abstract_text: '', reading_stage: 'Read',
      rating: 4, is_favourite: false, ocr_status: 'embedded',
    };
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {
        invoke: async (cmd: string, args: { libraryId?: string; docId?: string; query?: string }) => {
          if (cmd === 'search_library_fulltext' && args.query === '+basaltstamp') {
            const document = { ...nativeRecord, library_id: args.libraryId };
            return [[{
              chunk_id: hitId + ':p2', doc_id: hitId, title: document.title, location: 'page:2',
              snippet_html: 'The <b>basaltstamp</b> marker', score: 1,
            }], [{ document, tags: [['Archive', 'manual', 1]] }]];
          }
          if (cmd === 'read_cas_blob_base64') return pdf;
          if (cmd === 'get_document_detail' && args.docId === hitId) return { annotations: [], portals: [], epub_chapters: [] };
          return null;
        },
      },
    });
  }, { hitId, pdf });

  await layout.getByRole('combobox', { name: 'Search mode' }).selectOption('everything');
  const search = layout.getByRole('searchbox', { name: 'Search the library' });
  await search.fill('basaltstamp');
  await expect(row).toContainText('Archived study');
  await expect(row.locator('mark')).toHaveText('basaltstamp');
  await expect(layout.locator('.qs-status')).toContainText('1 paper matched');

  // Opening directly from the page link exercises the hit promotion without preselecting it.
  await row.getByRole('button', { name: 'Open at page 2' }).press('Enter');
  await expect(page.locator('[data-pdf-text-layer="2"]')).toContainText('basaltstamp', { timeout: 20000 });
  await expect(page.locator('#pr-page-input')).toHaveValue('2');
  expect(pageErrors).toEqual([]);
});
