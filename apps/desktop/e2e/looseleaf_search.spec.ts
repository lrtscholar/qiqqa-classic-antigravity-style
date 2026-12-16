import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';
import { mockNativeHydration } from './native_library_fixture';

test('Library search shows each paper, clears old matches and opens the selected abstract', async ({ page, pageErrors }) => {
  await boot(page);
  const home = page.locator('#sp-global-search');
  await expect(home).toHaveAccessibleName('Search this library');
  await home.fill('"systematic reviews"');
  await home.press('Enter');
  const query = page.locator('#cls-input');
  await expect(query).toHaveAccessibleName('Search this library');
  await expect(page.locator('.cls-paper[data-cls-open=doc-asreview]')).toHaveCount(1);
  await expect(page.locator('.cls-status')).toContainText('Titles, abstracts, authors and tags');
  await query.fill('<zznomatch555>');
  await page.locator('#cls-go').click();
  await expect(page.locator('.cls-status')).toContainText('<zznomatch555>');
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

test('A late catalog page enables its result, with no unknown title or passage exposed', async ({ page, pageErrors }) => {
  await mockNativeHydration(page, true);
  await boot(page);
  await page.evaluate(() => {
    const { __TAURI_INTERNALS__: tauri } = window as unknown as {
      __TAURI_INTERNALS__: { invoke: (cmd: string, args: { question: string }) => Promise<unknown> };
    };
    const original = tauri.invoke;
    tauri.invoke = async (cmd, args) => {
      if (cmd !== 'search_grounded_qa') return original(cmd, args);
      const hit = { doc_id: 'old-native-paper', title: 'An archived study', location: 'page:2',
        score: 1.8, snippet_html: '<b>Older</b> passage' };
      const foreign = { ...hit, doc_id: 'new-library-paper', title: 'Wrong library', snippet_html: 'Foreign text' };
      return [[hit, foreign], [{ ...foreign, sentence: 'Wrong location' }, { ...hit, sentence: 'A second page' }]];
    };
  });
  const home = page.locator('#sp-global-search');
  await home.fill('Older');
  await home.press('Enter');
  const sheet = page.locator('.cls-workspace');
  await expect(sheet.locator('.cls-status')).toContainText('Library index');
  await expect(sheet.locator('.cls-paper, .cls-passage')).toHaveCount(0);
  await expect(sheet.locator('.cls-status')).toContainText('Checking the rest of the library');
  await expect(sheet).not.toContainText('No papers found');
  await page.locator('#cls-input').fill('Next query');
  await page.evaluate(() => window.__folioHydrationTest.finishCatalog());
  await expect(sheet.locator('.cls-paper')).toHaveCount(1);
  await expect(sheet.locator('.cls-status')).not.toContainText('Checking the rest');
  await expect(sheet.locator('.cls-passage')).toHaveAttribute('data-cls-page', '2');
  await expect(sheet).not.toContainText(/Wrong library|Foreign text|Wrong location/);
  await expect(page.locator('#cls-input')).toHaveValue('Next query');
  await expect(page.locator('#cls-input')).toBeFocused();
  expect(pageErrors).toEqual([]);
});

test('A failed native index search includes papers from the rest of the catalog', async ({ page, pageErrors }) => {
  await mockNativeHydration(page, true);
  await boot(page);
  await page.evaluate(() => {
    const { __TAURI_INTERNALS__: tauri } = window as unknown as {
      __TAURI_INTERNALS__: { invoke: (cmd: string, args: object) => Promise<unknown> };
    };
    const original = tauri.invoke;
    tauri.invoke = async (cmd, args) => {
      if (cmd === 'search_grounded_qa') throw new Error('Index unavailable');
      return original(cmd, args);
    };
  });
  await page.locator('#sp-global-search').fill('archived');
  await page.locator('#sp-global-search').press('Enter');
  await expect(page.locator('.cls-status')).toContainText('Checking the rest');
  await page.locator('#cls-input').fill('Editing a different query');
  await page.evaluate(() => window.__folioHydrationTest.finishCatalog());
  await expect(page.locator('.cls-paper')).toContainText('An archived study');
  await expect(page.locator('.cls-status')).toContainText('1 paper for “archived”');
  await expect(page.locator('#cls-input')).toHaveValue('Editing a different query');
  expect(pageErrors).toEqual([]);
});

for (const indexed of [false, true]) {
  test(`Ask ${indexed ? 'keeps indexed page links' : 'finds newly loaded abstracts after an index failure'} when a catalog finishes`, async ({ page, pageErrors }) => {
    await mockNativeHydration(page, true, true);
    await boot(page);
    await page.evaluate((indexed) => {
      const { __TAURI_INTERNALS__: tauri } = window as unknown as {
        __TAURI_INTERNALS__: { invoke: (cmd: string, args: object) => Promise<unknown> };
      };
      const original = tauri.invoke;
      tauri.invoke = async (cmd, args) => {
        if (cmd !== 'search_grounded_qa') return original(cmd, args);
        if (!indexed) throw new Error('Index unavailable');
        const passage = { doc_id: 'old-native-paper', title: 'An archived study', location: 'page:2',
          score: 1, sentence: 'Another device in the archived study.' };
        return [[], [passage, { ...passage, doc_id: 'new-library-paper', sentence: 'Wrong library' }]];
      };
    }, indexed);
    await runPaletteAction(page, 'Open Active Research Library');
    await page.locator('#lc-quick-search').fill('another device');
    await page.locator('#lc-ask-qa').click();
    const drawer = page.getByRole('region', { name: 'Ask results' });
    await expect(drawer).toContainText('Checking the rest of this library');
    await expect(drawer.locator('[data-qa-open]')).toHaveCount(0);
    await page.evaluate(() => window.__folioHydrationTest.finishCatalog());
    const passage = drawer.locator('[data-qa-open]');
    await expect(passage).toHaveCount(1);
    await expect(passage).toHaveAttribute('data-qa-open', indexed ? 'old-native-paper' : 'current-native-paper');
    await expect(passage).toHaveAttribute('data-qa-page', indexed ? '2' : '');
    await expect(drawer).toContainText(indexed ? 'Another device in the archived study.' : 'Abstract updated by another device.');
    await expect(drawer).not.toContainText('Wrong library');
    await page.locator('#lc-close-qa').click();
    await expect(drawer).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
}

test('Ask cannot replace a new edit while the catalog filter is debounced', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.evaluate(() => {
    const { __TAURI_INTERNALS__: tauri } = window as unknown as {
      __TAURI_INTERNALS__: { invoke: (cmd: string, args: object) => Promise<unknown> };
    };
    const original = tauri.invoke;
    tauri.invoke = async (cmd, args) => {
      if (cmd !== 'search_grounded_qa') return original(cmd, args);
      // Deliver the old answer in the very same turn as the next keystroke.
      const input = document.querySelector<HTMLInputElement>('#lc-quick-search')!;
      input.focus();
      input.value = 'Different current study';
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      return [[], [{ doc_id: 'current-native-paper', title: 'Different current study',
        score: 1, location: 'abstract', sentence: 'Obsolete answer' }]];
    };
  });
  const input = page.locator('#lc-quick-search');
  await input.fill('Different');
  await page.locator('#lc-ask-qa').click();
  await expect(input).toHaveValue('Different current study');
  // Check after both the original refresh and a possible rescheduled update.
  await page.waitForTimeout(400);
  await expect(input).toHaveValue('Different current study');
  await expect(input).toBeFocused();
  await expect(page.locator('#lc-close-qa')).toHaveCount(0);
  await expect(page.getByText('Obsolete answer')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('Ask immediately after typing leaves its answer open', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('#lc-quick-search').evaluate((input: HTMLInputElement) => {
    input.value = 'FSRS';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('lc-ask-qa')!.click();
  });
  const answer = page.locator('[data-qa-open="doc-fsrs"]');
  await expect(answer).toBeVisible();
  // Cross the 160 ms debounce window as part of the assertion.
  await page.waitForTimeout(300);
  await expect(answer).toBeVisible();
  await answer.click();
  await expect(page.locator('[data-reader-document-id="doc-fsrs"] #pr-stage')).toBeVisible();
  expect(pageErrors).toEqual([]);
});
