import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { buildZip, readZip } from '../src/ooxml_zip';
import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';

const word = 'folio_word_doc_v8:default';
const office = 'folio_office_stats_lab_v1:default';
const key = 'ye2022stochastic';
const marker = '[@' + key + ']';
const other = '[@ahrens2022smart]';
const draft = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}'), word);
const savedText = (page: Page, i = 0) => expect.poll(async () => (await draft(page)).blocks?.[i]?.text);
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

function documentFile(texts: string[]) {
  const data = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    texts.map((text) => '<w:p><w:r><w:t>' + text + '</w:t></w:r></w:p>').join('') + '</w:body></w:document>';
  return { name: 'Research.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(buildZip([{ name: 'word/document.xml', data }])) };
}

async function openWord(page: Page, texts: string[], match: boolean) {
  await runPaletteAction(page, 'Open Built-In Word');
  const picker = page.waitForEvent('filechooser');
  await page.locator('[data-wact=open-docx]').click();
  await (await picker).setFiles(documentFile(texts));
  if (match) await page.locator('[data-ww-resolve]').check();
  else await expect(page.locator('[data-ww-resolve]')).not.toBeChecked();
  await page.locator('[data-ww-replace]').click();
  await expect(field(page)).toHaveValue(texts[0]);
  await savedText(page).toBe(texts[0]);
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

async function changeKey(page: Page, id: string, value: string) {
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-id="' + id + '"]').first().click();
  const properties = page.locator('[data-dm-tab=properties]');
  if (!await properties.isVisible()) await page.getByTitle(/^Expand Document Inspector/).first().click();
  await properties.click();
  const input = page.locator('#dm-bib-key');
  await input.fill(value);
  await input.blur();
  await expect(input).toHaveValue(value);
}

async function rename(page: Page, reuse = false) {
  await changeKey(page, 'doc-fsrs', 'Changed2025');
  if (reuse) {
    const input = page.locator('#dm-bib-key');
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
  await savedText(page).toBe('Before.');
  await runPaletteAction(page, 'Open Qiqqa InCite Citation Manager');
  await clickToolbarButton(page, '#inc-style-menu');
  await page.getByText('IEEE Transactions ([1] Numeric)', { exact: true }).last().click();
  await page.locator('[data-inc-edit-cluster="doc-fsrs"]').first().click();
  await page.locator('#clus-loc-val').fill('7');
  await page.locator('#clus-apply-btn').click();
  await savedText(page).toContain(marker);
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(field(page)).toHaveValue('Before. [1, page 7] ' + marker);
}

test('a revised paragraph cannot trade a saved InCite source for the new owner of its old key', async ({ page, pageErrors }) => {
  await locatedInCite(page);
  const wrapped = '“' + await field(page).inputValue() + '”';
  await field(page).fill(wrapped);
  await savedText(page).toBe(wrapped);
  await rename(page, true);
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(field(page)).toHaveValue(wrapped);
  await field(page).press('Control+Home');
  await field(page).press('Delete');
  await expect(page.locator('[data-ww-warnings]')).toContainText('1 to check');
  const revised = 'Revised. [1, page 8] ' + marker + ' next.';
  await field(page).press('Control+a');
  await page.keyboard.insertText(revised);
  await savedText(page).toBe(revised);
  expect((await draft(page)).blocks[0].formatted).toMatchObject([{
    damaged: true, docIds: ['doc-fsrs'], text: '[1, page 8] ' + marker,
  }]);
  await field(page).press('Control+z');
  await expect(field(page)).toHaveValue(wrapped.slice(1));
  await field(page).press('Control+y');
  await savedText(page).toBe(revised);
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
  await savedText(page).toBe(text);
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
  const text = 'Compare {' + key + '}.';
  await openWord(page, [text], true);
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

test('an ambiguous Word import still requires an explicit choice after the key becomes unique', async ({ page, pageErrors }) => {
  await start(page);
  await changeKey(page, 'doc-asreview', key);
  const text = 'Compare ' + marker + '.';
  const group = 'Related [@' + key + '; @ahrens2022smart].';
  await openWord(page, [text, group], true);
  const warnings = page.locator('[data-ww-warnings]');
  await expect(warnings).toContainText('2 to check');
  const saved = await draft(page);
  expect(saved.blocks[0].formatted[0].docIds).toEqual(['']);
  expect(saved.blocks[1].formatted[0].docIds).toEqual(['', 'doc-epub-book']);
  await rename(page);
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(warnings).toContainText('2 to check');
  await page.locator('[data-wact=save-docx]').first().click();
  await expect(page.locator('#status-toast')).toContainText('Check @' + key);
  await warnings.click();
  await page.locator('[data-ww-review]').first().click();
  await expect(page.locator('#ww-review')).toContainText('No unique saved source');
  await expect(page.locator('#ww-review')).toContainText('Machine Learning Framework');
  await expect(page.locator('[data-ww-choice=original]')).toHaveCount(0);
  expectAccessible(await audit(page), 'checking a previously ambiguous key');
  await page.locator('[data-ww-choice=current]').click();
  await expect(warnings).toContainText('1 to check');
  await warnings.click();
  await page.locator('[data-ww-review]').first().click();
  await page.locator('[data-ww-choice=literal]').click();
  await expect(warnings).toBeHidden();
  const output = await download(page);
  expect(output).toContain(group);
  expect(output).toContain('Machine Learning Framework');
  expect(output).not.toMatch(/Stochastic Shortest Path|How to Take Smart Notes/);
  // Sample library metadata resets on reload. The accepted identity must
  // still survive that change, and the second group must remain literal.
  await page.reload();
  await expect(page.locator('#sp-btn-research').first()).toBeAttached();
  await runPaletteAction(page, 'Open Built-In Word');
  expect((await draft(page)).blocks[0].formatted[0].docIds).toEqual(['doc-asreview']);
  await expect(warnings).toContainText('1 to check');
  expect(pageErrors).toEqual([]);
});

test('accepting a formerly ambiguous marker preserves adjacent page prose in the saved and downloaded draft',
  async ({ page, pageErrors }) => {
    await start(page);
    await changeKey(page, 'doc-asreview', key);
    const original = 'Author @' + key + ' (p. 7) in the appendix.';
    await openWord(page, [original, 'Also {' + key + '} (p. 8) in the appendix.'], true);
    await rename(page);
    await runPaletteAction(page, 'Open Built-In Word');
    const warnings = page.locator('[data-ww-warnings]');
    for (const count of [2, 1]) {
      await expect(warnings).toContainText(count + ' to check');
      await warnings.click();
      await page.locator('[data-ww-review]').first().click();
      await expect(page.locator('#ww-review blockquote')).not.toContainText('(p.');
      await page.locator('[data-ww-choice=current]').click();
      await expect(page.locator('#ww-review')).toBeHidden();
    }
    await expect(warnings).toBeHidden();
    await savedText(page).toBe(original);
    await savedText(page, 1).toBe('Also [ @' + key + ' ] (p. 8) in the appendix.');
    await page.locator('[data-wact=toggle-num]').first().check();
    const output = await download(page);
    expect(output).toContain('Author [1] (p. 7) in the appendix.');
    expect(output).toContain('Also [1] (p. 8) in the appendix.');
    expect(output).toContain('Machine Learning Framework');
    expect(output).not.toContain('Stochastic Shortest Path');
    expect(pageErrors).toEqual([]);
  });

for (const known of [false, true]) test('a bare colon preserves the ' + (known ? 'saved' : 'unresolved') +
  ' source through revision, undo, redo and export', async ({ page, pageErrors }) => {
    await start(page);
    if (!known) await changeKey(page, 'doc-asreview', key);
    const original = 'Compare ' + marker + '.';
    const prior = known ? '“' + original + '”' : original;
    await openWord(page, [original], true);
    if (known) {
      await field(page).fill(prior);
      await savedText(page).toBe(prior);
    }
    await rename(page, known);
    await runPaletteAction(page, 'Open Built-In Word');
    const ids = async () => (await draft(page)).blocks?.[0]?.formatted?.[0]?.docIds;
    const owner = [known ? 'doc-fsrs' : ''];
    await expect(field(page)).toHaveValue(prior);
    await expect.poll(ids).toEqual(owner);
    const revised = 'See @' + key + ': a replication study.';
    await field(page).press('Control+a');
    await page.keyboard.insertText(revised);
    await savedText(page).toBe(revised);
    await expect.poll(ids).toEqual(owner);
    const warnings = page.locator('[data-ww-warnings]');
    await expect(warnings).toContainText('1 to check');
    await field(page).press('Control+z');
    await savedText(page).toBe(prior);
    await expect.poll(ids).toEqual(owner);
    await field(page).press('Control+y');
    await savedText(page).toBe(revised);
    await expect.poll(ids).toEqual(owner);
    await expect(warnings).toContainText('1 to check');
    await page.locator('[data-wact=toggle-num]').first().check();
    await page.locator('[data-wact=save-docx]').first().click();
    await expect(page.locator('#status-toast')).toContainText('Check @' + key);
    await warnings.click();
    await page.locator('[data-ww-review]').first().click();
    await expect(page.locator('#ww-review blockquote')).toHaveText('@' + key);
    await expect(page.locator('#ww-review')).toContainText(known ? 'Stochastic Shortest Path' : 'No unique saved source');
    await expect(page.locator('#ww-review')).toContainText('Machine Learning Framework');
    await page.locator(known ? '[data-ww-choice=original]' : '[data-ww-choice=current]').click();
    await expect(warnings).toBeHidden();
    await expect.poll(ids).toEqual([known ? 'doc-fsrs' : 'doc-asreview']);
    const output = await download(page);
    expect(output).toContain('See [1]: a replication study.');
    expect(output).toContain(known ? 'Stochastic Shortest Path' : 'Machine Learning Framework');
    expect(output).not.toContain(known ? 'Machine Learning Framework' : 'Stochastic Shortest Path');
    expect(pageErrors).toEqual([]);
  });

test('reordering a citation and a quoted copy preserves the unresolved owner through undo and redo', async ({ page, pageErrors }) => {
  await start(page);
  await changeKey(page, 'doc-asreview', key);
  const manual = 'The manual says “Use ' + marker + '.”';
  const live = 'Compare the findings ' + marker + '.';
  const original = manual + ' ' + live, revised = live + ' ' + manual;
  await openWord(page, [original], true);
  await rename(page);
  await runPaletteAction(page, 'Open Built-In Word');
  const warnings = page.locator('[data-ww-warnings]');
  await expect(warnings).toContainText('1 to check');
  await field(page).press('Control+a');
  await page.keyboard.insertText(revised);
  for (const [keyPress, text] of [['', revised], ['Control+z', original], ['Control+y', revised]]) {
    if (keyPress) await field(page).press(keyPress);
    await savedText(page).toBe(text);
    await expect(warnings).toContainText('1 to check');
    const pins = (await draft(page)).blocks[0].formatted;
    expect(pins).toHaveLength(1);
    expect(pins[0].docIds).toEqual(['']);
    expect(pins[0].start + pins[0].text.indexOf('@')).toBe(text.indexOf(live) + live.indexOf('@'));
  }
  await page.locator('[data-wact=toggle-num]').first().check();
  await page.locator('[data-wact=save-docx]').first().click();
  await expect(page.locator('#status-toast')).toContainText('Check @' + key);
  await warnings.click();
  await page.locator('[data-ww-review]').first().click();
  await expect(page.locator('#ww-review')).toContainText('Machine Learning Framework');
  await page.locator('[data-ww-choice=current]').click();
  await expect(warnings).toBeHidden();
  const output = await download(page);
  expect(output).toContain('Compare the findings [1].');
  expect(output).toContain(manual);
  expect(output).toContain('Machine Learning Framework');
  expect(pageErrors).toEqual([]);
});

for (const match of [true, false]) test('a sentence swap preserves ' +
  (match ? 'Keep as literal text' : 'an unmatched import') + ' through undo, redo and export', async ({ page, pageErrors }) => {
    await start(page);
    await changeKey(page, 'doc-asreview', key);
    const example = 'Use ' + marker + ' as an example.';
    const live = 'Compare ' + other + ' for details.';
    const before = example + ' ' + live, after = live + ' ' + example;
    await openWord(page, [before], match);
    await rename(page);
    await runPaletteAction(page, 'Open Built-In Word');
    await page.locator('[data-wact=toggle-num]').first().check();
    const warnings = page.locator('[data-ww-warnings]');
    if (match) {
      await expect(warnings).toContainText('1 to check');
      await warnings.click();
      await page.locator('[data-ww-review]').first().click();
      await expect(page.locator('#ww-review')).toContainText('Machine Learning Framework');
      await page.locator('[data-ww-choice=literal]').click();
    }
    for (const [action, text] of [['', before], ['swap', after], ['Control+z', before], ['Control+y', after]]) {
      if (action === 'swap') {
        await field(page).press('Control+a');
        await page.keyboard.insertText(text);
      } else if (action) await field(page).press(action);
      await savedText(page).toBe(text);
      await expect(warnings).toBeHidden();
      const expected = (match ? [marker] : [marker, other]).map((m) => ({ start: text.indexOf(m), text: m }));
      await expect.poll(async () => (await draft(page)).blocks[0].captured).toEqual(expected.sort((a, b) => a.start - b.start));
      const pins = (await draft(page)).blocks[0].formatted ?? [];
      expect(pins.flatMap((p: { docIds: string[] }) => p.docIds)).toEqual(match ? ['doc-epub-book'] : []);
      const xml = await download(page);
      expect(xml).toContain(match ? text.replace(other, '[1]') : text);
      expect(xml.includes('How to Take Smart Notes')).toBe(match);
      expect(xml).not.toContain('Machine Learning Framework');
      expect(xml).not.toContain('Stochastic Shortest Path');
    }
    expect(pageErrors).toEqual([]);
  });

test('adding and removing a third copy preserves the real citation and the example through undo, redo and export',
  async ({ page, pageErrors }) => {
    await start(page);
    const example = 'Use ' + marker + ' as an example.';
    const source = 'Compare ' + marker + ' for details.';
    const extra = 'See ' + marker + ' again.';
    const before = example + ' ' + source, after = source + ' ' + example + ' ' + extra;
    await openWord(page, [example], false);
    await page.locator('[data-wact=toggle-num]').first().check();
    await field(page).press('Control+End');
    await page.keyboard.insertText(' ' + source);
    const warnings = page.locator('[data-ww-warnings]');
    const replace = async (text: string) => {
      await field(page).press('Control+a');
      await page.keyboard.insertText(text);
    };
    for (const [action, text] of [['', before], ['replace', after], ['Control+z', before], ['Control+y', after],
      ['replace', before], ['Control+z', after], ['Control+y', before]]) {
      if (action === 'replace') await replace(text);
      else if (action) await field(page).press(action);
      await savedText(page).toBe(text);
      await expect(warnings).toBeHidden();
      const block = (await draft(page)).blocks[0];
      expect(block.captured).toEqual([{ start: text.indexOf(example) + example.indexOf(marker), text: marker }]);
      const pins = block.formatted.map((r: { start: number; text: string; docIds: string[] }) => [r.start + r.text.indexOf('@'), r.docIds]);
      const live = text === before ? [source] : [source, extra];
      expect(pins).toEqual(live.map((s) => [text.indexOf(s) + s.indexOf('@'), ['doc-fsrs']]));
      const output = await download(page);
      expect(output).toContain(example);
      expect(output).toContain('Compare [1] for details.');
      expect(output.includes('See [1] again.')).toBe(text === after);
      expect(output).toContain('Stochastic Shortest Path');
    }
    const ambiguous = 'Revised ' + marker + '. Revised ' + marker + '.';
    await replace(ambiguous);
    await savedText(page).toBe(ambiguous);
    await expect(warnings).toBeVisible();
    await page.locator('[data-wact=save-docx]').first().click();
    await expect(page.locator('#status-toast')).toContainText('Check @' + key);
    for (const choice of ['current', 'literal']) {
      await warnings.click();
      await page.locator('[data-ww-review]').first().click();
      await page.locator('[data-ww-choice=' + choice + ']').click();
      await expect(page.locator('#ww-review')).toBeHidden();
    }
    await expect(warnings).toBeHidden();
    const reviewed = await download(page);
    expect(reviewed).toContain('Revised [1]. Revised ' + marker + '.');
    expect(reviewed).toContain('Stochastic Shortest Path');
    expect(pageErrors).toEqual([]);
  });

test('Word Cite appends a live marker next to its identical literal', async ({ page, pageErrors }) => {
  await start(page);
  await openWord(page, [marker], false);
  await page.locator('[data-wact=toggle-num]').first().check();
  await field(page).press('Control+End');
  await page.locator('[data-ww-cite]').first().click();
  await page.locator('[data-ww-query]').first().fill(key);
  await page.locator('[data-ww-insert]').first().click();
  await savedText(page).toBe(marker + ' ' + marker);
  const block = (await draft(page)).blocks[0];
  expect(block.captured).toEqual([{ start: 0, text: marker }]);
  expect(block.formatted[0].docIds).toEqual(['doc-fsrs']);
  expect(block.formatted[0].start).toBe(marker.length + 1);
  const xml = await download(page);
  expect(xml).toContain(marker + ' [1]');
  expect(xml).toContain('Stochastic Shortest Path');
  expect(pageErrors).toEqual([]);
});

for (const position of ['inside', 'outside']) {
  const located = position === 'inside' ? '[@' + key + ', p. 4]' : marker + ' (p. 4)';
  const example = 'Example. See ' + located + '.';
  const evidence = ' Evidence. See ' + located + '.';

  test(`Word duplicate locator ${position} the brackets keeps preview numbers in the downloaded XML`, async ({ page, pageErrors }) => {
    await start(page);
    await openWord(page, [example], false);
    await page.locator('[data-wact=toggle-num]').first().check();
    const secondPaper = position === 'outside';
    const tail = evidence + (secondPaper ? ' Compare ' + other + '.' : '');
    await field(page).press('Control+End');
    await page.keyboard.insertText(tail);
    await savedText(page).toBe(example + tail);
    const original = (await draft(page)).blocks[0];
    expect(original.formatted[0].docIds).toEqual(['doc-fsrs']);
    await page.locator('[data-wact=csl-preview]').first().click();
    const preview = page.locator('.word-csl-bib-entry');
    await expect(preview).toHaveCount(secondPaper ? 2 : 1);
    await expect(preview.first()).toHaveText(/^\[1\].*Stochastic Shortest Path/);
    if (secondPaper) await expect(preview.last()).toHaveText(/^\[2\].*How to Take Smart Notes/);
    const xml = await download(page);
    expect(xml).toContain(example + ' Evidence. See [1, page 4].' + (secondPaper ? ' Compare [2].' : ''));
    expect(xml).toContain('References');
    expect(xml).toMatch(/\[1\] [^<]*Stochastic Shortest Path/);
    if (secondPaper) expect(xml).toMatch(/\[2\] [^<]*How to Take Smart Notes/);
    expect((await draft(page)).blocks[0]).toEqual(original);
    expect(pageErrors).toEqual([]);
  });

  for (const literalFirst of [true, false]) test(`Word duplicate locator ${position} supports reviewing the ${literalFirst ? 'literal' : 'live'} occurrence first`,
    async ({ page, pageErrors }) => {
      await start(page);
      const before = 'Use ' + located + ' as an example.';
      await openWord(page, [before], false);
      await page.locator('[data-wact=toggle-num]').first().check();
      await field(page).press('Control+End');
      await page.keyboard.insertText(' Compare ' + located + ' for details.');
      await savedText(page).toBe(before + ' Compare ' + located + ' for details.');
      await field(page).press('Control+a');
      await page.keyboard.insertText(example + evidence);
      await savedText(page).toBe(example + evidence);
      const warnings = page.locator('[data-ww-warnings]');
      await expect(warnings).toHaveText('2 to check');
      for (const occurrence of literalFirst ? [1, 2] : [2, 1]) {
        await warnings.click();
        await page.getByRole('button', { name: new RegExp('Review citation .*occurrence ' + occurrence + ' of 2') }).click();
        const context = page.locator('#ww-review blockquote');
        await expect(context).toContainText('Example. See');
        await expect(context).toContainText('Evidence. See');
        await expect(context.locator('mark')).toHaveText(located);
        if (occurrence === 2 && !literalFirst) expectAccessible(await audit(page), 'reviewing the second matching locator');
        expect(await context.locator('mark').evaluate((el) => el.previousSibling?.textContent)).toMatch(
          occurrence === 1 ? /Example\. See $/ : /Evidence\. See $/);
        await page.locator(occurrence === 1 ? '[data-ww-choice=literal]' : '[data-ww-choice=current]').click();
        await expect(page.locator('#ww-review')).toBeHidden();
      }
      await expect(warnings).toBeHidden();
      await savedText(page).toBe(example + ' Evidence. See [1, page 4] ' + marker + '.');
      const block = (await draft(page)).blocks[0];
      expect(block.formatted.map((r: { docIds: string[] }) => r.docIds)).toEqual([['doc-fsrs']]);
      expect(block.captured).toEqual([{ start: example.indexOf(located), text: located }]);
      const xml = await download(page);
      expect(xml).toContain(example + ' Evidence. See [1, page 4].');
      expect(xml).toMatch(/\[1\] [^<]*Stochastic Shortest Path/);
      expect(pageErrors).toEqual([]);
    });
}

test('Writer keeps relocated DOCX examples available for explicit matching after a sentence swap', async ({ page, pageErrors }) => {
  await start(page);
  await runPaletteAction(page, 'Writer Pro');
  const markerWithPage = '[@' + key + ', p. 4]';
  const example = 'Use ' + markerWithPage + ' as an example.';
  const live = 'Compare ' + other + ' for details.';
  const before = example + ' ' + live, after = live + ' ' + example;
  await page.locator('#aos-w-docx-in').setInputFiles(documentFile([before]));
  const body = page.locator('#aos-w-body-ta');
  await expect(body).toHaveValue(before);
  await body.press('Control+a');
  await page.keyboard.insertText(after);
  await expect(body).toHaveValue(after);
  const original = await download(page, '[data-wexp=docx]');
  expect(original).toContain(markerWithPage);
  expect(original).toContain(other);
  expect(original).not.toContain('Stochastic Shortest Path');
  expect(original).not.toContain('How to Take Smart Notes');
  await body.press('Control+a');
  await page.locator('#aos-w-match-docx').click();
  await expect(page.locator('#status-toast')).toContainText('Matched 2 imported citations.');
  const matched = await download(page, '[data-wexp=docx]');
  expect(matched).toContain('Stochastic Shortest Path');
  expect(matched).toContain('How to Take Smart Notes');
  expect(matched).not.toContain(markerWithPage);
  expect(pageErrors).toEqual([]);
});

test('competing possessives let the author verify the real Word citation and keep numbering in order', async ({ page, pageErrors }) => {
  await start(page);
  const text = 'The term ‘Results’ in ' + marker + ' reflects the reviewers’ concerns. Then see ' + other + '.';
  await openWord(page, [text], true);
  await page.locator('[data-wact=toggle-num]').first().check();
  const warnings = page.locator('[data-ww-warnings]');
  await expect(warnings).toContainText('1 to check');
  await page.locator('[data-wact=save-docx]').first().click();
  await expect(page.locator('#status-toast')).toContainText('part of a quotation');
  await warnings.click();
  await page.locator('[data-ww-review]').first().click();
  await expect(page.locator('#ww-review blockquote')).toContainText('‘Results’ in ' + marker);
  await expect(page.locator('#ww-review')).toContainText('Stochastic Shortest Path');
  await page.locator('[data-ww-choice=current]').click();
  await expect(warnings).toBeHidden();
  const output = await download(page);
  expect(output).toContain('‘Results’ in [1] reflects the reviewers’ concerns. Then see [2].');
  expect(output).toContain('Stochastic Shortest Path');
  expect(output).toContain('How to Take Smart Notes');
  expect(pageErrors).toEqual([]);
});

test('an inch mark inside a quotation keeps the example literal in both Word exports', async ({ page, pageErrors }) => {
  await start(page);
  const text = 'The editor wrote "Use a 12" display ' + marker + ' in the study." Then cite ' + other + '.';
  await openWord(page, [text], true);
  await page.locator('[data-wact=toggle-num]').first().check();
  const quick = await download(page);
  await runPaletteAction(page, 'Writer Pro');
  await page.locator('#aos-w-docx-in').setInputFiles(documentFile([text]));
  const body = page.locator('#aos-w-body-ta');
  await expect(body).toHaveValue(text);
  await body.press('Control+a');
  await page.locator('#aos-w-match-docx').click();
  await expect(page.locator('#status-toast')).toContainText('Matched 1 imported citation.');
  const writer = await download(page, '[data-wexp=docx]');
  for (const output of [quick, writer]) {
    expect(output).toContain(marker);
    expect(output).toContain('How to Take Smart Notes');
    expect(output).not.toContain('Stochastic Shortest Path');
  }
  expect(quick).toContain('Then cite [1].');
  expect(pageErrors).toEqual([]);
});

for (const locator of [true, false]) test('competing inch marks require confirmation across ' +
  (locator ? 'a page locator' : 'a sentence break') + ' in Quick Word and Writer', async ({ page, pageErrors }) => {
    await start(page);
    const sample = locator ? '[@' + key + ', p. 4]' : marker;
    const text = (locator ? 'The instructions read "Use a 12" display ' : 'They wrote "Use a 12" display. Follow the example ') +
      sample + ' in Trial 2" and cite ' + other + '.';
    await openWord(page, [text], true);
    await page.locator('[data-wact=toggle-num]').first().check();
    const warnings = page.locator('[data-ww-warnings]');
    await expect(warnings).toContainText('1 to check');
    await page.locator('[data-wact=save-docx]').first().click();
    await expect(page.locator('#status-toast')).toContainText('part of a quotation');
    await warnings.click();
    await page.locator('[data-ww-review]').first().click();
    await expect(page.locator('#ww-review blockquote')).toContainText(sample + ' in Trial 2');
    await page.locator('[data-ww-choice=literal]').click();
    await expect(warnings).toBeHidden();
    const quick = await download(page);
    expect(quick).toContain('and cite [1].');
    await runPaletteAction(page, 'Writer Pro');
    await page.locator('#aos-w-docx-in').setInputFiles(documentFile([text]));
    const body = page.locator('#aos-w-body-ta');
    await expect(body).toHaveValue(text);
    await body.press('Control+a');
    const dialog = page.waitForEvent('dialog');
    const action = page.locator('#aos-w-match-docx').click();
    const prompt = await dialog;
    const message = prompt.message();
    await prompt.dismiss();
    await action;
    expect(message).toContain(sample + ' in Trial 2');
    expect(message).toContain('Stochastic Shortest Path');
    await expect(page.locator('#status-toast')).toContainText('Matched 1 imported citation.');
    const writer = await download(page, '[data-wexp=docx]');
    for (const output of [quick, writer]) {
      expect(output).toContain(sample);
      expect(output).toContain('How to Take Smart Notes');
      expect(output).not.toContain('Stochastic Shortest Path');
    }
    expect(pageErrors).toEqual([]);
  });

for (const accept of [false, true]) test('a late closing quote rechecks automatic matches and lets the author ' +
  (accept ? 'approve the citation' : 'keep the example literal'), async ({ page, pageErrors }) => {
    await start(page);
    await runPaletteAction(page, 'Open Built-In Word');
    await page.locator('[data-wact=toggle-num]').first().check();
    const sample = '[@' + key + ', p. 4]';
    const opening = 'The instructions read "Use a 12" display ' + sample + ' in Trial 2';
    const closing = '" and cite ' + other + '.';
    await field(page).fill(opening);
    await savedText(page).toBe(opening);
    const warnings = page.locator('[data-ww-warnings]');
    await expect(warnings).toBeHidden();
    expect((await draft(page)).blocks[0].formatted[0].docIds).toEqual(['doc-fsrs']);
    await field(page).press('Control+End');
    await page.keyboard.insertText(closing);
    await savedText(page).toBe(opening + closing);
    await expect(warnings).toContainText('1 to check');
    await page.locator('[data-wact=save-docx]').first().click();
    await expect(page.locator('#status-toast')).toContainText('part of a quotation');
    await warnings.click();
    await page.locator('[data-ww-review]').first().click();
    await expect(page.locator('#ww-review blockquote')).toContainText(sample + ' in Trial 2');
    await expect(page.locator('#ww-review')).toContainText('Stochastic Shortest Path');
    await page.locator(accept ? '[data-ww-choice=current]' : '[data-ww-choice=literal]').click();
    await expect(warnings).toBeHidden();
    const output = await download(page);
    expect(output).toContain(accept ? 'display [1, page 4] in Trial 2' : 'display ' + sample + ' in Trial 2');
    expect(output).toContain(accept ? 'and cite [2].' : 'and cite [1].');
    expect(output.includes('Stochastic Shortest Path')).toBe(accept);
    expect(output).toContain('How to Take Smart Notes');
    expect(pageErrors).toEqual([]);
  });

test('inch marks preserve both citations and a quotation ending in a number stays literal', async ({ page, pageErrors }) => {
  await start(page);
  const measurements = 'Participants used 12" displays ' + marker + ' and 24" displays ' + other + '.';
  const example = '"See ' + marker + ' in chapter 12" then cite ' + other + '.';
  await openWord(page, [measurements, example], true);
  const saved = await draft(page);
  expect(saved.blocks[0].formatted).toMatchObject([{ docIds: ['doc-fsrs'] }, { docIds: ['doc-epub-book'] }]);
  expect(saved.blocks[1].formatted).toMatchObject([{ docIds: ['doc-epub-book'] }]);
  await page.locator('[data-wact=toggle-num]').first().check();
  const output = await download(page);
  expect(output).toContain('displays [1] and 24');
  expect(output).toContain('displays [2].');
  expect(output).toContain('See ' + marker + ' in chapter 12');
  expect(output).toContain('then cite [2].');
  expect(output).toContain('How to Take Smart Notes');
  expect(output).toContain('Stochastic Shortest Path');
  expect(pageErrors).toEqual([]);
});

for (const possessive of [false, true]) test('Writer matches real citations beyond imported paragraph quotes and leaves the example in both DOCX files' +
  (possessive ? ' with a plural possessive' : ''),
  async ({ page, pageErrors }) => {
    await start(page);
    await runPaletteAction(page, 'Writer Pro');
    const lines = possessive
      ? ['The editors wrote ‘The reviewers’ instructions say', marker + ' is an example.’ Then cite ' + other + '.']
      : ['Instructions said “Use the abbreviation', marker + ' in the text.” Then cite ' + other + '.'];
    await page.locator('#aos-w-docx-in').setInputFiles(documentFile(lines));
    const body = page.locator('#aos-w-body-ta');
    await expect(body).toHaveValue(lines.join('\n\n'));
    await body.press('Control+a');
    await page.locator('#aos-w-match-docx').click();
    await expect(page.locator('#status-toast')).toContainText('Matched 1 imported citation.');
    const source = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).writer.bindings, office);
    expect(source).toMatchObject([{ docId: 'doc-epub-book' }]);
    const writer = await download(page, '[data-wexp=docx]');
    await page.locator('#aos-w-push-word').click();
    await expect(page.locator('[data-ww-count]').first()).toContainText('1 source');
    const quick = await download(page);
    for (const output of [writer, quick]) {
      expect(output).toContain(marker);
      expect(output).toContain('How to Take Smart Notes');
      expect(output).not.toContain('Stochastic Shortest Path');
    }
    expect(pageErrors).toEqual([]);
  });

test('Writer asks about an uncertain possessive before matching a possible quoted example', async ({ page, pageErrors }) => {
  await start(page);
  await runPaletteAction(page, 'Writer Pro');
  const lines = ['The editors wrote ‘The reviewers’ instructions say', marker + ' is an example. Then cite ' + other + '.'];
  await page.locator('#aos-w-docx-in').setInputFiles(documentFile(lines));
  const body = page.locator('#aos-w-body-ta');
  await expect(body).toHaveValue(lines.join('\n\n'));
  for (const allow of [false, true]) {
    await body.press('Control+a');
    const dialog = page.waitForEvent('dialog');
    const action = page.locator('#aos-w-match-docx').click();
    const prompt = await dialog;
    const message = prompt.message();
    if (allow) await prompt.accept();
    else await prompt.dismiss();
    await action;
    expect(message).toContain(marker);
    expect(message).toContain('Stochastic Shortest Path');
    await expect(page.locator('#status-toast')).toContainText('Matched 1 imported citation.');
    await expect.poll(async () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).writer.bindings?.length, office))
      .toBe(allow ? 2 : 1);
    const output = await download(page, '[data-wexp=docx]');
    expect(output.includes(marker)).toBe(!allow);
    expect(output.includes('Stochastic Shortest Path')).toBe(allow);
  }
  expect(pageErrors).toEqual([]);
});

test('Inspector rename preserves unmatched external TeX lists throughout save and download', async ({ page, pageErrors }) => {
  await start(page);
  const lines = ['Methods \\cite{' + key + ',ahrens2022smart}.', 'Appendix ' + marker];
  await openWord(page, lines, false);
  await rename(page);
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(field(page)).toHaveValue(lines[0]);
  await savedText(page).toBe(lines[0]);
  await savedText(page, 1).toBe(lines[1]);
  const output = await download(page);
  for (const line of lines) expect(output).toContain(line);
  expect(output).not.toMatch(/Changed2025|References/);
  expect(pageErrors).toEqual([]);
});

test('a verbatim environment spans imported blocks through InCite, Inspector and DOCX download', async ({ page, pageErrors }) => {
  await start(page);
  const lines = ['\\begin{verbatim}', 'Example {' + key + '} and ' + marker, '\\cite{' + key + ',ahrens2022smart}',
    '\\end{verbatim}', 'Then cite ' + other + '.', '“Type \\begin{verbatim} at the start.”',
    'Between instructions ' + other + '.', '“Close with \\end{verbatim} when done.”'];
  await openWord(page, lines, true);
  await expect(page.locator('[data-ww-count]')).toContainText('1 source');
  expect(await download(page)).toContain(lines[1]);
  await runPaletteAction(page, 'Open Qiqqa InCite Citation Manager');
  await clickToolbarButton(page, '#inc-reformat');
  await expect(page.locator('#status-toast')).toContainText('No changes.');
  await rename(page);
  await runPaletteAction(page, 'Open Built-In Word');
  await page.locator('[data-wact=toggle-num]').first().check();
  const output = await download(page);
  for (const line of lines.slice(0, 4)) expect(output).toContain(line);
  expect(output).toContain('Then cite [1].');
  expect(output).toContain('Between instructions [1].');
  expect(output).not.toMatch(/Changed2025|Stochastic Shortest Path/);
  expect(pageErrors).toEqual([]);
});

test('inline verbatim quotes and options preserve neighboring citations and standalone placeholders', async ({ page, pageErrors }) => {
  await start(page);
  const tag = '{' + key + '}';
  const example = '\\Verb[showspaces=true]|' + tag + '|, \\texttt ' + tag;
  await openWord(page, ['Read \\verb|"| before ' + marker + ' and \\verb|"|, then ' + other + '.', example + ' and ' + tag + '.'], true);
  await expect(page.locator('[data-ww-count]')).toContainText('2 sources');
  await page.locator('[data-wact=toggle-num]').first().check();
  const output = await download(page);
  expect(output).toContain(' before [1] and ');
  expect(output).toContain('then [2].');
  await runPaletteAction(page, 'Open Qiqqa InCite Citation Manager');
  await clickToolbarButton(page, '#inc-reformat');
  await savedText(page, 1).toContain(marker + '.');
  expect((await draft(page)).blocks[1].text).toContain(example + ' and ');
  expect((await draft(page)).blocks[1].formatted).toHaveLength(1);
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

for (const multiline of [false, true]) test('temporarily quoting a linked project citation keeps its paper through Writer and Quick Word in ' +
  (multiline ? 'two paragraphs' : 'one paragraph'),
  async ({ page, pageErrors }) => {
    await start(page);
    await runPaletteAction(page, 'Research Studio · Project draft');
    const editor = page.getByLabel('Project draft');
    const prior = 'Before. ' + marker + ' (p. 7)';
    await editor.fill(prior);
    await page.locator('[data-rw-preview]').click();
    await expect(page.locator('.rs-writing-preview [data-rw-open]')).toHaveCount(1);
    await page.locator('[data-rw-edit]').click();
    const quoted = '“' + (multiline ? prior.replace('Before. ', 'Before.\n') : prior) + '”';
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
    await expect(paragraph).toHaveValue(quoted.split('\n').at(-1)!);
    const origin = async () => (await draft(page)).blocks?.at(-1)?.formatted?.[0]?.source;
    await expect.poll(origin).toMatchObject({ docId: 'doc-fsrs', page: 7 });
    if (multiline) {
      const opening = page.locator('[data-wblock]').nth(-2);
      await expect(opening).toHaveValue('“Before.');
      await opening.press('Control+Home');
      await opening.press('Delete');
      await expect(page.locator('[data-ww-warnings]')).toContainText('1 to check');
    }
    await paragraph.fill('Revised. ' + marker + ' (p. 8) next.');
    await expect.poll(async () => (await draft(page)).blocks?.at(-1)?.text).toBe('Revised. ' + marker + ' (p. 8) next.');
    await expect(page.locator('[data-ww-warnings]')).toContainText('1 to check');
    await page.locator('[data-wact=save-docx]').first().click();
    await expect(page.locator('#status-toast')).toContainText('Check @' + key);
    await page.locator('[data-ww-warnings]').click();
    await page.locator('[data-ww-review]').first().click();
    await expect(page.locator('#ww-review')).toContainText('Stochastic Shortest Path');
    await expect(page.locator('#ww-review')).toContainText('Machine Learning Framework');
    await expect(page.locator('[data-ww-locator]')).toHaveValue('8');
    await page.locator('[data-ww-choice=original]').click();
    await expect.poll(origin).toMatchObject({ docId: 'doc-fsrs', page: 8 });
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
  await expect.poll(async () => (await draft(page)).blocks?.[0]?.formatted?.[0]?.cluster?.items?.[0]?.prefix).toBe('see “Results”');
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
