import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { buildZip, readZip } from '../src/ooxml_zip';
import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';

const storage = 'folio_word_doc_v8:default';
const part = 'word/document.xml';
const marker = '[@ye2022stochastic]';
const paper = '[@ahrens2022smart]';
const xml = (body: string) => Buffer.from(buildZip([{ name: part, data:
  '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    body + '</w:body></w:document>' }]));
const paragraph = (text: string) => '<w:p><w:r><w:t>' + text + '</w:t></w:r></w:p>';
const draft = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), storage);
const field = (page: Page, i = 0) => page.locator('[data-wblock="' + i + '"]').first();

async function open(page: Page, buffer: Buffer) {
  const picker = page.waitForEvent('filechooser');
  await page.locator('[data-wact=open-docx]').first().click();
  await (await picker).setFiles({ name: 'Manuscript.docx', buffer,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
async function download(page: Page) {
  const download = page.waitForEvent('download');
  await page.locator('[data-wact=save-docx]').first().click();
  const buffer = await readFile(await (await download).path());
  const source = new TextDecoder().decode((await readZip(buffer)).get(part));
  return { buffer, source };
}
async function start(page: Page) {
  await boot(page);
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(field(page)).toBeVisible();
}
async function incite(page: Page, text: string, withLocator = false) {
  // InCite also copies its label. Keep that side effect inside the test.
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await start(page);
  await field(page).fill(text);
  await expect.poll(async () => (await draft(page))?.blocks[0]?.text).toBe(text);
  await runPaletteAction(page, 'Open Qiqqa InCite Citation Manager');
  await clickToolbarButton(page, '#inc-style-menu');
  await page.getByText('IEEE Transactions ([1] Numeric)', { exact: true }).last().click();
  if (withLocator) {
    await page.locator('[data-inc-edit-cluster="doc-fsrs"]').first().click();
    await page.locator('#clus-loc-val').fill('7');
    await page.locator('#clus-apply-btn').click();
  } else await page.locator('[data-inc-quick-cite="doc-fsrs"]').first().click();
  await expect.poll(async () => (await draft(page)).blocks[0].text).toContain(marker);
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(field(page)).toHaveValue(text + (withLocator ? ' [1, page 7] ' : ' [1] ') + marker);
}
async function insertSource(page: Page, search: string) {
  await page.locator('[data-ww-cite]').first().click();
  await page.locator('[data-ww-query]').first().fill(search);
  await page.locator('[data-ww-insert]').first().click();
}
async function select(page: Page, start: number, end: number) {
  await field(page).focus();
  await field(page).evaluate((el, [a, b]) => (el as HTMLTextAreaElement).setSelectionRange(a, b), [start, end]);
}

test('deleting either identical marker keeps the origin of its surviving sibling through undo and redo', async ({ page, pageErrors }) => {
  await start(page);
  await open(page, xml(paragraph(marker)));
  await page.locator('[data-ww-replace]').click();
  await expect(field(page)).toHaveValue(marker);
  await field(page).press('Control+Home');
  await insertSource(page, 'ye2022stochastic');
  const both = marker + ' ' + marker;
  await expect(field(page)).toHaveValue(both);
  await select(page, 0, marker.length + 1);
  await field(page).press('Backspace');
  await expect(field(page)).toHaveValue(marker);
  await expect.poll(async () => (await draft(page)).blocks[0].captured).toEqual([{ start: 0, text: marker }]);
  await expect(page.locator('[data-ww-count]')).toContainText('0 sources');
  await field(page).press('Control+z');
  await expect(field(page)).toHaveValue(both);
  await field(page).press('Control+y');
  await expect(field(page)).toHaveValue(marker);
  expect((await download(page)).source).toContain(marker);
  await field(page).press('Control+z');
  await select(page, marker.length, both.length);
  await field(page).press('Delete');
  await expect(field(page)).toHaveValue(marker);
  await expect.poll(async () => (await draft(page)).blocks[0].formatted[0]?.docIds).toEqual(['doc-fsrs']);
  await expect(page.locator('[data-ww-count]')).toContainText('1 source');
  expect((await download(page)).source).not.toContain(marker);
  expect(pageErrors).toEqual([]);
});

test('InCite identifiers and custom locator survive deleting the entire paragraph and browser undo', async ({ page, pageErrors }) => {
  await incite(page, 'Text.', true);
  const original = (await draft(page)).blocks[0];
  for (let i = 0; i < 2; i++) {
    if (i === 0) {
      await field(page).press('Control+a');
      await field(page).press('Backspace');
    } else await field(page).press('Control+y');
    await expect(field(page)).toHaveValue('');
    await field(page).press('Control+z');
    await expect(field(page)).toHaveValue(original.text);
    await expect.poll(async () => (await draft(page)).blocks[0]).toEqual(original);
  }
  const { source } = await download(page);
  expect(source).toContain('Text. [1, page 7]</w:t>');
  expect(source).not.toContain(marker);
  expect(pageErrors).toEqual([]);
});

test('unmatched headings and examples stay literal after removing quotes or a code delimiter', async ({ page, pageErrors }) => {
  await start(page);
  const heading = 'Outside ' + marker;
  await open(page, xml('<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>' + heading + '</w:t></w:r></w:p>' +
    paragraph('“' + marker + '”') + paragraph('&#96;' + paper + '&#96;')));
  await expect(page.locator('[data-ww-resolve]')).not.toBeChecked();
  await page.locator('[data-ww-append]').click();
  for (const index of [2, 3]) {
    await field(page, index).press('Control+Home');
    await field(page, index).press('Delete');
  }
  await expect(page.locator('[data-ww-count]')).toContainText('0 sources');
  await page.locator('[data-wact=toggle-num]').check();
  const { source } = await download(page);
  expect(source).toContain(heading);
  expect(source.split(marker)).toHaveLength(3);
  expect(source).toContain(paper);
  expect(source).not.toContain('References');
  expect(pageErrors).toEqual([]);
});

test('partial XML and unsupported-only imports cannot offer a replacement', async ({ page, pageErrors }) => {
  await start(page);
  await field(page).fill('Keep this paragraph');
  await open(page, xml(paragraph('before') + '<w:p></w:r>' + paragraph('after')));
  await expect(page.locator('#status-toast')).toContainText('XML is damaged');
  await expect(page.locator('#ww-open')).toHaveCount(0);
  await open(page, xml('<w:p><w:r><w:drawing/></w:r></w:p>'));
  await expect(page.locator('#status-toast')).toContainText('No supported paragraphs');
  await expect(page.locator('#ww-open')).toHaveCount(0);
  await expect(field(page)).toHaveValue('Keep this paragraph');
  expect((await draft(page)).blocks[0].text).toBe('Keep this paragraph');
  expect(pageErrors).toEqual([]);
});

test('Word reads visible ranges and their real tabs and keeps heading styles H4–H9 in the downloaded file', async ({ page, pageErrors }) => {
  await start(page);
  const content = '<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="700"/></w:tabs></w:pPr>' +
    '<w:r><w:t>10</w:t><w:noBreakHyphen/></w:r><w:del><w:r><w:t>13</w:t><w:br/></w:r></w:del>' +
    '<w:r><w:rPr><w:vanish/></w:rPr><w:t>14</w:t></w:r>' +
    '<w:ins><w:hyperlink><w:r><w:t>12</w:t><w:tab/><w:t>out</w:t><w:softHyphen/><w:t>come</w:t></w:r></w:hyperlink></w:ins></w:p>';
  const levels = [4, 5, 6, 7, 8, 9];
  const headings = levels.map((n) => '<w:p><w:pPr><w:pStyle w:val="Heading' + n + '"/></w:pPr><w:r><w:t>H' + n + '</w:t></w:r></w:p>');
  await open(page, xml(content + '<w:tbl><w:tr><w:tc>' + content + '</w:tc></w:tr></w:tbl>' + headings.join('')));
  await page.locator('[data-ww-replace]').click();
  const expected = '10\u201112\tout\u00adcome';
  await expect(field(page)).toHaveValue(expected);
  await expect(page.locator('[data-wtbl-col="0"]')).toHaveValue(expected);
  const { buffer, source } = await download(page);
  const styles = new TextDecoder().decode((await readZip(buffer)).get('word/styles.xml'));
  expect(source.match(/10\u201112<\/w:t><w:tab\/>/g)).toHaveLength(2);
  for (const n of levels) {
    expect(source).toContain('w:pStyle w:val="Heading' + n + '"');
    const style = styles.split('<w:style ').find((s) => s.includes('w:styleId="Heading' + n + '"'));
    expect(style).toContain('w:outlineLvl w:val="' + (n - 1) + '"');
  }
  await open(page, buffer);
  await page.locator('[data-ww-replace]').click();
  await expect(page.locator('[data-wact=doc-title]')).toBeFocused();
  await expect(field(page)).toHaveValue(expected);
  await expect(page.locator('[data-wtbl-col="0"]')).toHaveValue(expected);
  expect(pageErrors).toEqual([]);
});

test('content controls keep visible blocks and wrapped table rows in order through two DOCX imports', async ({ page, pageErrors }) => {
  await start(page);
  const control = (text: string) => '<w:sdt><w:sdtPr>' + paragraph('Property') +
    '</w:sdtPr><w:sdtContent>' + text + '</w:sdtContent></w:sdt>';
  const cell = (text: string) => '<w:tc>' + paragraph(text) + '</w:tc>';
  const table = '<w:tbl>' + control('<w:tr>' + control(cell('Visible cell')) + cell('Next cell') + '</w:tr>') + '</w:tbl>';
  const result = 'The primary endpoint FAILED.';
  let buffer = xml(paragraph('Introduction') + control(paragraph(result) +
    '<w:del>' + paragraph('Deleted') + '</w:del><w:customXml>' + table + '</w:customXml>' +
    '<w:ins>' + control(paragraph('Details')) + '</w:ins>') +
    '<w:moveFrom>' + paragraph('Moved') + '</w:moveFrom>' + paragraph('Conclusion'));
  for (let i = 0; i < 2; i++) {
    await open(page, buffer);
    await expect(page.locator('#ww-open')).toContainText('5 blocks');
    await page.locator('[data-ww-replace]').click();
    await expect(page.locator('[data-wact=doc-title]')).toBeFocused();
    const blocks = (await draft(page)).blocks;
    expect(blocks.map((b: { text?: string; rows?: string[][] }) => b.text ?? b.rows))
      .toEqual(['Introduction', result, [['Visible cell', 'Next cell']], 'Details', 'Conclusion']);
    const out = await download(page);
    expect(out.source.split(result)).toHaveLength(2);
    expect(out.source).not.toMatch(/Property|Deleted|Moved/);
    buffer = out.buffer;
  }
  expect(pageErrors).toEqual([]);
});

test('table editing preserves runs, paragraph breaks, blank titles, whitespace and literal bullet characters', async ({ page, pageErrors }) => {
  await start(page);
  await open(page, xml('<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>A heading</w:t></w:r></w:p>' +
    '<w:p/><w:p><w:pPr><w:pStyle w:val="ListBullet"/></w:pPr><w:r><w:t>• Literal</w:t></w:r></w:p>' +
    '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r><w:r><w:t>2</w:t></w:r></w:p>' + paragraph('34') +
    '</w:tc><w:tc><w:p><w:r><w:br/><w:t>  x</w:t><w:tab/><w:t>y  </w:t><w:cr/></w:r></w:p></w:tc></w:tr></w:tbl>'));
  await page.locator('[data-ww-replace]').click();
  const cell = page.getByRole('textbox', { name: 'Table block 4, row 1, column 1' });
  await expect(cell).toHaveValue('12\n34');
  await cell.press('Control+End');
  await cell.press('x');
  await expect(cell).toHaveValue('12\n34x');
  const { source, buffer } = await download(page);
  expect(source).toContain('12</w:t><w:br/><w:t xml:space="preserve">34x');
  expect(source).not.toContain('Manuscript');
  await open(page, buffer);
  await page.locator('[data-ww-replace]').click();
  await expect(page.locator('[data-wact=doc-title]')).toBeFocused();
  await expect(page.locator('[data-wact=doc-title]')).toHaveValue('');
  await expect(field(page, 1)).toHaveValue('');
  await expect(field(page, 2)).toHaveValue('• Literal');
  await expect(cell).toHaveValue('12\n34x');
  await expect(page.locator('[data-wtbl-col="1"]')).toHaveValue('\n  x\ty  \n');
  expectAccessible(await audit(page), 'Multiline Word cells');
  expect(pageErrors).toEqual([]);
});

test('editable exchange removes only verified labels, leaves authored numbers and offers an exact text copy', async ({ page, pageErrors }) => {
  await incite(page, 'Rating [1].');
  await page.locator('[data-wact=toggle-csl]').uncheck();
  const markers = page.locator('[data-wact=toggle-markers]');
  await expect(markers).toBeChecked();
  expectAccessible(await audit(page), 'Editable marker export');
  const { source, buffer } = await download(page);
  expect(source).toContain('Rating [1]. ' + marker);
  await markers.uncheck();
  expect((await download(page)).source).toContain('Rating [1]. [1] ' + marker);
  await open(page, buffer);
  await page.locator('[data-ww-resolve]').check();
  await page.locator('[data-ww-replace]').click();
  await expect(field(page)).toHaveValue('Rating [1]. ' + marker);
  await page.locator('[data-wact=toggle-csl]').check();
  await page.locator('[data-wact=toggle-num]').check();
  expect((await download(page)).source).toContain('Rating [1]. [1]</w:t>');
  expect(pageErrors).toEqual([]);
});

test('moving a block renumbers visible InCite labels, and author–year export keeps the locator without old numbers', async ({ page, pageErrors }) => {
  await incite(page, 'First.', true);
  await page.locator('[data-wact=add-p]').click();
  await field(page, 1).fill('Next. ' + paper);
  await page.locator('[data-wmove="1:-1"]').click();
  await expect(field(page, 1)).toHaveValue('First. [2, page 7] ' + marker);
  await page.locator('[data-wact=csl-preview]').click();
  await expect(page.locator('.word-csl-bib-entry').first()).toContainText('[1]');
  await expect(page.locator('.word-csl-bib-entry').last()).toContainText('[2]');
  await page.locator('[data-wact=toggle-num]').uncheck();
  await expect(field(page, 1)).toHaveValue(/First\. \(.*2022, p\. 7\) \[@ye/);
  const { source } = await download(page);
  expect(source).toMatch(/First\. \(.*2022, p\. 7\)<\/w:t>/);
  expect(source).not.toMatch(/\[[12][,\]]/);
  await page.reload();
  await expect(page.locator('#sp-btn-research').first()).toBeAttached();
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(page.locator('[data-wact=toggle-num]')).not.toBeChecked();
  await expect(field(page, 1)).toHaveValue(/2022, p\. 7/);
  expect(pageErrors).toEqual([]);
});

test('native copy, cut and paste preserve complete generated labels, locators and literal examples', async ({ page, pageErrors }) => {
  await incite(page, 'Text.', true);
  const text = 'Text. [1, page 7] ' + marker;
  await field(page).press('Control+a');
  await field(page).press('Control+c');
  await page.locator('[data-wact=add-p]').click();
  await field(page, 1).press('Control+v');
  await expect(field(page, 1)).toHaveValue(text);
  await expect.poll(async () => (await draft(page)).blocks[1]?.formatted?.[0]?.cluster?.items[0].locatorValue).toBe('7');
  await field(page, 1).press('Control+a');
  await field(page, 1).press('Control+x');
  await expect(field(page, 1)).toHaveValue('');
  await field(page, 1).press('Control+v');
  await expect(field(page, 1)).toHaveValue(text);
  expect((await download(page)).source.split('Text. [1, page 7]</w:t>')).toHaveLength(3);
  await open(page, xml(paragraph(marker)));
  await page.locator('[data-ww-replace]').click();
  await expect(field(page)).toHaveValue(marker);
  await field(page).press('Control+a');
  await field(page).press('Control+c');
  await page.locator('[data-wact=add-p]').click();
  await field(page, 1).press('Control+v');
  await expect(field(page, 1)).toHaveValue(marker);
  await expect.poll(async () => (await draft(page)).blocks[1]?.captured).toEqual([{ start: 0, text: marker }]);
  expect((await download(page)).source.split(marker)).toHaveLength(3);
  expect(pageErrors).toEqual([]);
});

test('typing an earlier source in the same paragraph and undoing keeps the later label attached', async ({ page, pageErrors }) => {
  await incite(page, 'Text.', true);
  await field(page).press('Control+Home');
  await page.keyboard.insertText(paper + ' ');
  await expect(field(page)).toHaveValue(paper + ' Text. [2, page 7] ' + marker);
  await field(page).press('Control+z');
  await expect(field(page)).toHaveValue('Text. [1, page 7] ' + marker);
  await field(page).press('Control+y');
  await expect(field(page)).toHaveValue(paper + ' Text. [2, page 7] ' + marker);
  const { source } = await download(page);
  expect(source).toContain('[1] Text. [2, page 7]</w:t>');
  expect(pageErrors).toEqual([]);
});

test('two InCite blocks switch numbers immediately and agree with the reordered reference preview', async ({ page, pageErrors }) => {
  await incite(page, 'First.');
  await page.locator('[data-wact=add-p]').click();
  await field(page, 1).fill('Second.');
  await expect.poll(async () => (await draft(page)).blocks[1]?.text).toBe('Second.');
  await runPaletteAction(page, 'Open Qiqqa InCite Citation Manager');
  await page.locator('[data-inc-quick-cite="doc-epub-book"]').first().click();
  await expect.poll(async () => (await draft(page)).blocks[1].text).toBe('Second. [2] ' + paper);
  await runPaletteAction(page, 'Open Built-In Word');
  await page.locator('[data-wmove="1:-1"]').click();
  await expect(field(page)).toHaveValue('Second. [1] ' + paper);
  await expect(field(page, 1)).toHaveValue('First. [2] ' + marker);
  await page.locator('[data-wact=csl-preview]').click();
  await expect(page.locator('.word-csl-bib-entry').first()).toHaveText(/^\[1\].*How to Take Smart Notes/);
  await expect(page.locator('.word-csl-bib-entry').last()).toHaveText(/^\[2\].*Stochastic Shortest Path/);
  expect(pageErrors).toEqual([]);
});

test('two split panes share live fields and reject stale input after replacing the document', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Split Studio');
  await page.locator('#btn-split-pdf-word').click();
  await page.locator('[data-pkind]').first().selectOption('word');
  const panes = page.locator('.split-pane-body .ww-root');
  await expect(panes).toHaveCount(2);
  const left = panes.first(), right = panes.last();
  const old = await right.locator('[data-wblock="0"]').elementHandle();
  await left.locator('[data-wblock="0"]').fill('First ' + marker);
  await expect(right.locator('[data-wblock="0"]')).toHaveValue('First ' + marker);
  await old!.evaluate((node: HTMLTextAreaElement) => {
    node.value = 'Stale edit';
    node.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  });
  await right.locator('[data-wblock="0"]').press('Control+End');
  await page.keyboard.insertText(' again');
  await expect(left.locator('[data-wblock="0"]')).toHaveValue('First ' + marker + ' again');
  await expect.poll(async () => (await draft(page))?.blocks[0]?.formatted?.[0]?.docIds).toEqual(['doc-fsrs']);
  await left.locator('[data-wact=doc-title]').fill('Before replacement');
  await expect(right.locator('[data-wact=doc-title]')).toHaveValue('Before replacement');
  await right.locator('[data-wact=toggle-num]').check();
  await expect(left.locator('[data-wact=toggle-num]')).toBeChecked();
  await left.locator('[data-wact=add-table]').click();
  await right.locator('[data-wtbl-row="1"][data-wtbl-col="1"]').fill('20\u201122');
  await expect(left.locator('[data-wtbl-row="1"][data-wtbl-col="1"]')).toHaveValue('20\u201122');
  const staleTitle = await right.locator('[data-wact=doc-title]').elementHandle();
  const staleDelete = await right.locator('[data-wdel="0"]').elementHandle();
  await open(page, xml(paragraph('Imported ' + paper) + paragraph('Second block')));
  await page.locator('[data-ww-replace]').click();
  await expect(right.locator('[data-wblock="0"]')).toHaveValue('Imported ' + paper);
  await staleTitle!.evaluate((node: HTMLTextAreaElement) => {
    node.value = 'Stale title';
    node.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await staleDelete!.evaluate((node: HTMLElement) => node.click());
  await right.locator('[data-wblock="0"]').press('Control+End');
  await page.keyboard.insertText(' kept');
  await expect(left.locator('[data-wblock="0"]')).toHaveValue('Imported ' + paper + ' kept');
  await expect.poll(async () => (await draft(page))?.blocks[0]?.text).toBe('Imported ' + paper + ' kept');
  const saved = await draft(page);
  expect(saved.title).toBe('');
  expect(saved.blocks[1].text).toBe('Second block');
  expect(saved.blocks[0].captured).toEqual([{ start: 9, text: paper }]);
  await page.reload();
  await expect(page.locator('#sp-btn-research').first()).toBeAttached();
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(field(page)).toHaveValue('Imported ' + paper + ' kept');
  expect(pageErrors).toEqual([]);
});

test('Annotation Report saves a separate filtered DOCX and leaves the current manuscript unchanged', async ({ page, pageErrors }) => {
  await start(page);
  await page.locator('[data-wact=doc-title]').fill('Unrelated manuscript');
  await field(page).fill('Keep this ' + marker);
  await expect.poll(async () => (await draft(page))?.blocks[0]?.formatted?.[0]?.docIds).toEqual(['doc-fsrs']);
  const before = await draft(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await clickToolbarButton(page, '#lc-btn-report');
  await page.locator('#ar-abs').uncheck();
  await page.locator('#ar-generate').click();
  await expect(page.getByText('Word export saves a separate text report.', { exact: false })).toBeVisible();
  const file = page.waitForEvent('download');
  await clickToolbarButton(page, '#rep-word');
  const report = await file;
  expect(report.suggestedFilename()).toBe('Qiqqa_Annotation_Report.docx');
  const bytes = await readFile(await report.path());
  const source = new TextDecoder().decode((await readZip(bytes)).get(part));
  expect(source).toContain('Qiqqa Annotation Report');
  expect(source).toContain('Stochastic Shortest Path');
  expect(source).not.toContain('Abstract:');
  expect(source).not.toContain('Unrelated manuscript');
  expect(await draft(page)).toEqual(before);
  await page.reload();
  await expect(page.locator('#sp-btn-research').first()).toBeAttached();
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(field(page)).toHaveValue('Keep this ' + marker);
  await expect(page.locator('[data-wact=doc-title]')).toHaveValue('Unrelated manuscript');
  expect(pageErrors).toEqual([]);
});

test('review of a stale style change retains newer text and recomputes labels in the chosen style', async ({ page, pageErrors }) => {
  await incite(page, 'Text.', true);
  const peer = await page.context().newPage();
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  peer.on('pageerror', (error) => pageErrors.push(error.message));
  try {
    await peer.goto('/?view=pane&kind=word&lib=default&folioLibrary=default');
    await expect(peer.locator('[data-wact=toggle-num]')).toBeChecked();
    await page.locator('[data-wact=doc-title]').fill('New title');
    await field(page).press('Control+End');
    await page.keyboard.insertText(' Newer text.');
    await expect.poll(async () => (await draft(page))?.blocks[0]?.text).toContain('Newer text.');
    await peer.locator('[data-wact=toggle-num]').uncheck();
    await expect(peer.locator('[data-unsaved-file=word]')).toBeVisible();
    await peer.reload();
    await peer.locator('[data-review]').click();
    await expect(peer.locator('#office-compare')).toContainText('Numeric citations');
    await peer.getByRole('button', { name: 'Save reviewed changes' }).click();
    await expect(peer.locator('[data-unsaved-file=word]')).not.toBeVisible();
    await expect(peer.locator('[data-wact=toggle-num]')).not.toBeChecked();
    await expect(peer.locator('[data-wact=doc-title]')).toHaveValue('New title');
    await expect(field(peer)).toHaveValue(/2022, p\. 7\) \[@ye2022stochastic\] Newer text\.$/);
    expect((await draft(peer)).numeric).toBe(false);
    expect((await download(peer)).source).toContain('2022, p. 7) Newer text.');
  } finally {
    await peer.close();
  }
  expect(pageErrors).toEqual([]);
});

test('one Undo after 104 consecutive keys restores literal examples and their exact origin', async ({ page, pageErrors }) => {
  await start(page);
  const text = 'Example ' + marker;
  await open(page, xml(paragraph(text)));
  await page.locator('[data-ww-replace]').click();
  await expect(field(page)).toHaveValue(text);
  const original = (await draft(page)).blocks[0];
  await field(page).press('Control+a');
  await field(page).pressSequentially('x'.repeat(104));
  await expect(field(page)).toHaveValue('x'.repeat(104));
  for (let i = 0; i < 2; ++i) {
    if (i) {
      await field(page).press('Control+y');
      await expect(field(page)).toHaveValue('x'.repeat(104));
    }
    await field(page).press('Control+z');
    await expect(field(page)).toHaveValue(text);
    await expect.poll(async () => (await draft(page)).blocks[0]).toEqual(original);
  }
  const { source } = await download(page);
  expect(source).toContain(text);
  expect(source).not.toContain('References');
  expect(pageErrors).toEqual([]);
});

test('replacing a whole captured clip does not transfer its author to a shared marker suffix', async ({ page, pageErrors }) => {
  const text = 'A literal ' + marker + '.';
  await page.addInitScript(({ storage, text }) => {
    if (!localStorage.getItem(storage)) localStorage.setItem(storage, JSON.stringify({
      libraryId: 'default', title: '', blocks: [{ kind: 'paragraph', text,
        captured: [{ start: 0, text, source: { docId: 'doc-asreview', libraryId: 'default', page: 2 } }] }],
    }));
  }, { storage, text });
  await start(page);
  await field(page).press('Control+a');
  await page.keyboard.insertText('Author ' + marker + '.');
  await expect(page.locator('[data-ww-count]')).toContainText('1 source');
  const saved = (await draft(page)).blocks[0];
  expect(saved.captured).toBeUndefined();
  expect(saved.formatted[0].docIds).toEqual(['doc-fsrs']);
  expect((await download(page)).source).toContain('Stochastic Shortest Path');
  await field(page).press('Control+z');
  await expect(field(page)).toHaveValue(text);
  await expect.poll(async () => (await draft(page)).blocks[0].captured?.[0].source.docId).toBe('doc-asreview');
  expect(pageErrors).toEqual([]);
});

test('delimiter edits keep a reassigned key blocked until a user reviews both source titles', async ({ page, pageErrors }) => {
  const pair = '[@ye2022stochastic; @ahrens2022smart]';
  await page.addInitScript(({ storage, pair }) => {
    if (!localStorage.getItem(storage)) localStorage.setItem(storage, JSON.stringify({
      libraryId: 'default', title: '', blocks: [{ kind: 'paragraph', text: '“' + pair + '”',
        formatted: [{ start: 1, text: pair, markerOnly: true, keys: ['ye2022stochastic', 'ahrens2022smart'],
          docIds: ['doc-asreview', 'doc-epub-book'] }] }],
    }));
  }, { storage, pair });
  await start(page);
  await field(page).press('Control+Home');
  await field(page).press('Delete');
  await field(page).press('ArrowRight');
  await field(page).press('Space');
  await expect(page.locator('[data-ww-warnings]')).toContainText('1 to check');
  const saved = (await draft(page)).blocks[0];
  expect(saved.formatted[0].docIds[0]).toBe('doc-asreview');
  await page.locator('[data-wact=save-docx]').click();
  await expect(page.locator('#status-toast')).toContainText('Check @ye2022stochastic');
  await page.reload();
  await expect(page.locator('#sp-btn-research').first()).toBeAttached();
  await runPaletteAction(page, 'Open Built-In Word');
  await page.locator('[data-ww-warnings]').click();
  await page.locator('[data-ww-review]').first().press('Enter');
  await expect(page.locator('#ww-review')).toContainText('Stochastic Shortest Path');
  await expect(page.locator('[data-ww-choice=original]')).toBeEnabled();
  await page.locator('[data-ww-choice=current]').click();
  await expect(page.locator('[data-ww-warnings]')).toBeHidden();
  await expect.poll(async () => (await draft(page)).blocks[0]?.formatted[0]?.docIds).toEqual(['doc-fsrs', 'doc-epub-book']);
  expect((await download(page)).source).toContain('Stochastic Shortest Path');
  expect(pageErrors).toEqual([]);
});

test('reviewing a changed locator and a deleted separator prevents duplicate formatted labels', async ({ page, pageErrors }) => {
  await incite(page, 'Text.', true);
  const old = 'Text. [1, page 7] ' + marker;
  await select(page, old.indexOf('7'), old.indexOf('7') + 1);
  await field(page).press('8');
  await expect(field(page)).toHaveValue(old.replace('7]', '8]'));
  await expect(page.locator('[data-ww-warnings]')).toContainText('1 to check');
  await page.locator('[data-wact=save-docx]').click();
  await expect(page.locator('#status-toast')).toContainText('A citation label was edited');
  await field(page).press('Control+z');
  await expect(field(page)).toHaveValue(old);
  await expect(page.locator('[data-ww-warnings]')).toBeHidden();
  await field(page).press('Control+y');
  await page.locator('[data-ww-warnings]').click();
  await page.locator('[data-ww-review]').first().click();
  await expect(page.locator('#ww-review')).toContainText('page 8');
  await expect(page.locator('[data-ww-locator]')).toHaveValue('7');
  await page.locator('[data-ww-locator]').fill('8');
  expectAccessible(await audit(page), 'Locator review');
  await page.locator('[data-ww-choice=original]').click();
  await expect(page.locator('[data-ww-warnings]')).toBeHidden();
  await expect.poll(async () => (await draft(page)).blocks[0].formatted[0]?.cluster?.items[0].locatorValue).toBe('8');
  const output = await download(page);
  expect(output.source).toContain('Text. [1, page 8]</w:t>');
  expect(output.source).not.toContain('[1, page 8] [1]');
  const before = old.indexOf(marker);
  await select(page, before - 1, before);
  await field(page).press('Backspace');
  await expect(page.locator('[data-ww-warnings]')).toBeVisible();
  await page.locator('[data-ww-warnings]').click();
  await page.locator('[data-ww-review]').first().click();
  await page.locator('[data-ww-choice=original]').click();
  await expect(field(page)).toHaveValue(old.replace('7]', '8]'));
  expect((await download(page)).source).toContain('Text. [1, page 8]</w:t>');
  expect(pageErrors).toEqual([]);
});

test('a chart jump targets the selected occurrence for review and refuses a stale paragraph', async ({ page, pageErrors }) => {
  await start(page);
  await page.locator('[data-wact=toggle-num]').check();
  await field(page).fill('First. ' + marker);
  await page.locator('[data-wact=add-p]').click();
  await field(page, 1).fill('Second. ' + marker);
  const cite = page.locator('[data-ww-edit="0"]');
  const reveal = async () => {
    if (!await cite.isVisible()) await page.locator('[data-ww-toggle]').click();
    await expect(cite).toBeVisible();
  };
  await expect(page.locator('[data-ww-count]')).toContainText('1 source');
  await reveal();
  await page.locator('[data-ww-bin="1"]').click();
  await expect(field(page, 1)).toBeFocused();
  await reveal();
  await cite.click();
  await expect(page.locator('#ww-review')).toContainText('Block 2');
  await page.locator('[data-ww-locator]').fill('12');
  await page.locator('[data-ww-choice=original]').click();
  await expect(field(page, 1)).toHaveValue('Second. [1, page 12] ' + marker);
  await expect(field(page)).toHaveValue('First. ' + marker);
  const { source } = await download(page);
  expect(source).toContain('First. [1]</w:t>');
  expect(source).toContain('Second. [1, page 12]</w:t>');
  await reveal();
  await page.locator('[data-ww-bin="1"]').click();
  await field(page, 1).press('Control+Home');
  await field(page, 1).press('Space');
  await reveal();
  await cite.click();
  await expect(page.locator('#status-toast')).toContainText('selected citation changed');
  await expect(page.locator('#ww-review')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('Reformat Document distinguishes standalone placeholders from command arguments', async ({ page, pageErrors }) => {
  await start(page);
  const calls = '\\texttt{ye2022stochastic}, \\cite{ye2022stochastic}, \\cite[p. 2]{ye2022stochastic}, ' +
    '\\texttt\n{ye2022stochastic}, \\href{https://example.org} {ye2022stochastic}, \\verb|{ye2022stochastic}|';
  await field(page).fill(calls + ' and {ye2022stochastic}.');
  await expect.poll(async () => (await draft(page))?.blocks[0]?.text).toContain('and {ye2022stochastic}');
  await runPaletteAction(page, 'Open Qiqqa InCite Citation Manager');
  await clickToolbarButton(page, '#inc-reformat');
  await expect.poll(async () => (await draft(page)).blocks[0].text).toContain(marker + '.');
  expect((await draft(page)).blocks[0].formatted).toHaveLength(1);
  const saved = (await draft(page)).blocks[0].text;
  expect(saved).toContain(calls + ' and ');
  expect(saved).toContain(marker + '.');
  expect(pageErrors).toEqual([]);
});
