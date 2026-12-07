import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';
import { readFileSync } from 'node:fs';

test('Open Discovery filters the local cache instantly with zero network calls', async ({ page, pageErrors, externalRequests }) => {
  await page.addInitScript(() => {
    const now = Date.now();
    const w = (key: string, title: string, year: number, venue: string) => ({
      key, sources: ['openalex'], title, authors: ['Ada Lovelace'], year, venue, doi: '', url: '', oaPdfUrl: '',
      abstract: `${title} abstract`, citedBy: 3, fetchedAt: now,
    });
    localStorage.setItem('folio_open_discovery_v1', JSON.stringify({
      version: 1,
      works: {
        a: w('a', 'Absorptive capacity revisited', 2021, 'Academy of Management Review'),
        b: w('b', 'Routines and dynamic capabilities', 2019, 'Strategic Management Journal'),
        c: w('c', 'Protein folding at scale', 2022, 'Nature'),
      },
      queries: [{ q: 'capabilities', sources: ['openalex'], at: now, keys: ['a', 'b', 'c'] }],
      unpaywallEmail: '',
    }));
  });
  await boot(page);
  await runPaletteAction(page, 'Open Discovery');
  await expect(page.locator('.od-root')).toBeVisible();
  const before = externalRequests.length;
  await page.locator('#od-filter').fill('routines');
  await expect(page.locator('.od-item')).toHaveCount(1);
  await page.locator('#od-filter').fill('');
  await expect(page.locator('.od-item')).toHaveCount(3);
  expect(externalRequests.length - before, 'filtering must stay local').toBe(0);
  expectAccessible(await audit(page), 'Open Discovery');
  expect(pageErrors).toEqual([]);
});

test('Submission Desk flags an over-long abstract and identity leaks', async ({ page, pageErrors }) => {
  await boot(page);
  await page.keyboard.press('Control+Alt+j');
  await expect(page.locator('.sd-root')).toBeVisible();
  await page.locator('#sd-profile').selectOption('amr');
  await page.locator('#sd-source').selectOption('paste');
  const abstract = Array.from({ length: 240 }, (_, i) => `word${i}`).join(' ');
  await page.locator('#sd-paste').fill(`# Title\n\n## Abstract\n${abstract}\n\n## Introduction\nAs we showed in our prior work (Doe, 2020), funded by grant NSF-1234567.\n\n## References\nDoe, J. (2020). Prior work. Journal, 1, 1-2.`);
  await page.locator('#sd-paste').blur();
  await page.locator('#sd-authors').fill('Jane Doe');
  await page.locator('#sd-authors').blur();
  await expect(page.locator('.sd-check.sd-fail').first()).toBeVisible();
  await expect(page.locator('.sd-findings')).toContainText(/grant|self/i);
  await page.locator('#sd-deadline').fill(new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10));
  await page.locator('#sd-plan-form button[type=submit]').click();
  await expect(page.locator('.sd-milestones li')).toHaveCount(7);
  expectAccessible(await audit(page), 'Submission Desk');
  expect(pageErrors).toEqual([]);
});

test('Unified vault backup round-trips suite data through export and restore', async ({ page, pageErrors }, testInfo) => {
  await boot(page);
  // Put a distinctive value into a suite so we can prove it comes back.
  await page.evaluate(() => localStorage.setItem('folio_submission_desk_v1', JSON.stringify({ version: 1, project: 'E2E-ROUNDTRIP-42' })));
  await page.keyboard.press('Control+Alt+b');
  const dlg = page.getByRole('dialog', { name: /vault/i });
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('.studio-table')).toContainText('Submission');
  expectAccessible(await audit(page), 'Vault dialog');
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#svm-export').click()]);
  const file = testInfo.outputPath('backup.json');
  await download.saveAs(file);
  const json = JSON.parse(readFileSync(file, 'utf8'));
  expect(json.format).toBe('folio-unified-backup');
  expect(Array.isArray(json.library.docs)).toBe(true);
  expect(json.studio.entries.folio_submission_desk_v1).toContain('E2E-ROUNDTRIP-42');

  // Wipe the suite, restore from the file and confirm the value is back after the reload.
  await page.evaluate(() => localStorage.removeItem('folio_submission_desk_v1'));
  await page.locator('#svm-restore-file').setInputFiles(file);
  await page.locator('#svm-restore-confirm').click();
  await page.waitForLoadState('load');
  await page.waitForTimeout(1200);
  const restored = await page.evaluate(() => localStorage.getItem('folio_submission_desk_v1'));
  expect(restored).toContain('E2E-ROUNDTRIP-42');
  expect(pageErrors).toEqual([]);
});

test('Research Sync panel lists propagation rules', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Research Sync');
  const dlg = page.getByRole('dialog');
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText(/Obsidian/);
  await expect(dlg).toContainText(/Synthesis Matrix/);
  expectAccessible(await audit(page), 'Research Sync');
  expect(pageErrors).toEqual([]);
});
