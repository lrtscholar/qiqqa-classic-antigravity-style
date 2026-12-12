import type { Locator, Page } from '@playwright/test';
import { audit, boot, clickToolbarButton, expect, expectAccessible, test } from './fixtures';

async function openPapers(page: Page) {
  await boot(page);
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-section-nav="papers"]').click();
  await expect(page.locator('[data-rp-view="doc-fsrs"]')).toBeVisible();
}

async function selectPassage(origin: Locator, text: string) {
  await origin.locator('.rs-papers-passage').evaluate((paragraph, part) => {
    const node = paragraph.firstChild!;
    const start = node.textContent!.indexOf(part);
    if (start < 0) throw new Error('Passage not found in this source');
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + part.length);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  }, text);
}

test('failed membership writes retain state and keyboard removal focuses the adjacent paper', async ({ page, pageErrors }) => {
  await openPapers(page);
  const member = (id: string) => page.locator(`[data-rp-results] [data-rp-member="${id}"]`);
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'folio_research_projects_v1') {
        Storage.prototype.setItem = set;
        throw new DOMException('Test quota exceeded', 'QuotaExceededError');
      }
      set.call(this, key, value);
    };
  });
  await member('doc-fsrs').press('Space');
  await expect(page.locator('[data-rp-error]')).toBeVisible();
  await expect(member('doc-fsrs')).toBeFocused();
  await expect(member('doc-fsrs')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-rp-detail] [data-rp-member]')).toHaveAttribute('aria-pressed', 'false');

  for (const id of ['doc-fsrs', 'doc-asreview', 'doc-epub-book']) {
    await member(id).press('Enter');
    await expect(member(id)).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(page.locator('[data-rp-error]')).toBeHidden();
  await page.locator('[data-rp-scope="project"]').click();
  const list = page.locator('[data-rp-view]');
  await expect(list).toHaveCount(3);
  const [first, middle, last] = await list.evaluateAll((buttons) => buttons.map((b) => b.getAttribute('data-rp-view')!));
  await list.nth(1).press('Enter');
  await member(middle).press('Space');
  const next = page.locator(`[data-rp-view="${last}"]`);
  await expect(next).toBeFocused();
  await expect(next).toBeInViewport();
  await expect(next).toHaveAttribute('aria-current', 'true');
  await member(last).press('Enter');
  await expect(list).toHaveCount(1);
  await expect(list).toBeFocused();
  await member(first).press('Enter');
  await expect(list).toHaveCount(0);
  await expect(page.locator('[data-rp-search]')).toBeFocused();
  await expect(page.locator('[data-rp-search]')).toBeInViewport();
  await page.locator('[data-section-nav="overview"]').click();
  await page.locator('[data-section-nav="papers"]').click();
  await expect(page.locator('[data-rp-scope="project"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(list).toHaveCount(0);
  expectAccessible(await audit(page), 'Empty project after removing its last paper');
  expect(pageErrors).toEqual([]);
});

test('comparison retains a second choice, reflows and restores the original search and filters', async ({ page, pageErrors }) => {
  await openPapers(page);
  const search = page.locator('[data-rp-search]');
  await search.fill('xYe 2022');
  await search.press('Home');
  await search.press('Delete');
  await expect(search).toHaveValue('Ye 2022');
  await expect(search).toBeFocused();
  expect(await search.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(0);
  await page.locator('[data-rp-stage]').selectOption('Read');
  await page.locator('[data-rp-order]').selectOption('oldest');
  await page.locator('[data-rp-faves]').click();
  await page.locator('[data-rp-compare="doc-fsrs"]').click();
  await expect(search).toBeFocused();
  await expect(page.locator('[data-rp-view="doc-fsrs"]')).toHaveCount(0);
  await expect(page.locator('.rs-papers-heading')).toHaveCount(1);
  await search.fill('@ahrens2022smart');
  const second = page.locator('[data-rp-view="doc-epub-book"]');
  await second.click();
  await expect(page.locator('.rs-papers-heading')).toHaveCount(2);
  await expect(page.locator('.rs-papers-connections')).toContainText('Paper 2 only');
  await page.locator('[data-section-nav="evidence"]').click();
  await page.locator('[data-section-nav="papers"]').click();
  await expect(search).toHaveValue('@ahrens2022smart');
  await expect(second).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.rs-papers-heading')).toHaveCount(2);
  expectAccessible(await audit(page), 'Restored comparison');

  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 820, height: 820 });
  await second.press('Enter');
  const back = page.locator('[data-rp-back]');
  await expect(back).toBeFocused();
  await expect(back).toBeInViewport();
  await expect(page.locator('.rs-papers-source-paper').nth(1)).toContainText('Paper 2 · @ahrens2022smart');
  expectAccessible(await audit(page), 'Narrow paper comparison');
  await page.setViewportSize({ width: 490, height: 820 });
  const labels = page.locator('.rs-papers-source-paper');
  await expect.poll(() => labels.evaluateAll(([a, b]) =>
    b.getBoundingClientRect().top > a.getBoundingClientRect().bottom)).toBe(true);
  await labels.last().scrollIntoViewIfNeeded();
  expectAccessible(await audit(page), 'Stacked paper sources');
  await page.setViewportSize({ width: 820, height: 820 });
  await back.press('Enter');
  await expect(second).toBeFocused();
  await expect(second).toBeInViewport();
  await page.setViewportSize(viewport);
  await page.locator('[data-rp-end]').click();
  await expect(page.locator('[data-rp-compare="doc-fsrs"]')).toBeFocused();
  await expect(search).toHaveValue('Ye 2022');
  await expect(page.locator('[data-rp-order]')).toHaveValue('oldest');
  await expect(page.locator('[data-rp-stage]')).toHaveValue('Read');
  await expect(page.locator('[data-rp-faves]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-rp-view="doc-fsrs"]')).toHaveAttribute('aria-current', 'true');
  expect(pageErrors).toEqual([]);
});

test('matrix source and answer capture their own selections, provenance and location', async ({ page, pageErrors }) => {
  await openPapers(page);
  await page.evaluate(() => {
    const sample = {
      value: 'Model answer for this test only', verified: false, autoExtracted: true, fillMethod: 'local-model',
      sourceQuote: 'Distinct saved source passage for this test only',
    };
    localStorage.setItem('folio_synthesis_matrix_v7', JSON.stringify({
      columns: [{ id: 'method', label: 'Method', builtIn: false }],
      cells: {
        'doc-fsrs': { method: { ...sample, sourceKind: 'highlight p. 4', sourcePage: 4 } },
        'doc-epub-book': { method: { ...sample, sourceKind: 'highlight p. 3', sourcePage: 3 } },
      },
    }));
  });
  await page.locator('[data-rp-view="doc-fsrs"]').click();
  await page.locator('[data-rp-section="matrix"]').click();
  const answer = page.locator('[data-rp-origin="answer"]');
  const saved = page.locator('[data-rp-origin="saved"]');
  const editor = page.locator('#rs-editor');
  const sourceAction = saved.getByRole('button', { name: 'Capture saved text' });
  const answerAction = answer.getByRole('button', { name: 'Capture answer' });
  await saved.locator('summary').click();
  await expect(sourceAction).toBeVisible();
  await sourceAction.scrollIntoViewIfNeeded();
  expectAccessible(await audit(page), 'Matrix answer and saved text');
  await page.locator('.rs-papers-source').evaluate((card) => {
    const [first, second] = card.querySelectorAll('.rs-papers-passage');
    const range = document.createRange();
    range.setStart(first.firstChild!, 2);
    range.setEnd(second.firstChild!, 5);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await sourceAction.click();
  await expect(editor).toHaveCount(0);
  await selectPassage(saved, 'saved source passage');
  await answerAction.click();
  await expect(editor).toHaveCount(0);
  await sourceAction.click();
  await expect(editor.locator('[name="text"]')).toHaveValue('saved source passage');
  await expect(editor.locator('[name="text"]')).not.toBeEditable();
  await expect(editor.locator('[name="page"]')).toHaveValue('4');
  await expect(editor.locator('.rs-source-strip')).toContainText('Sample · Saved matrix text · highlight p. 4');
  await editor.getByRole('button', { name: 'Save evidence' }).click();
  await expect(editor).toHaveCount(0);

  await selectPassage(answer, 'Model answer');
  await answerAction.click();
  await expect(editor.locator('[name="text"]')).toHaveValue('Model answer');
  await expect(editor.locator('.rs-source-strip')).toContainText('Sample · Matrix suggestion · Local model answer');
  await editor.getByRole('button', { name: 'Save evidence' }).click();
  await expect(editor).toHaveCount(0);
  const evidence = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('folio_research_projects_v1')!).libraries[0].projects[0].evidence);
  expect(evidence).toEqual([
    expect.objectContaining({ docId: 'doc-fsrs', page: 4, checked: false, text: 'Model answer', kind: 'Sample · Matrix suggestion · Local model answer' }),
    expect.objectContaining({ docId: 'doc-fsrs', page: 4, checked: false, text: 'saved source passage', kind: 'Sample · Saved matrix text · highlight p. 4' }),
  ]);

  await page.locator('[data-rp-view="doc-epub-book"]').click();
  await expect(answer.locator('[data-rp-page="3"]')).toHaveText('Open chapter 3');
  await saved.locator('summary').click();
  await sourceAction.click();
  await expect(editor.locator('[name="text"]')).toHaveValue('Distinct saved source passage for this test only');
  await expect(editor.locator('.rs-source-strip')).toContainText('Saved matrix text · highlight chapter 3');
  await expect(editor.locator('[name="page"]')).toHaveValue('3');
  await editor.getByRole('button', { name: 'Cancel' }).click();
  expect(pageErrors).toEqual([]);
});
