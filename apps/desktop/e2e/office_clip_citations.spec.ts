import type { Page } from '@playwright/test';
import { readZip } from '../src/ooxml_zip';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

const oldKey = 'ye2022stochastic', nextKey = 'ye2022learning';
const example = `jane@${oldKey}.org @${oldKey}.v2 @${oldKey} [@${oldKey}, p. 3]`;
const wordKey = 'folio_word_doc_v8', writerKey = 'folio_office_stats_lab_v1';
const stackKey = 'folio_clip_stack_v1';
const read = (page: Page, key: string) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}'), key);

async function start(page: Page) {
  await page.addInitScript(({ wordKey, writerKey }) => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} } });
    if (sessionStorage.getItem('office-seeded')) return;
    sessionStorage.setItem('office-seeded', '1');
    localStorage.setItem(wordKey, JSON.stringify({ title: 'Existing draft', blocks: [{ kind: 'paragraph', text: 'Earlier work' }] }));
    localStorage.setItem(writerKey, JSON.stringify({ version: 1, sampleContent: false,
      writer: { title: 'Study', bodyMarkdown: 'Earlier work', abstractText: '', trackChangesEnabled: false,
        marginComments: [], trackedChanges: [], citationStyle: 'apa7' }, calc: { cells: { '1:1': 'Unrelated @ye2022stochastic' } } }));
  }, { wordKey, writerKey });
  await boot(page);
}

async function capture(page: Page, text: string, library: string) {
  expect(await page.evaluate(({ text, library, oldKey }) => !window.dispatchEvent(new CustomEvent('folio:clip', {
    detail: { sourceLibraryId: library, sourceDocId: 'doc-fsrs', citekey: oldKey, text, contentType: 'quote', page: 3,
      ...(library === 'peer-B' && { authors: 'Smith, Alex', year: 2020 }) }, cancelable: true,
  })), { text, library, oldKey })).toBe(true);
  await expect.poll(async () => JSON.stringify((await read(page, stackKey)).clips)).toContain(text);
}

async function selectAll(page: Page, format: string) {
  if (!await page.locator('.cs-pane').isVisible()) await page.keyboard.press('Control+Alt+v');
  await page.locator('#cs-sel-all').click();
  await page.locator('#cs-format').selectOption(format);
  await expect.poll(async () => (await read(page, stackKey)).format).toBe(format);
}

async function rename(page: Page) {
  await runPaletteAction(page, 'Open Qiqqa BibTeX Sniffer Wizard');
  const input = page.locator('#snf-f-key');
  await expect(input).toBeVisible();
  for (let i = 0; i < 6 && await input.inputValue() !== oldKey; i++) await clickToolbarButton(page, '#snf-next');
  await expect(input).toHaveValue(oldKey);
  await input.fill(nextKey);
  await input.press('Tab');
}

async function download(page: Page, format: string) {
  const pending = page.waitForEvent('download');
  await page.locator(`[data-wexp=${format}]`).click();
  const file = await pending;
  const chunks: Buffer[] = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
  const bytes = Buffer.concat(chunks);
  if (format !== 'docx') return bytes.toString();
  const archive = await readZip(bytes);
  return new TextDecoder().decode(archive.get('word/document.xml'));
}

test('a foreign quote has no local reference in Word, Writer preview, DOCX or source downloads', async ({ page, pageErrors }) => {
  await start(page);
  await capture(page, 'Smith ' + example, 'peer-B');
  await selectAll(page, 'bulleted');
  await page.locator('[data-target=writer]').click();
  await expect(page.locator('#aos-w-body-ta')).toHaveValue(/Smith/);
  await expect(page.locator('.aos-root')).toContainText('0 cited');
  await page.locator('[data-wmode=preview]').click();
  const result = page.locator('.aos-paper-columns');
  await expect(result).toContainText('Smith ' + example);
  await expect(result).not.toContainText('Ye et al.');
  for (const format of ['docx', 'fodt', 'tex', 'md', 'typ']) {
    const data = await download(page, format);
    expect(data).toContain('jane@' + oldKey + '.org');
    expect(data).toContain('@' + oldKey + '.v2');
    expect(data).not.toMatch(/Stochastic Shortest Path|Ye et al\.|\\cite\{|\\bibitem\{/i);
  }
  await page.locator('#aos-w-push-word').click();
  await expect(page.locator('[data-wblock]').last()).toHaveValue(/Smith/);
  await page.locator('[data-wact=csl-preview]').click();
  await expect(page.locator('.qiqqa-statusbar')).toContainText('No linked citations');
  await runPaletteAction(page, 'Open Qiqqa InCite Citation Manager');
  await clickToolbarButton(page, '#inc-tools-menu');
  await page.getByText('Show Used Citations Only').click();
  await expect(page.locator('[data-inc-tab=library]')).toContainText('Your library (0)');
  expect(pageErrors).toEqual([]);
});

test('Sniffer renames only the owned tag after editing mixed exports, including the native Word save payload', async ({ page, pageErrors }) => {
  await start(page);
  await capture(page, 'Foreign ' + example, 'peer-B');
  await capture(page, 'Owned ' + example, 'default');
  await selectAll(page, 'bulleted');
  await page.locator('[data-target=word]').click();
  const word = page.locator('[data-wblock]').last();
  await expect(word).toHaveValue(/Owned/);
  await word.fill('New preface ' + await word.inputValue());
  await expect.poll(async () => (await read(page, wordKey)).blocks.at(-1).text).toContain('New preface');
  await selectAll(page, 'bulleted');
  await page.locator('[data-target=writer]').click();
  const writer = page.locator('#aos-w-body-ta');
  await expect(writer).toHaveValue(/Owned/);
  await writer.fill('New preface ' + await writer.inputValue());
  await writer.blur();
  await expect(page.locator('.aos-root')).toContainText('1 cited');
  await rename(page);
  await expect.poll(async () => (await read(page, writerKey)).writer.bodyMarkdown).toContain(nextKey);
  await expect.poll(async () => (await read(page, wordKey)).blocks.at(-1).text).toContain(nextKey);
  const lab = await read(page, writerKey);
  expect(lab.calc.cells['1:1']).toBe('Unrelated @' + oldKey);
  const wordData = await read(page, wordKey);
  for (const text of [wordData.blocks.map((b: { text: string }) => b.text).join('\n'), lab.writer.bodyMarkdown]) {
    expect(text).toContain('New preface ');
    expect(text).toContain(`Foreign ${example}” [@${oldKey}, p. 3]`);
    expect(text).toContain(`Owned ${example}” [@${nextKey}, p. 3]`);
    expect(text.split(nextKey)).toHaveLength(2);
  }
  await runPaletteAction(page, 'Writer Pro');
  await page.locator('[data-wmode=preview]').click();
  await expect(page.locator('.aos-paper-columns')).toContainText(`Foreign ${example}” [@${oldKey}, p. 3]`);
  await expect(page.locator('.aos-paper-columns')).toContainText(`Owned ${example}” (Ye et al., 2022) p. 3`);
  const docx = await download(page, 'docx');
  expect(docx).toContain('Foreign ' + example);
  expect(docx.split('w:val="Bibliography"')).toHaveLength(2);
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(page.locator('[data-wblock]').last()).toHaveValue(/ye2022learning/);
  await page.evaluate(() => {
    const win = window as any;
    win.__TAURI_INTERNALS__ = {
      invoke(name: string, args: any) {
        if (name === 'plugin:dialog|save') return Promise.resolve('synthetic.docx');
        if (name === 'render_library_csl_preview') {
          win.verifiedKeys = args.citekeys;
          return Promise.resolve([['(Ye et al., 2022)'], ['Ye 2022']]);
        }
        if (name === 'export_word_docx_file') {
          win.exported = args;
          delete win.__TAURI_INTERNALS__;
          return Promise.resolve(1024);
        }
        return Promise.resolve(null);
      },
    };
  });
  await page.locator('[data-wact=save-docx]').click();
  await expect.poll(() => page.evaluate(() => (window as any).exported?.formatCsl)).toBe(false);
  const output = await page.evaluate(() => ({ keys: (window as any).verifiedKeys, doc: (window as any).exported.document }));
  expect(output.keys).toEqual([nextKey]);
  expect(output.doc.blocks[1].text).toBe(wordData.blocks[1].text);
  expect(output.doc.blocks[2].text).toContain(`Owned ${example}” (Ye et al., 2022) p. 3`);
  expect(output.doc.blocks.at(-1).text).toBe('Ye 2022');
  expect(await read(page, wordKey)).toEqual(wordData);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  expect((await read(page, writerKey)).writer.bodyMarkdown).toBe(lab.writer.bodyMarkdown);
  expect((await read(page, wordKey)).blocks).toEqual(wordData.blocks);
  expect(pageErrors).toEqual([]);
});

test('plain joined values retain comparison and minus signs in the saved Word paragraph and after a remount', async ({ page, pageErrors }) => {
  await start(page);
  await capture(page, '> 5 mg/L', 'default');
  await capture(page, '- 3.15', 'default');
  await selectAll(page, 'plain');
  const expected = await page.locator('.cs-preview-text').textContent();
  expect(expected).toContain('> 5 mg/L');
  expect(expected).toContain('- 3.15');
  await page.locator('[data-target=word]').click();
  await expect(page.locator('[data-wblock]').last()).toHaveValue(expected!);
  await expect.poll(async () => (await read(page, wordKey)).blocks.at(-1)).toMatchObject({ kind: 'paragraph', text: expected });
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(page.locator('[data-wblock]').last()).toHaveValue(expected!);
  expect(pageErrors).toEqual([]);
});

async function picker(page: Page, query: string, format = 'bulleted') {
  await page.keyboard.press('Control+Shift+v');
  await expect(page.locator('#cs-picker')).toBeVisible();
  await page.locator('#cs-picker-format').selectOption(format);
  await expect.poll(async () => (await read(page, stackKey)).format).toBe(format);
  await page.locator('#cs-picker-q').fill(query);
  await page.locator('#cs-picker-q').press('Enter');
  await expect(page.locator('#cs-picker')).toHaveCount(0);
}

test('picker and pane insertions at the caret preserve verified tags amid identical foreign keys', async ({ page, pageErrors }) => {
  await start(page);
  await capture(page, 'Foreign ' + example, 'peer-B');
  await capture(page, 'Owned ' + example, 'default');
  await runPaletteAction(page, 'Writer Pro');
  const writer = page.locator('#aos-w-body-ta');
  await writer.press('Control+End');
  await picker(page, 'Foreign');
  await expect(writer).toHaveValue(/Earlier work.*Foreign/);
  await writer.press('Control+End');
  await picker(page, 'Owned');
  await expect(writer).toHaveValue(/Foreign.*Owned/);
  await writer.blur();
  await expect(page.locator('.aos-root')).toContainText('1 cited');
  await runPaletteAction(page, 'Open Built-In Word');
  await selectAll(page, 'bulleted');
  const word = page.locator('[data-wblock]').first();
  await word.press('Control+End');
  await page.locator('#cs-to-cursor').click();
  await expect(word).toHaveValue(/Earlier work.*Foreign.*\n- .*Owned/);
  await rename(page);
  for (const get of [
    async () => (await read(page, wordKey)).blocks[0].text,
    async () => (await read(page, writerKey)).writer.bodyMarkdown,
  ]) {
    await expect.poll(get).toContain(`Owned ${example}” [@${nextKey}, p. 3]`);
    expect(await get()).toContain(`Foreign ${example}” [@${oldKey}, p. 3]`);
  }
  expect(pageErrors).toEqual([]);
});

test('caret insertion into notes or memos explains how to keep an unverified source while ordinary prose still works', async ({ page, pageErrors }) => {
  await start(page);
  await capture(page, 'Foreign ' + example, 'peer-B');
  await selectAll(page, 'obsidian');
  await page.locator('[data-target=vault]').click();
  const note = page.locator('#obs-md-textarea');
  await expect(note).toHaveValue(/Foreign/);
  const before = await note.inputValue();
  await selectAll(page, 'obsidian');
  await note.press('Control+End');
  await page.locator('#cs-to-cursor').click();
  await expect(page.locator('.qiqqa-statusbar')).toContainText('Clipboard Stack → Obsidian note');
  expect(await note.inputValue()).toBe(before);

  await page.locator('[data-target=notion]').click();
  await page.locator('#cs-n-title').fill('Research questions');
  await page.locator('#cs-n-go').click();
  await expect(page.locator('button[data-db-peek]').first()).toBeVisible();
  await page.locator('button[data-db-peek]').first().click();
  const memo = page.locator('#not-peek-md');
  const original = await memo.inputValue();
  await memo.press('Control+End');
  await picker(page, 'Foreign', 'obsidian');
  await expect(page.locator('.qiqqa-statusbar')).toContainText('Clipboard Stack → Notion row');
  expect(await memo.inputValue()).toBe(original);
  await capture(page, 'Other ordinary prose', 'peer-B');
  await memo.press('Control+End');
  await picker(page, 'Other ordinary', 'plain');
  await expect(memo).toHaveValue(original + 'Other ordinary prose');

  await runPaletteAction(page, 'Open Split Studio');
  await page.locator('[data-pkind]').first().selectOption('note');
  const split = page.locator('[data-nbody]').first();
  const prior = await split.inputValue();
  await split.press('Control+End');
  await picker(page, 'Foreign');
  await expect(page.locator('.qiqqa-statusbar')).toContainText('Clipboard Stack → Obsidian note');
  expect(await split.inputValue()).toBe(prior);
  expect(pageErrors).toEqual([]);
});
