import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { buildZip, readZip } from '../src/ooxml_zip';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

const word = 'folio_word_doc_v8:default';
const office = 'folio_office_stats_lab_v1:default';
const key = 'ye2022stochastic';
const marker = '[@' + key + ']';
const other = '[@ahrens2022smart]';
const draft = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}'), word);
const field = (page: Page) => page.locator('[data-wblock="0"]').first();

test.beforeEach(async ({ context }) => {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await context.addInitScript(() => {
    let text = '';
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (s: string) => { text = s; }, readText: async () => text,
    } });
  });
});

async function start(page: Page) {
  await page.addInitScript((key) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
      libraryId: 'default', version: 1, sampleContent: false, activeSubSuite: 'writer',
      writer: { title: 'Manuscript', mode: 'manuscript', bodyMarkdown: '', citationStyle: 'ieee',
        abstractText: '', authors: '', affiliation: '', trackedChanges: [], marginComments: [] },
    }));
  }, office);
  await boot(page);
}

async function download(page: Page, button = '[data-wact=save-docx]') {
  const pending = page.waitForEvent('download');
  await page.locator(button).first().click();
  const file = await readFile(await (await pending).path());
  return new TextDecoder().decode((await readZip(file)).get('word/document.xml'));
}

async function review(page: Page) {
  const edit = page.locator('[data-ww-edit="0"]').first();
  if (!await edit.isVisible()) await page.locator('[data-ww-toggle]').first().click();
  await edit.click();
  await expect(page.locator('#ww-review')).toBeVisible();
}

async function sendToWriter(page: Page) {
  await page.locator('[data-rw-writer]').click();
  await page.locator('[data-append]').click();
  await expect(page.locator('#aos-w-body-ta')).toBeVisible();
}

async function rename(page: Page, reuse = false) {
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-id="doc-fsrs"]').first().click();
  const properties = page.locator('[data-dm-tab=properties]');
  if (!await properties.isVisible()) await page.getByTitle(/^Expand Document Inspector/).first().click();
  await properties.click();
  const input = page.locator('#dm-bib-key');
  await input.fill('Changed2025');
  await input.blur();
  if (reuse) {
    await page.locator('[data-cat-id="doc-asreview"]').first().click();
    await input.fill(key);
    await input.blur();
    await expect(input).toHaveValue(key);
  }
}

async function locatedInCite(page: Page) {
  await start(page);
  await runPaletteAction(page, 'Open Built-In Word');
  await field(page).fill('Before.');
  await expect.poll(async () => (await draft(page)).blocks[0].text).toBe('Before.');
  await runPaletteAction(page, 'Open Qiqqa InCite Citation Manager');
  await clickToolbarButton(page, '#inc-style-menu');
  await page.getByText('IEEE Transactions ([1] Numeric)', { exact: true }).last().click();
  await page.locator('[data-inc-edit-cluster="doc-fsrs"]').first().click();
  await page.locator('#clus-loc-val').fill('7');
  await page.locator('#clus-apply-btn').click();
  await expect.poll(async () => (await draft(page)).blocks[0].text).toContain(marker);
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(field(page)).toHaveValue('Before. [1, page 7] ' + marker);
}

test('a revised paragraph cannot trade a saved InCite source for the new owner of its old key', async ({ page, pageErrors }) => {
  await locatedInCite(page);
  const wrapped = '“' + await field(page).inputValue() + '”';
  await field(page).fill(wrapped);
  await expect.poll(async () => (await draft(page)).blocks[0].text).toBe(wrapped);
  await rename(page, true);
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(field(page)).toHaveValue(wrapped);
  await field(page).press('Control+Home');
  await field(page).press('Delete');
  await expect(page.locator('[data-ww-warnings]')).toContainText('1 to check');
  const revised = 'Revised. [1, page 8] ' + marker + ' next.';
  await field(page).press('Control+a');
  await page.keyboard.insertText(revised);
  await expect.poll(async () => (await draft(page)).blocks[0].text).toBe(revised);
  expect((await draft(page)).blocks[0].formatted).toMatchObject([{
    damaged: true, docIds: ['doc-fsrs'], text: '[1, page 8] ' + marker,
  }]);
  await field(page).press('Control+z');
  await expect(field(page)).toHaveValue(wrapped.slice(1));
  await field(page).press('Control+y');
  await expect.poll(async () => (await draft(page)).blocks[0].text).toBe(revised);
  await expect(field(page)).toHaveValue(revised);
  await page.locator('[data-wact=toggle-num]').first().check();
  await page.locator('[data-wact=save-docx]').first().click();
  await expect(page.locator('#status-toast')).toContainText('A citation label was edited');
  await page.locator('[data-ww-warnings]').click();
  await page.locator('[data-ww-review]').first().click();
  await expect(page.locator('#ww-review')).toContainText('Stochastic Shortest Path');
  await expect(page.locator('#ww-review')).toContainText('Machine Learning Framework');
  await expect(page.locator('[data-ww-locator]')).toHaveValue('7');
  await page.locator('[data-ww-locator]').fill('8');
  await page.locator('[data-ww-choice=original]').click();
  await expect(field(page)).toHaveValue('Revised. [1, page 8] [@Changed2025] next.');
  const output = await download(page);
  expect(output).toContain('Revised. [1, page 8] next.');
  expect(output).toContain('Stochastic Shortest Path');
  expect(output).not.toMatch(/Machine Learning Framework|van de Schoot|\[@|\[1, page 8\] \[1\]/i);
  expect(pageErrors).toEqual([]);
});

test('review of a displaced label only replaces the explicitly confirmed text', async ({ page, pageErrors }) => {
  await locatedInCite(page);
  const text = 'Outcome (n=42) (edited) ' + marker + ' next.';
  await field(page).fill(text);
  await expect.poll(async () => (await draft(page)).blocks[0].text).toBe(text);
  await page.reload();
  await expect(page.locator('#sp-btn-research').first()).toBeAttached();
  await runPaletteAction(page, 'Open Built-In Word');
  await page.locator('[data-wact=toggle-num]').first().check();
  await page.locator('[data-ww-warnings]').click();
  await page.locator('[data-ww-review]').first().click();
  const apply = page.locator('[data-ww-choice=original]');
  await apply.click();
  await expect(page.locator('#ww-review [role=status]')).toContainText('confirm');
  const range = page.getByLabel('Citation text to replace');
  await range.focus();
  await range.evaluate((el, [a, b]) => (el as HTMLTextAreaElement).setSelectionRange(a, b),
    [text.indexOf('(edited)'), text.indexOf(' next.')]);
  await expect(page.locator('#ww-review blockquote')).toHaveText('(edited) ' + marker);
  await page.locator('[data-ww-confirm]').check();
  await apply.click();
  await expect(field(page)).toHaveValue('Outcome (n=42) [1, page 7] ' + marker + ' next.');
  expect(await download(page)).toContain('Outcome (n=42) [1, page 7] next.');
  expect(pageErrors).toEqual([]);
});

test('a matched DOCX placeholder keeps the saved paper when an inspector edit reassigns its key', async ({ page, pageErrors }) => {
  await start(page);
  await runPaletteAction(page, 'Open Built-In Word');
  const text = 'Compare {' + key + '}.';
  const buffer = Buffer.from(buildZip([{ name: 'word/document.xml', data:
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    '<w:p><w:r><w:t>' + text + '</w:t></w:r></w:p></w:body></w:document>' }]));
  const picker = page.waitForEvent('filechooser');
  await page.locator('[data-wact=open-docx]').click();
  await (await picker).setFiles({ name: 'Research.docx', buffer,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  await page.locator('[data-ww-resolve]').check();
  await page.locator('[data-ww-replace]').click();
  await expect(field(page)).toHaveValue(text);
  expect((await draft(page)).blocks[0].formatted?.[0]).toMatchObject({ docIds: ['doc-fsrs'], text: '{' + key + '}' });
  await rename(page, true);
  await runPaletteAction(page, 'Open Qiqqa InCite Citation Manager');
  await clickToolbarButton(page, '#inc-reformat');
  await expect(page.locator('#status-toast')).toContainText('Check @' + key);
  expect((await draft(page)).blocks[0].text).toBe(text);
  await runPaletteAction(page, 'Open Built-In Word');
  await page.locator('[data-ww-warnings]').click();
  await page.locator('[data-ww-review]').first().click();
  await expect(page.locator('#ww-review')).toContainText('Stochastic Shortest Path');
  await page.locator('[data-ww-choice=original]').click();
  await expect(field(page)).toHaveValue('Compare [@Changed2025].');
  const output = await download(page);
  expect(output).toContain('Stochastic Shortest Path');
  expect(output).not.toMatch(/Machine Learning Framework|van de Schoot/i);
  expect(pageErrors).toEqual([]);
});

for (const target of ['direct', 'project', 'picker']) test('a bulleted clip exports just its reviewed page via ' + target,
  async ({ page, pageErrors }) => {
    await start(page);
    await page.evaluate(() => {
      const event = new CustomEvent('folio:clip', { cancelable: true, detail: {
        text: 'The observed result.', sourceDocId: 'doc-fsrs', page: 2, contentType: 'quote',
      } });
      window.dispatchEvent(event);
      if (!event.defaultPrevented) throw new Error('Clip not recorded');
    });
    if (target === 'direct') {
      await page.keyboard.press('Control+Alt+v');
      await page.locator('#cs-sel-all').click();
      await page.locator('#cs-format').selectOption('bulleted');
      await page.locator('.cs-pane [data-target="word"]').click();
    } else {
      const project = target === 'project';
      await runPaletteAction(page, project ? 'Research Studio · Project draft' : 'Open Built-In Word');
      const editor = project ? page.getByLabel('Project draft') : field(page);
      await editor.press('Control+Shift+v');
      await page.locator('#cs-picker-format').selectOption('bulleted');
      await page.locator('#cs-picker-q').press('Enter');
      await expect(editor).toHaveValue(/\[@ye2022stochastic, p\. 2\]/);
      if (project) {
        await sendToWriter(page);
        expect(await download(page, '[data-wexp=docx]')).toContain('[1, p. 2]');
        await page.locator('#aos-w-push-word').click();
      }
    }
    await expect(page.locator('[data-ww-count]').first()).toContainText('1 source');
    await page.locator('[data-wact=toggle-num]').first().check();
    const origin = async () => (await draft(page)).blocks.at(-1)?.formatted?.[0]?.source;
    await expect.poll(origin).toMatchObject({ docId: 'doc-fsrs', libraryId: 'default', page: 2 });
    const before = await download(page);
    expect(before).toContain('[1, page 2]');
    expect(before).not.toContain('[[1');
    await review(page);
    await expect(page.locator('[data-ww-locator]')).toHaveValue('2');
    await page.locator('[data-ww-locator]').fill('8');
    await page.locator('[data-ww-choice=original]').click();
    await expect.poll(origin).toMatchObject({ docId: 'doc-fsrs', libraryId: 'default', page: 8 });
    const after = await download(page);
    expect(after).toContain('The observed result.');
    expect(after).toContain('[1, page 8]');
    expect(after).not.toMatch(/\[\[1|, p\. 2\]|, page 2\]/);
    expect(pageErrors).toEqual([]);
  });

test('temporarily quoting a linked project citation keeps its paper through Writer and a later Quick Word revision',
  async ({ page, pageErrors }) => {
    await start(page);
    await runPaletteAction(page, 'Research Studio · Project draft');
    const editor = page.getByLabel('Project draft');
    const prior = 'Before. ' + marker + ' (p. 7)';
    await editor.fill(prior);
    await page.locator('[data-rw-preview]').click();
    await expect(page.locator('.rs-writing-preview [data-rw-open]')).toHaveCount(1);
    await page.locator('[data-rw-edit]').click();
    const quoted = '“' + prior + '”';
    await editor.fill(quoted);
    await page.locator('[data-rw-preview]').click();
    await expect(page.locator('.rs-writing-preview [data-rw-open]')).toHaveCount(0);
    await rename(page, true);
    await runPaletteAction(page, 'Research Studio · Project draft');
    await expect(editor).toHaveValue(quoted);
    await sendToWriter(page);
    await expect(page.locator('#aos-w-body-ta')).toHaveValue(quoted);
    await page.locator('#aos-w-push-word').click();
    await expect(page.locator('[data-ww-count]').first()).toContainText('0 sources');
    const paragraph = page.locator('[data-wblock]').last();
    await expect(paragraph).toHaveValue(quoted);
    await paragraph.fill('Revised. ' + marker + ' (p. 8) next.');
    await expect(page.locator('[data-ww-warnings]')).toContainText('1 to check');
    await page.locator('[data-ww-warnings]').click();
    await page.locator('[data-ww-review]').first().click();
    await expect(page.locator('#ww-review')).toContainText('Stochastic Shortest Path');
    await expect(page.locator('#ww-review')).toContainText('Machine Learning Framework');
    await expect(page.locator('[data-ww-locator]')).toHaveValue('8');
    await page.locator('[data-ww-choice=original]').click();
    const output = await download(page);
    expect(output).toContain('Stochastic Shortest Path');
    expect(output).not.toContain('Machine Learning Framework');
    expect(pageErrors).toEqual([]);
  });

for (const project of [false, true]) test('a quoted example across a line break remains literal in ' +
  (project ? 'Project Writing, Writer and Quick Word' : 'Quick Word'), async ({ page, pageErrors }) => {
  await start(page);
  const quote = 'Instructions said “Use the abbreviation\n' + marker + ' in the text.” Then cite ' + other + '.';
  if (project) {
    await runPaletteAction(page, 'Research Studio · Project draft');
    await page.getByLabel('Project draft').fill(quote);
    await page.locator('[data-rw-preview]').click();
    await expect(page.locator('.rs-writing-preview [data-rw-open]')).toHaveCount(1);
    await sendToWriter(page);
    const xml = await download(page, '[data-wexp=docx]');
    expect(xml).toContain(marker);
    expect(xml).not.toContain('Stochastic Shortest Path');
    await page.locator('#aos-w-push-word').click();
  } else {
    await runPaletteAction(page, 'Open Built-In Word');
    await field(page).fill(quote);
  }
  await expect(page.locator('[data-ww-count]').first()).toContainText('1 source');
  await page.locator('[data-wact=toggle-num]').first().check();
  await rename(page, true);
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(page.locator('[data-ww-count]').first()).toContainText('1 source');
  const xml = await download(page);
  expect(xml).toContain(marker + ' in the text.” Then cite [1].');
  expect(xml).toContain('How to Take Smart Notes');
  expect(xml).not.toMatch(/Changed2025|Stochastic Shortest Path|Machine Learning Framework/i);
  expect(pageErrors).toEqual([]);
});

test('a quoted prefix in the citation editor leaves a verified span and a bibliography on reload', async ({ page, pageErrors }) => {
  await start(page);
  await runPaletteAction(page, 'Open Built-In Word');
  await page.locator('[data-wact=toggle-num]').check();
  await field(page).fill('First ' + marker + '.');
  await expect(page.locator('[data-ww-count]')).toContainText('1 source');
  await review(page);
  await page.locator('[data-ww-prefix]').fill('see “Results”');
  await page.locator('[data-ww-suffix]').fill(' «Table 1»');
  await page.locator('[data-ww-choice=original]').click();
  await expect(field(page)).toHaveValue('First see “Results” [1] «Table 1» ' + marker + '.');
  await expect.poll(async () => (await draft(page)).blocks[0].formatted[0].cluster.items[0].prefix).toBe('see “Results”');
  await page.reload();
  await expect(page.locator('#sp-btn-research').first()).toBeAttached();
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(page.locator('[data-ww-count]')).toContainText('1 source');
  const xml = await download(page);
  expect(xml).toContain('First see “Results” [1] «Table 1».');
  expect(xml).toContain('Stochastic Shortest Path');
  expect(xml).not.toContain(marker);
  expect(pageErrors).toEqual([]);
});
