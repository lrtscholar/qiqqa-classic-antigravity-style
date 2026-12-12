import type { Page } from '@playwright/test';
import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';

const key = 'folio_word_doc_v8:default';
async function start(page: Page, body: string, captured?: string) {
  await page.addInitScript(({ key, body, captured }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
      libraryId: 'default', title: 'Source comparison', blocks: [
        { kind: 'paragraph', text: body, ...(captured && { captured: [{ start: 0, text: captured }] }) },
      ],
    }));
  }, { key, body, captured });
  await boot(page);
  await runPaletteAction(page, 'Open Qiqqa InCite Citation Manager');
  await clickToolbarButton(page, '#inc-style-menu');
  await page.getByText('IEEE Transactions ([1] Numeric)', { exact: true }).last().click();
}
async function blocks(page: Page): Promise<{ kind: string; text: string; generatedList?: { index: number } }[]> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).blocks, key);
}

test('InCite, Quick Word preview and the generated list agree on 1, 2, 1 in manuscript order', async ({ page, pageErrors }) => {
  await start(page, 'Argument.');
  for (const [i, paper] of ['doc-epub-book', 'doc-fsrs', 'doc-epub-book'].entries()) {
    const cite = page.locator(`[data-inc-quick-cite="${paper}"]`).first();
    await cite.click();
    await expect.poll(async () => ((await blocks(page))[0].text.match(/\[@/g) ?? []).length).toBe(i + 1);
    await expect(page.locator('#inc-style-menu')).toBeAttached();
  }
  const text = (await blocks(page))[0].text;
  expect(text).toBe('Argument. [1] [@ahrens2022smart] [2] [@ye2022stochastic] [1] [@ahrens2022smart]');
  await clickToolbarButton(page, '#inc-add-bib');
  await expect.poll(async () => (await blocks(page)).length).toBe(4);
  const refs = (await blocks(page)).slice(2).map((b) => b.text);
  expect(refs[0]).toMatch(/^\[1\].*How to Take Smart Notes/);
  expect(refs[1]).toMatch(/^\[2\].*A Stochastic Shortest Path/);
  await page.locator('[data-wact=csl-preview]').first().click();
  await expect(page.locator('.word-csl-bib-entry')).toHaveText(refs);
  expectAccessible(await audit(page), 'Quick Word with citation preview');
  await runPaletteAction(page, 'Open Qiqqa InCite Citation Manager');
  await clickToolbarButton(page, '#inc-add-bib');
  await expect(page.locator('[data-wact=doc-title]').first()).toBeVisible();
  expect((await blocks(page)).map((b) => b.text)).toEqual([text, 'References', ...refs]);
  await page.reload();
  await expect(page.locator('#sp-btn-research').first()).toBeAttached();
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(page.locator('[data-wblock="0"]').first()).toHaveValue(text);
  expect((await blocks(page)).map((b) => b.text)).toEqual([text, 'References', ...refs]);
  expect(pageErrors).toEqual([]);
});

test('only authored passages contribute sources and author edits stop automatic list refresh', async ({ page, pageErrors }) => {
  const captured = 'A source includes an example [@ye2022stochastic]. ';
  await start(page, captured + 'Author cites [@ahrens2022smart].', captured);
  await clickToolbarButton(page, '#inc-add-bib');
  await expect.poll(async () => (await blocks(page)).length).toBe(3);
  const last = (await blocks(page))[2];
  expect(last.text).toMatch(/^\[1\].*How to Take Smart Notes/);
  expect(last.generatedList?.index).toBe(1);
  await page.locator('[data-wblock="2"]').first().fill('Manually checked and corrected');
  await expect.poll(async () => (await blocks(page))[2].text).toBe('Manually checked and corrected');
  await runPaletteAction(page, 'Open Qiqqa InCite Citation Manager');
  await clickToolbarButton(page, '#inc-add-bib');
  await expect(page.locator('body')).toContainText('The existing list has manual edits');
  const latest = await blocks(page);
  expect(latest).toHaveLength(3);
  expect(latest[2].text).toBe('Manually checked and corrected');
  expect(pageErrors).toEqual([]);
});
