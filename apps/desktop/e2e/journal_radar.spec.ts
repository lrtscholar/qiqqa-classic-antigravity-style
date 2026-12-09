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
