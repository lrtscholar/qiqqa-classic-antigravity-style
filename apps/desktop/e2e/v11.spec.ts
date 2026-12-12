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
  const abstractCheck = page.locator('.sd-check[data-check-id="abstract"]');
  await expect(abstractCheck).toHaveClass(/sd-fail/);
  await expect(abstractCheck).toContainText('240 / 200 words');
  await expect(abstractCheck).toContainText('40 over');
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

test('suite backup confirmation starts on Cancel and ignores held Enter', async ({ page, pageErrors }) => {
  await boot(page);
  // Start the browser normally, then supply the desktop IPC response for this dialog.
  await page.evaluate(() => {
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        invoke: async (command: string) => {
          if (command !== 'list_suite_backups') throw new Error(`Unexpected command: ${command}`);
          return [{
            file_name: 'removed-1.json',
            path: 'suite-backups/removed-1.json',
            kind: 'removed',
            saved_at_ms: 1,
            keys: ['folio_word_doc_v8'],
            error: null,
          }];
        },
      },
    });
  });
  await page.keyboard.press('Control+Alt+b');
  const vault = page.getByRole('dialog', { name: /vault/i });
  const opener = vault.getByRole('button', { name: 'Restore removed suites' });
  const confirmation = vault.getByRole('alertdialog', { name: 'Confirm restore' });
  const cancel = confirmation.getByRole('button', { name: 'Cancel' });

  await opener.focus();
  await page.keyboard.down('Enter');
  await expect(cancel).toBeFocused();
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(cancel).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(confirmation.getByRole('button', { name: 'Restore now' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(cancel).toBeFocused();
  await page.keyboard.down('Enter');
  await expect(opener).toBeFocused();
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(confirmation).toHaveCount(0);
  await expect(opener).toBeFocused();

  // Escape closes the entire vault. A later visit requires a new explicit selection.
  await opener.click();
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(vault).toHaveCount(0);
  await page.keyboard.press('Control+Alt+b');
  await expect(opener).toBeVisible();
  await expect(confirmation).toHaveCount(0);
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

test('Open Discovery parses live OpenAlex results and reports unavailable sources', async ({ page, pageErrors, externalRequests }) => {
  // The externalRequests fixture installs the offline route; without it CI reached the real PubMed.
  // This route is registered after it, so it answers OpenAlex while the rest stay offline.
  void externalRequests;
  await page.route(/^https:\/\/api\.openalex\.org\/works\?search=/, (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        results: [
          {
            id: 'https://openalex.org/W1', title: 'Absorptive capacity: A new perspective on learning and innovation',
            publication_year: 1990, doi: 'https://doi.org/10.2307/2393553', cited_by_count: 50000,
            authorships: [{ author: { display_name: 'Wesley M. Cohen' } }, { author: { display_name: 'Daniel A. Levinthal' } }],
            primary_location: { source: { display_name: 'Administrative Science Quarterly' }, landing_page_url: 'https://doi.org/10.2307/2393553' },
            abstract_inverted_index: { Absorptive: [0], capacity: [1], matters: [2] },
          },
          {
            id: 'https://openalex.org/W2', display_name: 'Dynamic capabilities and strategic management', publication_year: 1997,
            authorships: [{ author: { display_name: 'David J. Teece' } }], primary_location: { source: { display_name: 'Strategic Management Journal' } },
            best_oa_location: { pdf_url: 'https://example.org/teece.pdf' },
          },
        ],
      }),
    })
  );
  await boot(page);
  await runPaletteAction(page, 'Open Discovery');
  await page.locator('#od-q').fill('capabilities');
  await page.locator('#od-search-form button[type=submit]').click();
  const status = page.locator('.od-root [role=status]').first();
  await expect(status).toContainText('Added 2 new');
  await expect(status).toContainText(/Unavailable right now: .*Semantic Scholar/);
  await page.locator('#od-filter').fill('');
  await expect(page.locator('.od-item')).toHaveCount(2);
  await expect(page.locator('.od-item').first()).toContainText(/Cohen|Teece/);
  await expect(page.locator('.od-root')).toContainText('Absorptive capacity matters');
  await page.locator('#od-oa').check();
  await expect(page.locator('.od-item')).toHaveCount(1);
  await expect(page.locator('.od-item')).toContainText('Teece');
  expect(pageErrors).toEqual([]);
});
