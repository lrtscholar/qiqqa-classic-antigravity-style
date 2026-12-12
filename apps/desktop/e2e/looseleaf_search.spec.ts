import { audit, boot, expect, expectAccessible, test } from './fixtures';
import { mockNativeHydration } from './native_library_fixture';

test('Library search shows each paper, clears old matches and opens the selected abstract', async ({ page, pageErrors }) => {
  await boot(page);
  const home = page.locator('#sp-global-search');
  await expect(home).toHaveAccessibleName('Search this library');
  await home.fill('review');
  await home.press('Enter');
  const query = page.locator('#cls-input');
  await expect(query).toHaveAccessibleName('Search this library');
  await expect(page.locator('.cls-paper[data-cls-open=doc-asreview]')).toHaveCount(1);
  await expect(page.locator('.cls-status')).toContainText('Titles, abstracts, authors and tags');
  await query.fill('<img src=x>');
  await page.locator('#cls-go').click();
  await expect(page.locator('.cls-status')).toContainText('<img src=x>');
  await expect(page.locator('.cls-workspace img, .cls-paper, .cls-passage')).toHaveCount(0);
  await query.fill('');
  await query.press('Enter');
  await expect(page.locator('.cls-status')).toContainText('Enter a title');
  await query.fill('FSRS');
  await query.press('Enter');
  await expect(query).toBeFocused();
  await page.setViewportSize({ width: 690, height: 825 });
  expectAccessible(await audit(page), 'Narrow Library search');
  await page.locator('.cls-passage[data-cls-open=doc-fsrs]').press('Enter');
  await expect(page.locator('[data-reader-document-id="doc-fsrs"] #pr-stage')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('Search rejects a late native response and keeps edits while the index returns multiple chunks', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  await boot(page);
  await page.evaluate(() => {
    const w = window as unknown as {
      __TAURI_INTERNALS__: { invoke: (cmd: string, args: { question: string }) => Promise<unknown> };
      resolveSearch: Record<string, () => void>;
    };
    w.resolveSearch = {};
    const original = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = (cmd, args) => {
      if (cmd !== 'search_grounded_qa') return original(cmd, args);
      const hit = { doc_id: 'current-native-paper', title: 'Different current study', location: 'page 1',
        score: 1.8, snippet_html: '<b>' + args.question + '</b> &amp; &lt;img&gt;' };
      return new Promise(resolve => {
        w.resolveSearch[args.question] = () => resolve([[hit, { ...hit, location: 'page 2' }], []]);
      });
    };
  });
  const home = page.locator('#sp-global-search');
  await home.fill('first');
  await home.press('Enter');
  const query = page.locator('#cls-input');
  await query.fill('second');
  await query.press('Enter');
  await query.fill('still editing');
  const finish = (q: string) => page.evaluate(question => {
    (window as unknown as { resolveSearch: Record<string, () => void> }).resolveSearch[question]();
  }, q);
  await finish('second');
  await expect(page.locator('.cls-paper')).toHaveCount(1);
  await finish('first');
  await expect(page.locator('.cls-paper')).toContainText('second & <img>');
  await expect(page.locator('.cls-paper img')).toHaveCount(0);
  await expect(query).toHaveValue('still editing');
  await expect(query).toBeFocused();
  expect(pageErrors).toEqual([]);
});
