import { boot, expect, runPaletteAction, test } from './fixtures';

/** A one-page PDF whose text holds a DOI, built with correct cross-reference offsets. */
function pdfWithText(text: string): number[] {
  // One line per '\n'; PDF.js drops text that runs off the page, so keep lines short.
  // The first line is set larger, as a title is; PDF.js drops text that runs off the page.
  const lines = text
    .split('\n')
    .map((l, i) => `${i === 0 ? '/F1 16 Tf' : '/F1 11 Tf'} (${l}) Tj 0 -20 Td`)
    .join(' ');
  const stream = `BT 54 740 Td ${lines} ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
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
