import type { Page } from '@playwright/test';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

const first = 'Folio browser fixture alpha';
const other = 'Independent browser fixture beta';
const remoteTag = 'cross-tab-fixture-tag';

async function importReference(page: Page, title: string) {
  const key = title === first ? 'fixtureAlpha' : 'fixtureBeta';
  const bib = `@article{${key}, title={${title}}, author={Example, Fixture}, year={2001}}`;
  await page.locator('#hidden-file-picker').setInputFiles([
    { name: `${key}.bib`, mimeType: 'text/plain', buffer: Buffer.from(bib) },
  ]);
  await expect(page.locator('#status-toast')).toContainText('Imported 1 reference');
}

async function tagsOnDisk(page: Page, title = first): Promise<string[] | undefined> {
  return page.evaluate(async (title) => {
    const result = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await result(indexedDB.open('folio-studio-browser-library'));
    try {
      const docs = await result(db.transaction('docs', 'readonly').objectStore('docs').getAll());
      return docs.find((d) => d.title === title)?.tags;
    } finally {
      db.close();
    }
  }, title);
}

async function secondTab(page: Page, errors: string[], receiveBroadcasts: boolean) {
  const tab = await page.context().newPage();
  tab.on('pageerror', (error) => errors.push(error.message));
  if (!receiveBroadcasts) {
    // A suspended tab may not see the other tab's message before its own save.
    await tab.addInitScript(() => Object.defineProperty(window, 'BroadcastChannel', { value: undefined }));
  }
  await boot(tab);
  return tab;
}

async function showTagEditor(page: Page) {
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('#lc-listview').getByText(first, { exact: true }).first().click();
  await page.locator('[data-dm-tab="annotations"]').click();
  await expect(page.locator('#dm-tag-input')).toBeVisible();
}

async function addTag(page: Page, text: string) {
  const input = page.locator('#dm-tag-input');
  await input.fill(text);
  await input.press('Enter');
  await expect(page.locator(`[data-rm-tag="${text}"]`)).toBeVisible();
}

async function showPapers(page: Page) {
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-section-nav="papers"]').click();
  await expect(page.locator('[data-rp-results]')).toContainText(first);
}

test('a classic tag refreshes open Papers and survives an unrelated import in the other tab', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  const tab = await secondTab(page, pageErrors, true);
  await showPapers(tab);
  const search = tab.locator('[data-rp-search]');
  await search.fill(remoteTag);
  await search.evaluate((input: HTMLInputElement) => input.setSelectionRange(1, 4, 'backward'));
  await expect(tab.locator('[data-rp-view]')).toHaveCount(0);
  await showTagEditor(page);
  await addTag(page, remoteTag);
  await expect.poll(() => tagsOnDisk(page)).toEqual(['imported', remoteTag]);
  await expect(tab.locator('[data-rp-results]')).toContainText(first);
  await expect(search).toHaveValue(remoteTag);
  await expect(search).toBeFocused();
  expect(await search.evaluate((input: HTMLInputElement) =>
    [input.selectionStart, input.selectionEnd, input.selectionDirection])).toEqual([1, 4, 'backward']);
  const member = tab.locator('[data-rp-results] [data-rp-member]');
  await member.click();
  await expect(member).toHaveAttribute('aria-pressed', 'true');
  await importReference(tab, other);
  await expect.poll(() => tagsOnDisk(tab, other)).toEqual(['imported']);
  await tab.reload();
  await expect.poll(() => tagsOnDisk(tab)).toEqual(['imported', remoteTag]);
  await showPapers(tab);
  await search.fill(remoteTag);
  await expect(member).toHaveAttribute('aria-pressed', 'true');
  await tab.close();
  expect(pageErrors).toEqual([]);
});

test('a stale tab without broadcasts writes only its new import', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  const tab = await secondTab(page, pageErrors, false);
  await showPapers(tab);
  await showTagEditor(page);
  await addTag(page, remoteTag);
  await expect.poll(() => tagsOnDisk(page)).toEqual(['imported', remoteTag]);
  await tab.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    const titles: string[] = [];
    Object.assign(window, { writtenTitles: titles });
    IDBObjectStore.prototype.put = function (record, key) {
      if (this.name === 'docs') titles.push(record.title);
      return put.call(this, record, key);
    };
  });
  await importReference(tab, other);
  await expect.poll(() => tagsOnDisk(tab, other)).toEqual(['imported']);
  expect(await tab.evaluate(() => (window as Window & { writtenTitles?: string[] }).writtenTitles)).toEqual([other]);
  expect(await tagsOnDisk(page)).toEqual(['imported', remoteTag]);
  await tab.close();
  expect(pageErrors).toEqual([]);
});

test('concurrent edits to the same record keep the saved version and warn the stale tab', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  const tab = await secondTab(page, pageErrors, false);
  await showTagEditor(tab);
  await showTagEditor(page);
  await addTag(page, remoteTag);
  await expect.poll(() => tagsOnDisk(page)).toEqual(['imported', remoteTag]);
  await addTag(tab, 'local-draft-tag');
  await expect(tab.locator('#status-toast')).toContainText('Another tab changed the same paper');
  await expect(tab.locator('[data-rm-tag="local-draft-tag"]')).toBeVisible();
  expect(await tagsOnDisk(tab)).toEqual(['imported', remoteTag]);
  await tab.close();
  await page.reload();
  await expect.poll(() => tagsOnDisk(page)).toEqual(['imported', remoteTag]);
  expect(pageErrors).toEqual([]);
});

test('a pending tag stays editable when the other tab adds a tag to the same paper', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  const tab = await secondTab(page, pageErrors, true);
  await showTagEditor(page);
  await showTagEditor(tab);
  const draft = tab.locator('#dm-tag-input');
  await draft.fill('typed-here');
  await addTag(page, remoteTag);
  await expect(tab.locator(`[data-rm-tag="${remoteTag}"]`)).toBeVisible();
  await expect(draft).toHaveValue('typed-here');
  await expect(draft).toBeFocused();
  await draft.press('Enter');
  await expect.poll(() => tagsOnDisk(page)).toEqual(['imported', remoteTag, 'typed-here']);
  await tab.close();
  expect(pageErrors).toEqual([]);
});
