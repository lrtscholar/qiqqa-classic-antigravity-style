import type { BrowserContext, Page } from '@playwright/test';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

const stack = 'folio_clip_stack_v1';
const keys = { word: 'folio_word_doc_v8', writer: 'folio_office_stats_lab_v1', calc: 'folio_workbook_v8' };
type Target = keyof typeof keys;
const targets = Object.keys(keys) as Target[];
const read = (page: Page, key: string) => page.evaluate((key) => localStorage.getItem(key) ?? '', key);

async function windows(page: Page, context: BrowserContext, errors: string[], noLocks: boolean) {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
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

async function typeInEditor(page: Page, target: Target, suffix: string) {
  if (target === 'calc') {
    await page.locator('[data-sr="3"][data-sc="2"]').click();
    const input = page.locator('[data-sact="fx-input"]');
    await input.fill((await input.inputValue()) + suffix);
    await input.press('Enter');
  } else {
    const input = page.locator(target === 'word' ? '[data-wblock]' : '#aos-w-body-ta').last();
    await expect(input).toHaveValue(/Export from the first tab/);
    await input.fill((await input.inputValue()) + suffix);
    await input.blur();
  }
}

for (const noLocks of [false, true]) {
  const mode = noLocks ? 'IndexedDB only' : 'Web Locks';
  for (const target of targets) {
    test(`${target} preserves a peer edit, a later append and the original editor's next keystrokes (${mode})`, async ({ page, context, pageErrors }) => {
      const peer = await windows(page, context, pageErrors, noLocks);
      const key = keys[target];
      const first = 'Export from the first tab', second = 'Export from an older tab';
      await selectClip(page, first, true);
      await page.locator(`[data-target="${target}"]`).click();
      await expect.poll(() => read(peer, key)).toContain(first);
      const typed = target === 'writer' ? ' My own paragraph.  \n\n\n' : ' My own paragraph.';
      await typeInEditor(page, target, typed);
      await expect.poll(() => read(peer, key)).toContain('My own paragraph.');
      await selectClip(peer, second);
      await peer.locator(`[data-target="${target}"]`).click();
      await expect.poll(() => read(page, key)).toContain(second);
      if (target === 'writer') expect(JSON.parse(await read(page, key)).writer.bodyMarkdown).toContain(typed);
      await typeInEditor(page, target, ' More typing.');
      await expect.poll(() => read(peer, key)).toContain('More typing.');
      await page.reload();
      await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
      const result = await read(page, key);
      for (const text of [first, second, 'My own paragraph.', 'More typing.']) expect(result).toContain(text);
      expect(JSON.parse(await read(page, stack)).clips.find((clip) => clip.text === first).pinned).toBe(true);
      if (target === 'calc') {
        const sheets = JSON.parse(result).sheets;
        expect(sheets).toHaveLength(3);
        expect(sheets[0].name).not.toBe(sheets[1].name);
        expect(sheets[1].cells.find((cell) => cell.row === 3 && cell.col === 2).input).toContain('More typing.');
      }
      expect(pageErrors).toEqual([]);
    });
  }

  test(`simultaneous exports from two windows keep both selections (${mode})`, async ({ page, context, pageErrors }) => {
    const peer = await windows(page, context, pageErrors, noLocks);
    for (const target of targets) {
      const first = 'First concurrent ' + target, second = 'Second concurrent ' + target;
      await selectClip(page, first);
      await selectClip(peer, second);
      await Promise.all([page, peer].map((p) => p.locator(`[data-target="${target}"]`).click()));
      for (const text of [first, second]) await expect.poll(() => read(page, keys[target])).toContain(text);
    }
    expect(pageErrors).toEqual([]);
  });
}

for (const silent of [false, true]) {
  test(`a ${silent ? 'dropped' : 'refused'} write leaves the clip selected and never opens or claims a saved document`, async ({ page, pageErrors }) => {
    await boot(page);
    await selectClip(page, 'Keep this available', true);
    await page.evaluate(({ keys, silent }) => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (!keys.includes(key)) return write.call(this, key, value);
        if (!silent) throw new DOMException('Full', 'QuotaExceededError');
      };
    }, { keys: Object.values(keys), silent });
    const labels = { word: 'Word document', writer: 'Writer Pro', calc: 'Sheet' };
    for (const target of targets) {
      const before = await read(page, keys[target]);
      await page.locator(`[data-target="${target}"]`).click();
      await expect(page.locator('.qiqqa-statusbar')).toContainText(labels[target] + ' not saved');
      expect(await read(page, keys[target])).toBe(before);
      await expect(page.locator('.cs-check')).toBeChecked();
      await expect(page.locator('.office-pane-shell, .aos-root')).toHaveCount(0);
    }
    expect(pageErrors).toEqual([]);
  });
}

test('a conflicting Word draft survives a remount, downloads intact and needs confirmation to discard', async ({ page, context, pageErrors }) => {
  const peer = await windows(page, context, pageErrors, true);
  await selectClip(page, 'Export from the first tab');
  await page.locator('[data-target=word]').click();
  await expect.poll(() => read(peer, keys.word)).toContain('Export from the first tab');
  await runPaletteAction(peer, 'Open Built-In Word');
  await typeInEditor(page, 'word', ' Winning text');
  await expect.poll(() => read(peer, keys.word)).toContain('Winning text');
  await typeInEditor(peer, 'word', ' My local version');
  const retry = peer.getByRole('button', { name: 'Retry save' });
  await expect(retry).toBeVisible();
  await selectClip(peer, 'Keep this for later');
  await peer.locator('[data-target=word]').click();
  await expect(peer.locator('.qiqqa-statusbar')).toContainText('Word document not saved');
  await runPaletteAction(peer, 'Open Built-In Word');
  await expect(peer.locator('[data-wblock]').last()).toHaveValue(/My local version/);
  await retry.press('Enter');
  await expect(retry).toBeVisible();
  const download = peer.waitForEvent('download');
  await peer.getByRole('button', { name: 'Download draft' }).press('Enter');
  const stream = await (await download).createReadStream();
  const buffers: Buffer[] = [];
  for await (const chunk of stream) buffers.push(chunk as Buffer);
  const bundle = JSON.parse(Buffer.concat(buffers).toString());
  expect(Object.keys(bundle.entries)).toEqual([keys.word]);
  expect(bundle.entries[keys.word]).toContain('My local version');
  expect(await read(peer, keys.word)).toContain('Winning text');
  expect(await read(peer, keys.word)).not.toContain('My local version');
  const discard = peer.getByRole('button', { name: 'Discard draft' });
  peer.once('dialog', (dialog) => void dialog.dismiss());
  await discard.click();
  await expect(retry).toBeVisible();
  peer.once('dialog', (dialog) => void dialog.accept());
  await discard.click();
  await expect(retry).toHaveCount(0);
  await expect(peer.locator('[data-wblock]').last()).toHaveValue(/Winning text/);

  // Reopen the actual downloaded file. Its target must be the only edited file.
  expect(bundle.format).toBe('folio-office-draft');
  await selectClip(peer, 'Independent Vault paragraph');
  await peer.locator('[data-target=vault]').click();
  const knowledge = 'folio_knowledge_suites_v1';
  await expect.poll(() => read(page, knowledge)).toContain('Independent Vault paragraph');
  await expect(peer.locator('#obs-md-textarea')).toBeVisible();
  const original = await read(peer, keys.word);
  const intact = async () => Promise.all([stack, knowledge, keys.calc, keys.writer].map((k) => read(page, k)));
  const unrelated = await intact();
  const preview = async (file: object) => {
    await peer.keyboard.press('Control+Alt+b');
    await peer.locator('#svm-restore-file').setInputFiles({
      name: 'word.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)),
    });
    await expect(peer.locator('#studio-vault-modal')).toContainText('Only the Word document will be replaced');
  };
  const confirm = async () => {
    const ready = peer.waitForEvent('domcontentloaded');
    await peer.locator('#svm-restore-confirm').click();
    await ready;
    await expect(peer.locator('.qiqqa-statusbar')).toBeVisible();
  };
  await preview(bundle);
  await confirm();
  expect(await read(peer, keys.word)).toBe(bundle.entries[keys.word]);
  expect(await intact()).toEqual(unrelated);

  await peer.keyboard.press('Control+Alt+b');
  const previousDownload = peer.waitForEvent('download');
  await peer.getByRole('button', { name: /Download previous copy of the Word document/ }).click();
  const oldBytes: Buffer[] = [];
  for await (const part of await (await previousDownload).createReadStream()) oldBytes.push(part as Buffer);
  const previous = JSON.parse(Buffer.concat(oldBytes).toString());
  expect(previous.entries[keys.word]).toBe(original);
  await peer.keyboard.press('Escape');
  // Legacy one-file downloads are scoped even with the old wrapper.
  await preview({ ...previous, format: 'folio-studio-suites' });
  await confirm();
  expect(await read(peer, keys.word)).toBe(original);
  expect(await intact()).toEqual(unrelated);
  expect(pageErrors).toEqual([]);
});

test('Library Word and Sheet downloads leave the original manuscript and workbook intact', async ({ page, pageErrors }) => {
  await boot(page);
  await selectClip(page, 'Private original writing');
  await page.locator('[data-target=word]').click();
  await expect.poll(() => read(page, keys.word)).toContain('Private original writing');
  await selectClip(page, 'Private original worksheet');
  await page.locator('[data-target=calc]').click();
  await expect.poll(() => read(page, keys.calc)).toContain('Private original worksheet');
  const before = [await read(page, keys.word), await read(page, keys.calc)];
  await runPaletteAction(page, 'Open Active Research Library');
  for (const [label, ext, part] of [
    ['Export Refs to Word', '.docx', 'word/document.xml'],
    ['Export Citation / Evidence Matrix', '.xlsx', 'xl/worksheets/sheet1.xml'],
  ]) {
    await clickToolbarButton(page, '#lc-btn-export');
    const download = page.waitForEvent('download', { timeout: 10_000 });
    await page.getByText(label, { exact: false }).first().click();
    const file = await download;
    expect(file.suggestedFilename().endsWith(ext)).toBe(true);
    const chunks: Buffer[] = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
    const bytes = Buffer.concat(chunks);
    expect(bytes.includes(Buffer.from(part))).toBe(true);
    expect(bytes.includes(Buffer.from('Private original'))).toBe(false);
  }
  expect([await read(page, keys.word), await read(page, keys.calc)]).toEqual(before);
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
  await expect.poll(() => read(page, keys.calc)).toContain('Later spreadsheet clip');
  await page.evaluate(() => (window as any).finishCalculation());
  await expect(page.locator('[data-stab]')).toHaveCount(3);
  await page.locator('[data-stab="1"]').click();
  await expect(page.locator('[data-sr="3"][data-sc="2"]')).toHaveText('Keep my new formula bar text');
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  const result = await read(page, keys.calc);
  expect(result).toContain('Later spreadsheet clip');
  expect(result).toContain('Keep my new formula bar text');
  expect(result).not.toContain('First calculation');
  expect(pageErrors).toEqual([]);
});

test('a refused Writer Pro title remains available for retry after opening Clipboard', async ({ page, pageErrors }) => {
  await boot(page);
  await selectClip(page, 'The original excerpt');
  await page.locator('[data-target=writer]').click();
  const title = page.locator('#aos-w-title');
  await expect(title).toBeVisible();
  await page.evaluate((key) => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name !== key) return write.call(this, name, value);
      Storage.prototype.setItem = write;
      throw new DOMException('Storage full', 'QuotaExceededError');
    };
  }, keys.writer);
  await title.fill('A title still being typed');
  await expect(page.locator('[data-office-retry]')).toBeVisible();
  await selectClip(page, 'An additional passage');
  await page.locator('[data-target=writer]').click();
  await expect(page.locator('.qiqqa-statusbar')).toContainText('Writer Pro not saved');
  expect(await read(page, keys.writer)).not.toContain('A title still being typed');
  await expect(title).toHaveValue('A title still being typed');
  await page.locator('[data-office-retry]').click();
  await expect.poll(() => read(page, keys.writer)).toContain('A title still being typed');
  await page.locator('[data-target=writer]').click();
  await expect.poll(() => read(page, keys.writer)).toContain('An additional passage');
  const result = await read(page, keys.writer);
  expect(result).toContain('The original excerpt');
  expect(result).toContain('A title still being typed');
  expect(pageErrors).toEqual([]);
});
