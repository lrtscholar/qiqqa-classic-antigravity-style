import { boot, expect, runPaletteAction, test } from './fixtures';

test('journal radar: New badges, keyboard triage, open-access link and a real 7-day digest', async ({ page, pageErrors, externalRequests }) => {
  await page.addInitScript(() => {
    const day = 864e5;
    const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
    const mk = (doi: string, title: string, published: string, downloadedAtMs: number, oa?: string) => ({
      doi, title, authors: ['Doe, J.'], authors_display: 'Doe, J.', year: 2026, published_date: published,
      venue: 'Academy of Management Review', issns: ['0363-7425'], abstract_text: `${title} abstract`,
      url: `https://doi.org/${doi}`, work_type: 'journal-article', cited_by_count: 1, citekey: doi.replace(/\W/g, ''),
      bibtex: '', syncSource: 'openalex-live', downloadedAtMs, oa_url: oa,
    });
    if (!localStorage.getItem('folio_journal_alerts_v10')) {
      const now = Date.now();
      localStorage.setItem('folio_journal_seen_v1', String(now - 2 * day));
      localStorage.setItem('folio_journal_alerts_v10', JSON.stringify({
        localPool: [
          mk('10.5465/amr.1', 'Routines and organizational memory', ymd(now - day), now - day, 'https://example.org/oa.pdf'),
          mk('10.5465/amr.2', 'Platform ecosystems and complementors', '2025-05-01', now - 20 * day),
        ],
        lastPoolSyncMs: now, lastSyncSource: 'openalex-live', sortMode: 'newest',
      }));
    }
  });
  await boot(page);
  await runPaletteAction(page, 'ABDC (A* & A)');
  const cards = page.locator('[data-jw-card-doi]');
  await expect(cards).toHaveCount(2);
  await expect(page.locator('.jw-new-badge')).toHaveCount(1);
  await expect(page.locator('[data-jw-card-doi="10.5465/amr.1"] .jw-new-badge')).toBeVisible();
  await expect(page.locator('[data-jw-oa="10.5465/amr.1"]')).toHaveAttribute('href', 'https://example.org/oa.pdf');
  await expect(page.locator('.jw-triage-hint')).toContainText('J/K');

  // Keyboard triage: J moves, S stars the focused article, focus stays on it after the re-render.
  await cards.first().focus();
  await page.keyboard.press('j');
  const second = await cards.nth(1).getAttribute('data-jw-card-doi');
  await expect(page.locator(`[data-jw-card-doi="${second}"]`)).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('s');
  await expect(page.locator(`[data-jw-star="${second}"]`)).toHaveText('★');
  await expect(page.locator(`[data-jw-card-doi="${second}"]`)).toHaveAttribute('aria-current', 'true');

  // The digest covers the last 7 days only.
  await page.locator('[data-jw-subview="digest"]').click();
  const md = page.getByLabel('Weekly digest in Markdown');
  await expect(md).toContainText('Routines and organizational memory');
  await expect(md).not.toContainText('Platform ecosystems');

  // A saved view stores the whole filter state and restores it in one click.
  await page.locator('[data-jw-subview="stream"]').click();
  await page.locator('#jw-sort').selectOption('is-referenced-by-count');
  await page.locator('#jw-status-filter').selectOption('starred');
  await page.locator('#jw-save-view').click();
  const view = page.locator('[data-jw-alert]').filter({ hasText: 'View:' }).first();
  await expect(view).toContainText('starred');
  await expect(view).toContainText('by citations');
  await page.locator('#jw-sort').selectOption('published');
  await page.locator('#jw-status-filter').selectOption('all');
  await view.click();
  await expect(page.locator('#jw-sort')).toHaveValue('is-referenced-by-count');
  await expect(page.locator('#jw-status-filter')).toHaveValue('starred');
  await expect(cards).toHaveCount(1);
  expect(externalRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

/** A minimal one-page PDF (valid cross-reference offsets). */
function tinyPdf(text: string): Buffer {
  const stream = `BT /F1 14 Tf 54 740 Td (${text}) Tj ET`;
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
  return Buffer.from(out, 'latin1');
}

test('adding a pool article with an open-access link fetches its PDF, and a failed fetch keeps the record', async ({ page, pageErrors }) => {
  await page.addInitScript(() => {
    const mk = (doi: string, title: string, oa: string) => ({
      doi, title, authors: ['Doe, J.'], authors_display: 'Doe, J.', year: 2026, published_date: '2026-11-02',
      venue: 'Academy of Management Review', issns: ['0363-7425'], abstract_text: `${title} abstract`,
      url: `https://doi.org/${doi}`, work_type: 'journal-article', cited_by_count: 1, citekey: doi.replace(/\W/g, ''),
      bibtex: '', syncSource: 'openalex-live', downloadedAtMs: Date.now(), oa_url: oa,
    });
    if (!localStorage.getItem('folio_journal_alerts_v10')) {
      localStorage.setItem('folio_journal_alerts_v10', JSON.stringify({
        localPool: [
          mk('10.5465/amr.oa', 'Open routines and memory', 'https://repo.example.org/oa.pdf'),
          mk('10.5465/amr.wall', 'Paywalled platform ecosystems', 'https://publisher.example.com/landing'),
        ],
        lastPoolSyncMs: Date.now(), lastSyncSource: 'openalex-live',
      }));
    }
  });
  const pdf = tinyPdf('Open routines and memory');
  await page.route('https://repo.example.org/oa.pdf', (route) =>
    route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: pdf })
  );
  await page.route('https://publisher.example.com/landing', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' }, body: '<html>Sign in to read</html>' })
  );
  await boot(page);
  await runPaletteAction(page, 'ABDC (A* & A)');
  await page.locator('[data-jw-grab="10.5465/amr.oa"]').click();
  await expect(page.locator('#status-toast')).toContainText('with its open-access PDF (saved in this browser)');
  const stored = await page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('folio-studio-browser-library');
        req.onsuccess = () => {
          const c = req.result.transaction('pdfs', 'readonly').objectStore('pdfs').count();
          c.onsuccess = () => resolve(c.result);
          c.onerror = () => reject(c.error);
        };
        req.onerror = () => reject(req.error);
      })
  );
  expect(stored).toBe(1);

  await page.locator('[data-jw-grab="10.5465/amr.wall"]').click();
  await expect(page.locator('#status-toast')).toContainText('open-access PDF was NOT attached (the link gave a web page, not a PDF');
  await expect(page.locator('#status-toast')).toContainText('the link is kept in the record');
  expect(pageErrors).toEqual([]);
});
