import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';

test('the classic Notes, Flashcards and Brainstorm tabs open the one vault and Anki studio, empty on a fresh profile', async ({
  page,
  pageErrors,
}) => {
  await boot(page);
  await runPaletteAction(page, 'Open Markdown Research Notes');
  await expect(page.locator('#obs-empty-title')).toBeVisible();
  expectAccessible(await audit(page), 'Notes tab (empty vault)');

  await page.locator('#obs-empty-new').click();
  await expect(page.locator('#obs-empty-title')).toHaveCount(0);
  const noteCount = await page.evaluate(() => {
    const raw = localStorage.getItem('folio_knowledge_suites_v1');
    return raw ? (JSON.parse(raw) as { obsidian: { notes: unknown[] } }).obsidian.notes.length : -1;
  });
  expect(noteCount, 'the note made in the Notes tab is stored in the vault').toBe(1);

  await runPaletteAction(page, 'Open FSRS-6 flashcards');
  await expect(page.locator('[data-ank-view="study"]')).toBeVisible();
  expectAccessible(await audit(page), 'Flashcards tab (Anki studio)');

  await runPaletteAction(page, 'Open Infinite Brainstorm Canvas');
  await page.waitForTimeout(500);
  expectAccessible(await audit(page), 'Brainstorm tab');
  expect(pageErrors).toEqual([]);
});

test('a type-in-answer card shows what was typed against the answer', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open FSRS-6 flashcards');
  await page.locator('[data-ank-view="create"]').click();
  await page.locator('[data-ank-creator="basic"]').click();
  await page.locator('#ank-new-front').fill('Who developed transaction cost economics?');
  await page.locator('#ank-new-back').fill('Williamson');
  await page.locator('#ank-new-typeans').check();
  await page.locator('#ank-save-card-btn').click();
  await page.locator('[data-ank-view="study"]').click();
  const input = page.locator('#ank-type-answer');
  await expect(input).toBeVisible();
  await input.fill('Wiliamson');
  await input.press('Enter');
  const compare = page.locator('.fks-typed-compare');
  await expect(compare).toContainText('Not quite');
  await expect(compare).toContainText('Williamson');
  expectAccessible(await audit(page), 'Anki type-in-answer');
  expect(pageErrors).toEqual([]);
});

test('the Anki export view is honest about what the browser can write', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Anki');
  await page.locator('[data-ank-view="sync"]').click();
  await expect(page.locator('#ank-export-tsv')).toBeVisible();
  // .apkg packages are written by the desktop engine; the browser build does not offer the button.
  await expect(page.locator('#ank-export-apkg')).toHaveCount(0);
  await expect(page.locator('#ank-connect-pull')).toBeVisible();
  expectAccessible(await audit(page), 'Anki export and AnkiConnect');
  expect(pageErrors).toEqual([]);
});

test('Notion starts with empty template databases, including IRB protocols', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Notion');
  const dbNames = await page.evaluate(() => {
    const raw = localStorage.getItem('folio_knowledge_suites_v1');
    const st = raw ? (JSON.parse(raw) as { notion: { databases: { name: string; rows: unknown[] }[] } }) : null;
    return st ? st.notion.databases.map((d) => `${d.name}:${d.rows.length}`) : [];
  });
  expect(dbNames.some((n) => /^IRB/.test(n))).toBe(true);
  expect(dbNames.every((n) => n.endsWith(':0')), `no invented rows: ${dbNames.join(', ')}`).toBe(true);
  expect(pageErrors).toEqual([]);
});
