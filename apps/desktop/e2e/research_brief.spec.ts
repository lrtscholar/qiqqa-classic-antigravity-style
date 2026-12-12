import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';

const form = (page: Page) => page.locator('#rs-editor form');
async function start(page: Page) {
  await boot(page);
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-go=brief]').click();
  await expect(page.locator('[data-section-nav=brief]')).toHaveAttribute('aria-current', 'page');
}
async function commit(page: Page) {
  await form(page).locator('[type=submit]').click();
  await expect(form(page)).toHaveCount(0);
}
async function observe(page: Page, paper: string, stance: string, checked: boolean) {
  await page.locator('[data-add-evidence]').click();
  await form(page).locator('[type=search]').fill(paper);
  await form(page).locator('[name=paper]').selectOption({ index: 1 });
  await form(page).locator('[name=text]').fill(checked ? 'Checked reading note' : 'Private note still under review');
  await form(page).locator('[name=page]').fill('4');
  await form(page).locator('[name=stance]').selectOption(stance);
  await form(page).locator('[name=claim]').fill('When do priorities change?');
  await form(page).locator('[name=interpretation]').fill('Provisional interpretation');
  if (checked) await form(page).locator('[name=checked]').check();
  await commit(page);
}

test('research and decision prompts retain answers, create a Home task and keep project boundaries', async ({ page, pageErrors, externalRequests }) => {
  await start(page);
  await expect(page.locator('.rs-brief-progress')).toContainText('0 of 5');
  await page.locator('[data-edit-point=context]').click();
  const memo = form(page);
  await expect(memo.locator('[name=context]')).toBeFocused();
  await memo.locator('[name=context]').fill('Priorities in a review team');
  await memo.locator('[name=mode]').selectOption('decision');
  await expect(memo.locator('[data-heading=synthesis]')).toContainText('Recommendation');
  await expect(memo.locator('[name=context]')).toHaveValue('Priorities in a review team');
  await memo.locator('[name=nextStep]').fill('Arrange a blind comparison');
  await commit(page);
  await expect(page.locator('.rs-brief-progress')).toContainText('2 of 5');
  await page.locator('[data-test-task]').click();
  await expect(form(page).locator('[name=task]')).toHaveValue('Arrange a blind comparison');
  await commit(page);
  await page.locator('[data-section-nav=overview]').click();
  await expect(page.locator('[data-home-tasks]')).toContainText('Arrange a blind comparison');
  await page.reload();
  await expect(page.locator('#sp-btn-research').first()).toBeAttached();
  await runPaletteAction(page, 'Research Studio · Project brief');
  await expect(page.locator('.rs-brief-page')).toContainText('Priorities in a review team');
  await expect(page.locator('.rs-brief-page')).toContainText('Decision brief');
  await page.locator('[data-edit-brief]').click();
  await form(page).locator('[name=context]').fill('Cancel this revision');
  await form(page).locator('[data-cancel]').click();
  await expect(page.locator('.rs-brief-page')).not.toContainText('Cancel this revision');
  await page.locator('[data-new-project]').click();
  await form(page).locator('[name=title]').fill('Other project');
  await commit(page);
  await page.locator('[data-section-nav=brief]').click();
  await expect(page.locator('.rs-brief-page')).not.toContainText('Priorities in a review team');
  await expect(page.locator('.rs-brief-progress')).toContainText('0 of 5');
  expect(pageErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('follow-ups open the actual claim and the exact Markdown preview downloads with chosen sections only', async ({ page, pageErrors, externalRequests }, info) => {
  await start(page);
  await page.locator('[data-section-nav=evidence]').click();
  await observe(page, 'Smart Notes', 'supports', true);
  await observe(page, 'Stochastic Shortest', 'challenges', false);
  await page.locator('[data-section-nav=brief]').click();
  await expect(page.locator('[data-metric=unchecked]')).toContainText('1 / 2');
  await expect(page.locator('[data-metric=empty]')).toContainText('2 / 2');
  await expect(page.locator('[data-check-list]')).toContainText('Private note still under review');
  await page.locator('[data-lens]').selectOption('opposing');
  await expect(page.locator('[data-check-list] article')).toHaveCount(1);
  await expect(page.locator('[data-check-list]')).toContainText('2 papers');
  expectAccessible(await audit(page), 'Brief with conflicting evidence');
  await page.locator('[data-test="0"]').click();
  await expect(form(page)).toContainText('When do priorities change?');
  await form(page).locator('[data-cancel]').click();
  await page.locator('[data-check-list] [data-claim-map]').click();
  await expect(page.locator('[data-map-review]')).toContainText('When do priorities change?');
  await page.locator('[data-section-nav=brief]').click();
  await page.locator('[data-brief-view=export]').click();
  const output = page.locator('[data-output]');
  const summary = await output.inputValue();
  expect(summary).toContain('When do priorities change?');
  expect(summary).toContain('ch. 4');
  expect(summary).not.toMatch(/Private note|Checked reading|Provisional interpretation|folio:\/\//);
  await page.locator('[data-depth]').selectOption('checked');
  await page.locator('[data-include=links]').check();
  expectAccessible(await audit(page), 'Brief export preview');
  const text = await output.inputValue();
  expect(text).toContain('Checked reading note');
  expect(text).toContain('Provisional interpretation');
  expect(text).toContain('folio://doc/doc-epub-book?page=4&library=');
  expect(text).not.toContain('Private note');
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-download]').click()]);
  const path = info.outputPath('snapshot.md');
  await download.saveAs(path);
  expect(await readFile(path, 'utf8')).toBe(text);
  await page.locator('[data-format=refs]').click();
  await expect(page.locator('[data-download]')).toBeDisabled();
  await expect(page.locator('[data-export-status]')).toContainText('1 omitted');
  await expect(page.locator('[data-note]')).toBeHidden();
  await page.locator('[data-format=markdown]').click();
  await expect(output).toHaveValue(text);
  await page.locator('[data-brief-view=review]').click();
  await page.locator('[data-metric=unchecked]').click();
  await page.locator('[data-entry="0"]').click();
  await form(page).locator('[name=checked]').check();
  await commit(page);
  await expect(page.locator('[data-metric=unchecked]')).toContainText('2 / 2');
  await expect(page.locator('[data-check-list]')).toContainText('No items');
  await page.setViewportSize({ width: 385, height: 800 });
  await page.locator('[data-expand-studio]').click();
  expect(await page.locator('.rs-brief').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(pageErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('an imported source follows paper coverage to a reading note and a real reference sidecar', async ({ page, pageErrors }, info) => {
  await boot(page);
  await page.locator('#hidden-file-picker').setInputFiles({
    name: 'fixture.bib', mimeType: 'text/plain', buffer: Buffer.from('@article{briefRef, title={Reference chosen in the brief test}, author={Example, Alice}, year={2001}}'),
  });
  await expect(page.locator('#status-toast')).toContainText('Imported 1 reference');
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-section-nav=papers]').click();
  await page.locator('[data-rp-view]').filter({ hasText: 'Reference chosen in the brief test' }).click();
  const toggle = page.locator('[data-rp-detail] [data-rp-member]');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-section-nav=brief]').click();
  await page.locator('[data-metric=empty]').click();
  await page.locator('[data-new-entry]').click();
  await expect(form(page)).toContainText('Reference chosen in the brief test');
  await form(page).locator('[name=text]').fill('Observation for my private review');
  await commit(page);
  await page.locator('[data-brief-view=export]').click();
  await page.locator('[data-format=refs]').click();
  const preview = await page.locator('[data-output]').inputValue();
  const [item] = JSON.parse(preview);
  expect(item).toMatchObject({ id: 'S1', title: 'Reference chosen in the brief test' });
  expect(preview).not.toMatch(/private review|folio:|imported|sourcePath|abstract/);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-download]').click()]);
  expect(download.suggestedFilename()).toMatch(/\.csl\.json$/);
  const path = info.outputPath('snapshot.csl.json');
  await download.saveAs(path);
  expect(await readFile(path, 'utf8')).toBe(preview);
  await expect(page.locator('[data-include-urls]')).not.toBeChecked();
  await page.locator('[data-format=markdown]').click();
  await expect(page.locator('[data-include-urls]')).toBeHidden();
  await page.locator('[data-include=links]').check();
  const local = await page.locator('[data-output]').inputValue();
  expect(local).toContain('folio://doc/');
  expect(local).toContain('library=default');
  expect(local).not.toContain('Observation for my private review');
  await page.locator('[data-note]').click();
  await expect.poll(() => page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('folio_knowledge_suites_v1') ?? '{}');
    return data.obsidian?.notes?.[0]?.body;
  })).toBe(local);
  expect(pageErrors).toEqual([]);
});

test('each section links searchable passages by identity and a changed passage cannot silently replace one being chosen', async ({ page, pageErrors }) => {
  await start(page);
  await page.locator('[data-section-nav=evidence]').click();
  await observe(page, 'Smart Notes', 'supports', true);
  await observe(page, 'Stochastic Shortest', 'challenges', false);
  await page.locator('[data-section-nav=brief]').click();
  await page.locator('[data-edit-brief]').click();
  await form(page).locator('[name=synthesis]').fill('Compare accounts across two settings.');
  await commit(page);
  await page.locator('[data-link-point=synthesis]').click();
  const picker = form(page);
  await picker.locator('[data-find-entry]').fill('Smart Notes');
  await expect(picker.locator('[data-link-entry]')).toHaveCount(1);
  await picker.locator('[data-link-entry]').check();
  await picker.locator('[data-find-entry]').clear();
  await expect(picker.locator('[data-link-entry]')).toHaveCount(2);
  await picker.locator('[data-only-linked]').check();
  await expect(picker.locator('[data-entry-options]')).toContainText('Checked reading note');
  await expect(picker.locator('[data-entry-options]')).not.toContainText('Private note');
  expectAccessible(await audit(page), 'Choose evidence links for a single brief section');
  await commit(page);
  const link = page.locator('[data-point-entry]');
  await expect(link).toContainText('ch. 4');
  await link.click();
  await expect(form(page).locator('[name=text]')).toHaveValue('Checked reading note');
  await form(page).locator('[data-cancel]').click();
  await page.locator('[data-brief-view=export]').click();
  await page.locator('[data-depth]').selectOption('linked');
  const report = await page.locator('[data-output]').inputValue();
  expect(report).toContain('**Linked evidence**');
  expect(report).toContain('Checked reading note');
  expect(report).not.toContain('Private note');
  await page.locator('[data-brief-view=review]').click();
  await page.locator('[data-link-point=synthesis]').click();
  await picker.locator('[data-find-entry]').fill('Stochastic');
  await picker.locator('[data-link-entry]').check();
  // A second window revises this entry before the picker commits its decision.
  const other = await page.context().newPage();
  other.on('pageerror', (error) => pageErrors.push(error.message));
  await other.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await start(other);
  await other.locator('[data-metric=unchecked]').click();
  await other.locator('[data-entry]').first().click();
  await form(other).locator('[name=text]').fill('Changed after the picker opened');
  await commit(other);
  await picker.locator('[type=submit]').click();
  await expect(picker.locator('[data-rs-error]')).toContainText('Could not save links');
  await expect(picker.locator('[data-link-entry]')).toBeChecked();
  await picker.locator('[data-reload-entries]').click();
  await expect(picker.locator('[data-links-updated]')).toContainText('Latest version');
  const changed = picker.locator('.rs-brief-option').filter({ hasText: 'Changed after the picker opened' });
  await expect(changed).toContainText('Changed in another window');
  await expect(changed.getByRole('checkbox')).not.toBeChecked();
  await expect(picker.locator('.rs-brief-option').filter({ hasText: 'Checked reading note' }).getByRole('checkbox')).toBeChecked();
  await changed.getByRole('checkbox').check();
  await commit(page);
  await expect(page.locator('[data-link-point=synthesis]')).toBeFocused();
  await other.close();
  await page.reload();
  await expect(page.locator('#sp-btn-research').first()).toBeAttached();
  await runPaletteAction(page, 'Research Studio · Project brief');
  await expect(link).toHaveCount(2);
  await expect(link.first()).toContainText('ch. 4');
  await expect(link.last()).toContainText('p. 4');
  expect(pageErrors).toEqual([]);
});

test('brief edits survive backdrop, Escape and close, and Notes displays escaped science prose literally', async ({ page, pageErrors }) => {
  await start(page);
  const button = page.locator('[data-edit-point=nextStep]');
  await button.click();
  const input = form(page).locator('[name=nextStep]');
  const text = 'A & B (p < 0.05) #1 — compare <img src=x> in [@quoted] with £4. arm == 1 and visit == 2.';
  await input.fill(text);
  await page.locator('#rs-editor').click({ position: { x: 2, y: 2 } });
  await expect(input).toHaveValue(text);
  await expect(form(page).locator('[data-rs-error]')).toContainText('Unsaved changes');
  await page.keyboard.press('Escape');
  await expect(input).toHaveValue(text);
  await page.locator('#rs-editor [data-close-modal]').click();
  await expect(input).toHaveValue(text);
  await expect(form(page).locator('[data-cancel]')).toHaveText('Discard changes');
  await commit(page);
  await expect(button).toBeFocused();
  await page.locator('[data-brief-view=export]').click();
  const saved = await page.locator('[data-output]').inputValue();
  expect(saved).toContain('&lt;img src=x&gt;');
  await page.locator('[data-note]').click();
  const preview = page.locator('#obs-live-preview');
  await expect(preview).toContainText(text);
  await expect(preview.locator('img,[data-fks-tag-chip]')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('folio_knowledge_suites_v1')!).obsidian.notes[0].body)).toBe(saved);
  expect(pageErrors).toEqual([]);
});

test('a revision needs a new source check before it can appear in a checked-only brief', async ({ page, pageErrors }) => {
  await start(page);
  await page.locator('[data-section-nav=evidence]').click();
  await observe(page, 'Smart Notes', 'supports', true);
  await page.locator('[data-section-nav=brief]').click();
  await page.locator('[data-edit-brief]').click();
  await form(page).locator('[name=limits]').fill('Follow the original note.');
  await commit(page);
  await page.locator('[data-link-point=limits]').click();
  await form(page).locator('[data-link-entry]').check();
  await page.keyboard.press('Escape');
  await expect(form(page).locator('[data-link-entry]')).toBeChecked();
  await commit(page);
  await expect(page.locator('[data-metric=unchecked]')).toContainText('1 / 1');
  await page.locator('[data-point-entry]').click();
  const checked = form(page).locator('[name=checked]');
  await expect(checked).toBeChecked();
  await form(page).locator('[name=text]').fill('Revised passage');
  await expect(checked).not.toBeChecked();
  await expect(form(page).locator('[data-check-reset]')).toBeVisible();
  await commit(page);
  await expect(page.locator('[data-metric=unchecked]')).toContainText('0 / 1');
  await page.locator('[data-brief-view=export]').click();
  await page.locator('[data-depth]').selectOption('checked');
  expect(await page.locator('[data-output]').inputValue()).not.toContain('Revised passage');
  await page.locator('[data-brief-view=review]').click();
  await page.locator('[data-point-entry]').click();
  await checked.check();
  await form(page).locator('[name=page]').fill('6');
  await expect(checked).not.toBeChecked();
  await checked.check();
  await commit(page);
  await expect(page.locator('[data-metric=unchecked]')).toContainText('1 / 1');
  await page.locator('[data-brief-view=export]').click();
  await page.locator('[data-depth]').selectOption('checked');
  expect(await page.locator('[data-output]').inputValue()).toContain('Revised passage');
  await expect(page.locator('[data-output]')).toHaveValue(/ch\. 6/);
  expect(pageErrors).toEqual([]);
});

test('export refreshes withdrawn checks and clears an open preview after a removal in another window', async ({ page, pageErrors, externalRequests }) => {
  await start(page);
  await page.locator('[data-section-nav=evidence]').click();
  await observe(page, 'stochastic', 'supports', true);
  await page.locator('[data-section-nav=brief]').click();
  const other = await page.context().newPage();
  other.on('pageerror', (e) => pageErrors.push(e.message));
  await other.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await start(other);
  await other.locator('[data-section-nav=evidence]').click();
  await other.locator('[data-act=edit]').click();
  await form(other).locator('[name=text]').fill('Revised and awaiting review');
  await commit(other);
  // A fresh export is a new read even if Review was already mounted.
  await page.locator('[data-brief-view=export]').click();
  await page.locator('[data-depth]').selectOption('checked');
  const output = page.locator('[data-output]');
  await expect(output).not.toHaveValue(/Checked reading note|Provisional interpretation|Revised and awaiting/);
  await page.locator('[data-depth]').selectOption('all');
  await expect(output).toHaveValue(/Revised and awaiting review/);
  await other.locator('[data-act=remove]').click();
  await commit(other);
  await expect(output).toHaveValue('');
  for (const id of ['download', 'copy', 'note']) await expect(page.locator(`[data-${id}]`)).toBeDisabled();
  await page.locator('[data-reload-brief]').click();
  await expect(page.locator('[data-brief-view=review]')).toBeFocused();
  await page.locator('[data-brief-view=export]').click();
  await page.locator('[data-depth]').selectOption('all');
  await expect(output).not.toHaveValue(/Revised and awaiting review|Provisional interpretation/);
  await other.close();
  expect(pageErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('each export handoff validates its preview even without a storage event', async ({ page, pageErrors }) => {
  const other = await page.context().newPage();
  other.on('pageerror', (e) => pageErrors.push(e.message));
  await other.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await start(page);
  await start(other);
  // Simulate a WebView which has not delivered the most recent storage event.
  await page.evaluate(() => window.addEventListener('storage', (event) => event.stopImmediatePropagation(), true));
  const downloads: string[] = [];
  page.on('download', (file) => downloads.push(file.suggestedFilename()));
  for (const id of ['download', 'copy', 'note']) {
    await page.locator('[data-brief-view=export]').click();
    await other.locator('[data-edit-point=context]').click();
    await form(other).locator('[name=context]').fill('Revision at ' + id);
    await commit(other);
    await page.locator(`[data-${id}]`).click();
    await expect(page.locator('[data-reload-brief]')).toBeEnabled();
    await expect(page.locator('[data-output]')).toHaveValue('');
    await page.locator('[data-reload-brief]').click();
    await expect(page.locator('.rs-brief-page')).toContainText('Revision at ' + id);
  }
  expect(downloads).toEqual([]);
  await other.close();
  expect(pageErrors).toEqual([]);
});

test('unreadable project storage and a removed inbox never export starting content', async ({ page, pageErrors, externalRequests }) => {
  await start(page);
  await page.locator('[data-edit-point=context]').click();
  await form(page).locator('[name=context]').fill('Keep the original project');
  await commit(page);
  const key = 'folio_research_projects_v1';
  const original = await page.evaluate((k) => localStorage.getItem(k), key);
  expect(original).toContain('Keep the original project');
  const blocked = async () => {
    await page.locator('[data-brief-view=export]').click();
    await expect(page.locator('[data-rs-error]')).toContainText('Could not read the saved project');
    await expect(page.locator('[data-output]')).toHaveValue('');
    for (const attr of ['note', 'copy', 'download']) await expect(page.locator(`[data-${attr}]`)).toBeDisabled();
  };
  await page.evaluate((k) => localStorage.removeItem(k), key);
  await blocked();
  await page.locator('[data-brief-view=review]').click();
  await page.evaluate(({ key, original }) => {
    localStorage.setItem(key, original!);
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (name) {
      if (name === key) throw new Error('Test project storage offline');
      return get.call(this, name);
    };
    window.addEventListener('restore-test-storage', () => { Storage.prototype.getItem = get; }, { once: true });
  }, { key, original });
  await blocked();
  await page.evaluate(() => window.dispatchEvent(new Event('restore-test-storage')));
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(original);
  expect(pageErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('a suspended export verifies the source on disk before each handoff and on opening', async ({ page, pageErrors, externalRequests }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'BroadcastChannel', { value: undefined });
    window.addEventListener('storage', (event) => event.stopImmediatePropagation(), true);
  });
  await boot(page);
  await page.locator('#hidden-file-picker').setInputFiles({
    name: 'retire.bib', mimeType: 'text/plain', buffer: Buffer.from('@article{removeTest, title={Test source for deletion}, author={Example, Fixture}, year={2001}}'),
  });
  await expect(page.locator('#status-toast')).toContainText('Imported 1 reference');
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-section-nav=evidence]').click();
  await observe(page, 'Test source for deletion', 'context', true);
  await page.locator('[data-section-nav=brief]').click();
  const downloads: string[] = [];
  page.on('download', (file) => downloads.push(file.suggestedFilename()));
  const notes = await page.evaluate(() => localStorage.getItem('folio_knowledge_suites_v1'));
  // Simulate a peer commit, deliberately omitting both notification channels.
  const mutate = (mode: 'edit' | 'restore' | 'delete') => page.evaluate(async (mode) => {
    const handle = indexedDB.open('folio-studio-browser-library');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      handle.onsuccess = () => resolve(handle.result);
      handle.onerror = () => reject(handle.error);
    });
    try {
      const tx = db.transaction('docs', 'readwrite');
      const store = tx.objectStore('docs');
      const read = store.getAll();
      read.onsuccess = () => {
        const record = read.result.find((row) => row.title === 'Test source for deletion' || row.title === 'Revised source');
        if (!record) return tx.abort();
        if (mode === 'delete') store.delete(record.id);
        else store.put({ ...record, title: mode === 'restore' ? 'Test source for deletion' : 'Revised source' });
      };
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(new Error('Could not update the test source'));
      });
    } finally { db.close(); }
  }, mode);
  const output = page.locator('[data-output]');
  for (const action of ['copy', 'download', 'note']) {
    await page.locator('[data-brief-view=export]').click();
    if (action !== 'note') await page.locator('[data-format=refs]').click();
    else await page.locator('[data-include=links]').check();
    await expect(output).toHaveValue(/Test source for deletion/);
    await mutate(action === 'note' ? 'delete' : 'edit');
    await page.locator(`[data-${action}]`).click();
    await expect(page.locator('[data-reload-brief]')).toBeEnabled();
    await expect(output).toHaveValue('');
    await page.locator('[data-brief-view=review]').click();
    if (action !== 'note') await mutate('restore');
  }
  await page.locator('[data-brief-view=export]').click();
  await expect(page.locator('[data-reload-brief]')).toBeEnabled();
  await expect(output).toHaveValue('');
  await expect(page.locator('[data-download]')).toBeDisabled();
  expect(downloads).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('folio_knowledge_suites_v1'))).toBe(notes);
  await page.locator('[data-reload-brief]').click();
  await expect(page.locator('[data-metric=missing]')).toContainText('unavailable source');
  expect(pageErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});
