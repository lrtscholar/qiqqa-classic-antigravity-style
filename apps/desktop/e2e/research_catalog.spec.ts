import type { Page } from '@playwright/test';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

const store = 'folio_research_projects_v1';
const editor = (page: Page) => page.getByRole('textbox', { name: 'Project draft' });
const status = (page: Page) => page.locator('[data-rw-save]');

async function openDraft(page: Page) {
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await runPaletteAction(page, 'Research Studio · Project draft');
  await expect(editor(page)).toBeVisible();
}

async function secondTab(first: Page, errors: string[], withoutLocks = false) {
  const other = await first.context().newPage();
  other.on('pageerror', (e) => errors.push(e.message));
  await other.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort('internetdisconnected'));
  if (withoutLocks) await disableLocks(other);
  await boot(other);
  await openDraft(other);
  return other;
}

async function disableLocks(page: Page) {
  await page.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true }));
}

async function newLibrary(page: Page) {
  page.once('dialog', (dialog) => dialog.accept('Second study'));
  await clickToolbarButton(page, '#sp-btn-libraries');
  await page.getByText('Create New Local Library', { exact: true }).click();
  await expect(page).toHaveURL(/folioLibrary=lib-/);
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await expect(page).not.toHaveURL(/openCatalog/);
  return new URL(page.url()).searchParams.get('folioLibrary')!;
}

const readDrafts = (page: Page) => page.evaluate((key) => {
  const data = JSON.parse(localStorage.getItem(key) || '{"libraries":[]}');
  return Object.fromEntries(data.libraries.map((lib: {libraryId: string; projects: { draft: string }[]}) =>
    [lib.libraryId, lib.projects[0].draft]));
}, store);

for (const withoutLocks of [false, true]) {
  test(`simultaneous drafts in separate browser libraries survive reload with ${withoutLocks ? 'IndexedDB transaction fallback' : 'Web Locks'}`, async ({ page, pageErrors }) => {
    if (withoutLocks) await disableLocks(page);
    await boot(page);
    const id = await newLibrary(page);
    await openDraft(page);
    await page.locator('[data-section-nav=papers]').click();
    await expect(page.locator('[data-rp-view]')).toHaveCount(0);
    await expect(page.locator('[data-rp-library]')).toBeVisible();
    await page.locator('[data-section-nav=writing]').click();
    const other = await secondTab(page, pageErrors, withoutLocks);
    // Exercise real same-origin access across two windows, with no change to
    // either tab's selected library as the other one writes.
    for (let i = 1; i <= 3; ++i) {
      await Promise.all([editor(page).fill(`New ${i}`), editor(other).fill(`Original ${i}`)]);
      await expect(status(page)).toHaveText('Saved locally');
      await expect(status(other)).toHaveText('Saved locally');
      await expect.poll(() => readDrafts(page)).toEqual({ default: `Original ${i}`, [id]: `New ${i}` });
    }
    await Promise.all([page.reload(), other.reload()]);
    await Promise.all([openDraft(page), openDraft(other)]);
    await expect(editor(page)).toHaveValue('New 3');
    await expect(editor(other)).toHaveValue('Original 3');
    await other.locator('[data-section-nav=papers]').click();
    await expect(other.locator('[data-rp-view=doc-fsrs]')).toBeVisible();
    await other.close();
    expect(pageErrors).toEqual([]);
  });
}

test('a conflicting window can preserve both versions and is warned before closing', async ({ page, pageErrors }) => {
  await boot(page);
  await openDraft(page);
  const other = await secondTab(page, pageErrors);
  await editor(page).fill('The saved original');
  await expect(status(page)).toHaveText('Saved locally');
  await editor(other).fill('Another interpretation');
  await expect(status(other)).toHaveText('Draft not saved');
  await expect(other.locator('[data-recovery]')).toBeVisible();
  await other.locator('[data-section-nav=overview]').click();
  const closingAllowed = () => other.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  expect(await closingAllowed()).toBe(false);
  await other.locator('[data-unsaved]').click();
  const recovery = other.getByRole('dialog', { name: 'Unsaved research drafts' });
  await expect(recovery).toContainText('Another interpretation');
  await recovery.getByRole('button', { name: 'Return to Folio' }).click();
  await other.locator('[data-section-nav=writing]').click();
  await expect(editor(other)).toHaveValue('Another interpretation');
  await other.locator('[data-clone]').click();
  await expect(other.locator('[data-project] option:checked')).toHaveText(/recovery/);
  await expect(status(other)).toHaveText('Saved locally');
  expect(await closingAllowed()).toBe(true);
  await expect(editor(other)).toHaveValue('Another interpretation');
  await other.locator('[data-project]').selectOption('inbox');
  await other.locator('[data-section-nav=writing]').click();
  await expect(editor(other)).toHaveValue('The saved original');
  await other.close();
  expect(pageErrors).toEqual([]);
});

test('queued rapid edits persist the latest text and a quota failure remains retryable across tabs', async ({ page, pageErrors }) => {
  await boot(page);
  await openDraft(page);
  await page.evaluate(() => {
    const editor = document.querySelector<HTMLTextAreaElement>('.rs-writing-editor')!;
    for (const text of ['A', 'AB', 'ABC', 'Latest version']) {
      editor.value = text;
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await expect.poll(() => readDrafts(page)).toEqual({ default: 'Latest version' });
  await page.evaluate((target) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, text) {
      if (key === target) {
        Storage.prototype.setItem = original;
        throw new DOMException('Simulated quota', 'QuotaExceededError');
      }
      return original.call(this, key, text);
    };
  }, store);
  await editor(page).fill('Unsaved after quota failure');
  await expect(status(page)).toHaveText('Draft not saved');
  await page.locator('[data-section-nav=ideas]').click();
  await page.locator('[data-section-nav=writing]').click();
  await expect(editor(page)).toHaveValue('Unsaved after quota failure');
  await page.locator('[data-rw-retry]').click();
  await expect(status(page)).toHaveText('Saved locally');
  expect(await readDrafts(page)).toEqual({ default: 'Unsaved after quota failure' });
  expect(pageErrors).toEqual([]);
});
