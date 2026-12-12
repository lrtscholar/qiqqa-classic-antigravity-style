import type { Page } from '@playwright/test';
import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';

const key = 'folio_word_doc_v8:default';
test.beforeEach(async ({ page }) => {
  await page.context().addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
});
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

async function editablePaper(page: Page) {
  await page.addInitScript((key) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({
      libraryId: 'default', title: 'Comparison & evidence', blocks: [
        { kind: 'heading', level: 1, text: 'Results' },
        { kind: 'paragraph', text: 'One [@ye2022stochastic] and two [@ahrens2022smart].', bold: true },
        { kind: 'paragraph', text: 'Another [@ye2022stochastic].' },
        { kind: 'quote', text: 'Quoted [@ye2022stochastic]' },
        { kind: 'table', rows: [['Measure', 'Condition'], ['1 < 2', 'A & B']] },
      ],
    }));
  }, key);
  await boot(page);
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(page.locator('.ww-root')).toBeVisible();
}
const selected = (page: Page) => page.evaluate(() => {
  const field = document.activeElement as HTMLTextAreaElement;
  return field?.value?.slice(field.selectionStart, field.selectionEnd);
});

test('source chart, repeated citations, keyboard search, outline and undo keep the paper editable', async ({ page, pageErrors }) => {
  await page.setViewportSize({ width: 1360, height: 860 });
  await editablePaper(page);
  const root = page.locator('.ww-root');
  await expect(root.locator('[data-ww-count]')).toContainText('2 sources');
  await root.locator('[data-ww-bin="1"]').click();
  expect(await selected(page)).toBe('[@ye2022stochastic]');
  await root.locator('[data-ww-jump="0"]').click();
  await root.locator('[data-ww-jump="0"]').click();
  const last = root.locator('[data-wblock="2"]');
  await expect(last).toBeFocused();
  expect(await selected(page)).toBe('[@ye2022stochastic]');
  await last.press('End');
  await root.locator('[data-ww-cite]').click();
  const search = root.locator('[data-ww-query]');
  await expect(search).toBeFocused();
  await search.fill('sonke 2022');
  await expect(root.locator('[data-ww-insert]')).toHaveCount(1);
  expectAccessible(await audit(page), 'Source search in Quick Word');
  await search.press('ArrowDown');
  await expect(root.locator('[data-ww-insert]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(last).toBeFocused();
  await expect(last).toHaveValue('Another [@ye2022stochastic]. [@ahrens2022smart]');
  await root.locator('[data-ww-tab=outline]').click();
  await root.locator('[data-ww-heading="0"]').click();
  expect(await selected(page)).toBe('Results');
  await root.locator('[data-wdel="1"]').click();
  await expect(root.locator('[data-ww-undo]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(root.locator('[data-wbold="1"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(root.locator('[data-wblock="1"]')).toBeFocused();
  await page.setViewportSize({ width: 690, height: 740 });
  await expect(root.locator('.ww-panel')).toBeHidden();
  await root.locator('[data-ww-cite]').click();
  await expect(search).toBeFocused();
  await expect(root.locator('.word-paper-scroll')).toBeHidden();
  await search.press('Escape');
  await expect(root.locator('[data-ww-toggle]')).toBeFocused();
  await expect(last).toBeVisible();
  expectAccessible(await audit(page), 'Compact Quick Word');
  expect(pageErrors).toEqual([]);
});

test('browser DOCX import previews, cancels, replaces and appends without resolving outside keys silently', async ({ page, pageErrors, externalRequests }) => {
  await editablePaper(page);
  const root = page.locator('.ww-root');
  await root.locator('[data-wact=toggle-csl]').uncheck();
  const file = page.waitForEvent('download');
  await root.locator('[data-wact=save-docx]').click();
  const download = await file;
  expect(download.suggestedFilename()).toMatch(/\.docx$/);
  const path = await download.path();
  const open = async () => {
    const picker = page.waitForEvent('filechooser');
    await root.locator('[data-wact=open-docx]').click();
    await (await picker).setFiles({ name: download.suggestedFilename(),
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: await (await import('node:fs/promises')).readFile(path) });
    await expect(page.locator('#ww-open')).toContainText('Comparison & evidence');
  };
  await root.locator('[data-wact=doc-title]').fill('Keep this text');
  await open();
  expectAccessible(await audit(page), 'Preview Word import');
  await page.keyboard.press('Escape');
  await expect(root.locator('[data-wact=doc-title]')).toHaveValue('Keep this text');
  await open();
  await page.locator('[data-ww-replace]').click();
  await expect(root.locator('[data-wact=doc-title]')).toHaveValue('Comparison & evidence');
  await expect(root.locator('[data-wtbl-block="4"][data-wtbl-row="1"][data-wtbl-col="1"]')).toHaveValue('A & B');
  await expect(root.locator('[data-wbold="1"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(root.locator('[data-ww-count]')).toContainText('0 sources');
  await open();
  await page.locator('[data-ww-resolve]').check();
  await page.locator('[data-ww-append]').click();
  await expect(root.locator('[data-ww-count]')).toContainText('2 sources');
  await expect(root.locator('[data-word-row]')).toHaveCount(11);
  await expect.poll(async () => (await blocks(page)).length).toBe(11);
  await root.locator('[data-wact=toggle-csl]').check();
  await root.locator('[data-wact=toggle-num]').check();
  const rendered = page.waitForEvent('download');
  await root.locator('[data-wact=save-docx]').click();
  const bytes = await (await import('node:fs/promises')).readFile(await (await rendered).path());
  const { readZip } = await import('../src/ooxml_zip');
  const document = new TextDecoder().decode((await readZip(bytes)).get('word/document.xml'));
  expect(document).toContain('One [@ye2022stochastic] and two [@ahrens2022smart].');
  expect(document).toContain('One [1] and two [2].');
  expect(document.match(/Quoted \[@ye2022stochastic\]/g)).toHaveLength(2);
  expect(document.match(/References/g)).toHaveLength(1);
  expect(pageErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('new Word drafts are empty until an outline is chosen and prompts stay out of the manuscript', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Built-In Word');
  const root = page.locator('.ww-root');
  await expect(root.locator('[data-ww-count]')).toHaveText('0 words · 0 sources');
  await expect(root.locator('[data-wblock]')).toHaveValue('');
  await expect(root.locator('[data-ww-outline]')).toHaveCount(3);
  expectAccessible(await audit(page), 'Quick Word starter outlines');
  await root.locator('[data-wact=doc-title]').fill('Project A');
  await root.locator('[data-ww-outline="2"]').click();
  await expect(root.locator('[data-wblock="1"]')).toBeFocused();
  await expect(root.locator('[data-wblock="1"]')).toHaveValue('');
  await expect(root.locator('[data-wblock="1"]')).toHaveAttribute('placeholder', /Who must decide/);
  await root.locator('[data-ww-undo-outline]').click();
  await expect(root.locator('[data-wact=doc-title]')).toHaveValue('Project A');
  await root.locator('[data-ww-outline="1"]').click();
  await root.locator('[data-wblock="1"]').fill('A proposed explanation.');
  await expect(root.locator('[data-ww-undo-outline]')).toHaveCount(0);
  await expect.poll(async () => (await blocks(page))[1]?.text).toBe('A proposed explanation.');
  const file = page.waitForEvent('download');
  await root.locator('[data-wact=save-docx]').click();
  const bytes = await (await import('node:fs/promises')).readFile(await (await file).path());
  const { readZip } = await import('../src/ooxml_zip');
  const text = new TextDecoder().decode((await readZip(bytes)).get('word/document.xml'));
  expect(text).toContain('A proposed explanation.');
  expect(text).not.toContain('Which assumptions separate');
  expect(text).not.toContain('[@');
  expect(pageErrors).toEqual([]);
});

test('a popped-out pane reads the same draft and recovers a competing edit across reload', async ({ page, pageErrors }) => {
  await editablePaper(page);
  const peer = await page.context().newPage();
  peer.on('pageerror', (err) => pageErrors.push(err.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  try {
    await peer.goto('/?view=pane&kind=word&lib=default&folioLibrary=default');
    const outside = peer.locator('[data-wblock="1"]');
    await expect(outside).toHaveValue('One [@ye2022stochastic] and two [@ahrens2022smart].');
    await expect(peer.locator('[data-ww-count]')).toContainText('2 sources');
    await peer.locator('[data-pkind]').selectOption('sheet');
    await peer.locator('[data-pkind]').selectOption('word');
    await expect(outside).toBeVisible();
    await page.locator('[data-wblock="1"]').fill('Main window confirmed');
    await expect.poll(async () => (await blocks(page))[1].text).toBe('Main window confirmed');
    await outside.fill('Independent insight in the other pane');
    await expect(peer.locator('[data-unsaved-file="word"]')).toBeVisible();
    await peer.reload();
    await expect(outside).toHaveValue('Independent insight in the other pane');
    await expect(peer.locator('[data-review]')).toBeVisible();
    expect((await blocks(page))[1].text).toBe('Main window confirmed');
    await peer.locator('[data-discard]').click();
    await peer.locator('[data-confirm]').click();
    await expect(outside).toHaveValue('Main window confirmed');
    await outside.fill('Verified in separate pane');
    await expect.poll(async () => (await blocks(page))[1].text).toBe('Verified in separate pane');
    await peer.goto('/?view=pane&kind=word&lib=unavailable');
    await expect(peer.getByRole('alert')).toContainText('does not match');
    await expect(peer.locator('.ww-root')).toHaveCount(0);
  } finally {
    await peer.close();
  }
  expect(pageErrors).toEqual([]);
});

test('chart selection stays intact while adding a source and an insertion inside existing text is refused', async ({ page, pageErrors }) => {
  await page.setViewportSize({ width: 1360, height: 880 });
  await editablePaper(page);
  const panel = page.locator('.ww-root');
  const row = panel.locator('[data-wblock="1"]');
  const add = async () => {
    await panel.locator('[data-ww-cite]').click();
    await panel.locator('[data-ww-query]').fill('vandeschoot2021open');
    await panel.locator('[data-ww-insert]').first().click();
  };
  await panel.locator('[data-ww-bin="1"]').click();
  await add();
  const text = 'One [@ye2022stochastic] [@vandeschoot2021open] and two [@ahrens2022smart].';
  await expect(row).toHaveValue(text);
  await expect(panel.locator('[data-ww-count]')).toContainText('3 sources');
  await row.focus();
  await row.press('Control+Home');
  for (let i = 0; i < 8; i++) await row.press('ArrowRight');
  await add();
  await expect(page.locator('#status-toast')).toContainText('outside quotations');
  await expect(row).toHaveValue(text);
  await expect.poll(async () => (await blocks(page))[1].text).toBe(text);
  expect(pageErrors).toEqual([]);
});
