import type { BrowserContext, Download, Page } from '@playwright/test';
import { readZip } from '../src/ooxml_zip';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

const stack = 'folio_clip_stack_v1';
const workbook = 'folio_workbook_v8';
const word = 'folio_word_doc_v8:default';
const read = (page: Page, key = workbook) => page.evaluate((k) => localStorage.getItem(k) ?? '', key);
const transfer = (page: Page) => page.locator('[data-target="calc"]').click();

test.beforeEach(async ({ context }) => {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  // Only synthetic capture events are used here. Never touch the system clipboard.
  await context.addInitScript(() => {
    let text = '';
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (next: string) => { text = next; }, readText: async () => text,
    } });
  });
});

async function downloadBytes(file: Download) {
  const chunks: Buffer[] = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

async function windows(page: Page, context: BrowserContext, errors: string[], noLocks: boolean) {
  if (noLocks) await context.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined });
    window.addEventListener('storage', (event) => event.stopImmediatePropagation(), true);
  });
  const peer = await context.newPage();
  peer.on('pageerror', (err) => errors.push(err.message));
  await Promise.all([boot(page), boot(peer)]);
  return peer;
}

async function selectClip(page: Page, text: string, pin = false) {
  expect(await page.evaluate((text) => {
    const detail = { sourceLibraryId: 'default', sourceDocId: 'doc-fsrs', page: 3, contentType: 'quote', text };
    return !window.dispatchEvent(new CustomEvent('folio:clip', { detail, cancelable: true }));
  }, text)).toBe(true);
  await expect.poll(() => read(page, stack)).toContain(text);
  if (!await page.locator('.cs-pane').isVisible()) await page.keyboard.press('Control+Alt+v');
  const card = page.locator('.cs-card').filter({ hasText: text });
  await expect(card).toBeVisible();
  if (pin) {
    await card.locator('[data-act=pin]').click();
    await expect(card.locator('[data-act=pin]')).toHaveAttribute('aria-pressed', 'true');
  }
  const clear = page.locator('#cs-sel-none');
  if (await clear.isEnabled()) await clear.click();
  await card.locator('.cs-check').click();
}

async function editCell(page: Page, suffix: string) {
  await page.locator('[data-sr="3"][data-sc="2"]').click();
  const input = page.locator('[data-sact="fx-input"]');
  await input.fill((await input.inputValue()) + suffix);
  await input.press('Enter');
}

for (const noLocks of [false, true]) {
  const mode = noLocks ? 'IndexedDB only' : 'Web Locks';
  test('peer sheets and repeated edits survive reload with ' + mode, async ({ page, context, pageErrors }) => {
    const peer = await windows(page, context, pageErrors, noLocks);
    const first = 'Export from the first tab', second = 'Export from an older tab';
    await selectClip(page, first, true);
    await transfer(page);
    await expect.poll(() => read(peer)).toContain(first);
    await editCell(page, 'My own paragraph.');
    await expect.poll(() => read(peer)).toContain('My own paragraph.');
    await selectClip(peer, second);
    await transfer(peer);
    await expect.poll(() => read(page)).toContain(second);
    await editCell(page, ' More typing.');
    await expect.poll(() => read(peer)).toContain('More typing.');
    await page.reload();
    await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
    const result = await read(page);
    for (const text of [first, second, 'My own paragraph. More typing.']) expect(result).toContain(text);
    expect(JSON.parse(await read(page, stack)).clips.find((clip) => clip.text === first).pinned).toBe(true);
    const sheets = JSON.parse(result).sheets;
    expect(sheets).toHaveLength(3);
    expect(sheets[0].name).not.toBe(sheets[1].name);
    expect(sheets[1].cells.find((cell) => cell.row === 3 && cell.col === 2).input).toContain('More typing.');
    expect(pageErrors).toEqual([]);
  });

  test('concurrent sheet names and both selections survive with ' + mode, async ({ page, context, pageErrors }) => {
    const peer = await windows(page, context, pageErrors, noLocks);
    const first = 'First simultaneous sheet', second = 'Second simultaneous sheet';
    await selectClip(page, first);
    await selectClip(peer, second);
    await Promise.all([transfer(page), transfer(peer)]);
    for (const text of [first, second]) await expect.poll(() => read(page)).toContain(text);
    const names = JSON.parse(await read(page)).sheets.map((s) => s.name);
    expect(new Set(names).size).toBe(3);
    expect(pageErrors).toEqual([]);
  });
}

for (const silent of [false, true]) {
  test('a ' + (silent ? 'dropped' : 'refused') + ' workbook save retains the clip for retry', async ({ page, pageErrors }) => {
    await boot(page);
    await selectClip(page, 'Keep this available', true);
    await page.evaluate(({ workbook, silent }) => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key !== workbook) return write.call(this, key, value);
        Storage.prototype.setItem = write;
        if (!silent) throw new DOMException('Full', 'QuotaExceededError');
      };
    }, { workbook, silent });
    const before = await read(page);
    await transfer(page);
    await expect(page.locator('.qiqqa-statusbar')).toContainText('Sheet not saved');
    expect(await read(page)).toBe(before);
    await expect(page.locator('.cs-check')).toBeChecked();
    await expect(page.locator('#sheet-focus-shell')).toHaveCount(0);
    await transfer(page);
    await expect.poll(() => read(page)).toContain('Keep this available');
    await expect(page.locator('#sheet-focus-shell')).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
}

test('a conflicting Sheet draft survives remount, download, canceled discard and scoped restore', async ({ page, context, pageErrors }) => {
  const peer = await windows(page, context, pageErrors, true);
  await selectClip(page, 'Initial row');
  await transfer(page);
  await expect.poll(() => read(peer)).toContain('Initial row');
  await runPaletteAction(peer, 'Open the spreadsheet');
  await editCell(page, 'Winning text');
  await expect.poll(() => read(peer)).toContain('Winning text');
  await editCell(peer, 'My local version');
  const retry = peer.getByRole('button', { name: 'Retry save' });
  await expect(retry).toBeVisible();
  await selectClip(peer, 'Keep this for later');
  await transfer(peer);
  await expect(peer.locator('.qiqqa-statusbar')).toContainText('Sheet not saved');
  await runPaletteAction(peer, 'Open the spreadsheet');
  const cell = peer.locator('[data-sr="3"][data-sc="2"]');
  await expect(cell).toHaveText('My local version');
  await retry.press('Enter');
  await expect(retry).toBeVisible();
  const download = peer.waitForEvent('download');
  await peer.getByRole('button', { name: 'Download draft' }).press('Enter');
  const bundle = JSON.parse((await downloadBytes(await download)).toString());
  expect(Object.keys(bundle.entries)).toEqual([workbook]);
  expect(bundle.format).toBe('folio-office-draft');
  expect(bundle.sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(bundle.entries[workbook]).toContain('My local version');
  expect(await read(peer)).toContain('Winning text');
  expect(await read(peer)).not.toContain('My local version');
  const discard = peer.getByRole('button', { name: 'Discard draft' });
  peer.once('dialog', (dialog) => void dialog.dismiss());
  await discard.click();
  await expect(retry).toBeVisible();
  peer.once('dialog', (dialog) => void dialog.accept());
  await discard.click();
  await expect(retry).toHaveCount(0);
  await expect(cell).toHaveText('Winning text');

  // Use the actual download and ensure it can never clear the rest of the Studio.
  const original = await read(peer);
  const intact = () => Promise.all([stack, word, 'folio_knowledge_suites_v1'].map((key) => read(peer, key)));
  const before = await intact();
  const pick = async (file: object) => {
    await peer.keyboard.press('Control+Alt+b');
    await peer.locator('#svm-restore-file').setInputFiles({
      name: 'sheet.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)),
    });
  };
  const restore = async (file: object) => {
    await pick(file);
    await expect(peer.locator('#svm-restore-notice')).toContainText('Only the spreadsheet will be replaced');
    const loaded = peer.waitForEvent('domcontentloaded');
    await peer.locator('#svm-restore-confirm').click();
    await loaded;
    await expect(peer.locator('.qiqqa-statusbar')).toBeVisible();
  };
  await pick({ ...bundle, entries: { [workbook]: original } });
  await expect(peer.locator('#studio-vault-modal')).toContainText('Integrity check failed');
  await expect(peer.locator('#svm-restore-confirm')).toHaveCount(0);
  await peer.keyboard.press('Escape');
  await restore(bundle);
  expect(await read(peer)).toBe(bundle.entries[workbook]);
  expect(await intact()).toEqual(before);
  await peer.keyboard.press('Control+Alt+b');
  const oldFile = peer.waitForEvent('download');
  await peer.getByRole('button', { name: 'Download previous copy of the spreadsheet' }).click();
  const previous = JSON.parse((await downloadBytes(await oldFile)).toString());
  expect(previous.entries[workbook]).toBe(original);
  await peer.keyboard.press('Escape');
  await restore({ ...previous, format: 'folio-studio-suites' });
  expect(await read(peer)).toBe(original);
  expect(await intact()).toEqual(before);
  expect(pageErrors).toEqual([]);
});

test('Library downloads leave the scoped Quick Word document and workbook intact', async ({ page, pageErrors }) => {
  await boot(page);
  await selectClip(page, 'Private original writing');
  await page.locator('[data-target=word]').click();
  await expect.poll(() => read(page, word)).toContain('Private original writing');
  await selectClip(page, 'Private original worksheet');
  await transfer(page);
  await expect.poll(() => read(page)).toContain('Private original worksheet');
  const before = [await read(page, word), await read(page)];
  await runPaletteAction(page, 'Open Active Research Library');
  for (const [label, filename, part, expected] of [
    ['Export Refs to Word', 'sample-references.docx', 'word/document.xml', 'References'],
    ['Export Citation / Evidence Matrix', 'sample-evidence-matrix.xlsx', 'xl/sharedStrings.xml', 'Citekey'],
  ]) {
    await clickToolbarButton(page, '#lc-btn-export');
    const download = page.waitForEvent('download', { timeout: 10_000 });
    await page.getByText(label, { exact: false }).first().click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(filename);
    const entries = await readZip(await downloadBytes(file));
    expect(new TextDecoder().decode(entries.get(part))).toContain(expected);
    for (const data of entries.values()) expect(new TextDecoder().decode(data)).not.toContain('Private original');
    expect([await read(page, word), await read(page)]).toEqual(before);
  }
  expect(pageErrors).toEqual([]);
});

test('a delayed desktop spreadsheet evaluation cannot revert typing or remove a newer sheet', async ({ page, pageErrors }) => {
  await boot(page);
  await selectClip(page, 'Existing row');
  await page.locator('[data-target=calc]').click();
  await page.locator('[data-sr="3"][data-sc="2"]').click();
  const formula = page.locator('[data-sact=fx-input]');
  await formula.fill('First calculation');
  await page.evaluate(() => {
    const win = window as any;
    win.__TAURI_INTERNALS__ = {
      invoke(name, args) {
        if (name !== 'evaluate_spreadsheet_workbook') return Promise.resolve(null);
        const old = structuredClone(args.workbook);
        delete win.__TAURI_INTERNALS__;
        return new Promise((resolve) => { win.finishCalculation = () => resolve(old); });
      },
    };
    document.querySelector<HTMLButtonElement>('[data-sact=fx-apply]')!.click();
  });
  await formula.fill('Keep my new formula bar text');
  await selectClip(page, 'Later spreadsheet clip');
  await page.locator('[data-target=calc]').click();
  await expect.poll(() => read(page)).toContain('Later spreadsheet clip');
  await page.evaluate(() => (window as any).finishCalculation());
  await expect(page.locator('[data-stab]')).toHaveCount(3);
  await page.locator('[data-stab="1"]').click();
  await expect(page.locator('[data-sr="3"][data-sc="2"]')).toHaveText('Keep my new formula bar text');
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  const result = await read(page);
  expect(result).toContain('Later spreadsheet clip');
  expect(result).toContain('Keep my new formula bar text');
  expect(result).not.toContain('First calculation');
  expect(pageErrors).toEqual([]);
});

test('the popped-out Sheet edits the same workbook and preserves literal multiline text', async ({ page, context, pageErrors }) => {
  await boot(page);
  await selectClip(page, '=SUM(C2:C2)');
  await transfer(page);
  await expect.poll(() => read(page)).toContain('=SUM(C2:C2)');
  const pane = await context.newPage();
  pane.on('pageerror', (err) => pageErrors.push(err.message));
  await pane.goto('/?view=pane&kind=sheet&lib=default');
  const cell = pane.locator('[data-sr="2"][data-sc="4"]');
  await expect(cell).toHaveText('=SUM(C2:C2)');
  await cell.click();
  await expect(pane.getByRole('combobox', { name: 'Cell format' })).toHaveValue('text');
  const text = '=SUM(C2:C2)\nExact text  ';
  await pane.locator('[data-sact=fx-input]').fill(text);
  await expect.poll(() => read(page)).toContain('Exact text  ');
  await pane.locator('[data-sact=add-row]').click();
  await pane.locator('[data-sact=add-col]').click();
  await expect.poll(async () => JSON.parse(await read(page)).sheets[0]).toMatchObject({ rows: 24, cols: 11 });
  await pane.reload();
  await cell.click();
  await expect(pane.locator('[data-sact=fx-input]')).toHaveValue(text);
  await expect(cell).not.toHaveClass(/formula/);
  expect(pageErrors).toEqual([]);
});
