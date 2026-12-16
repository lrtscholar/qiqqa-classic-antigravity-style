import { readFile } from 'node:fs/promises';
import { readZip } from '../src/ooxml_zip';
import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';
import { mockNativeHydration } from './native_library_fixture';

test('Publisher keeps the draft through tool changes and saves editable citations to Word', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Write and publish');
  const editor = page.locator('#typst-editor');
  const draft = '= Learning across teams\n\nA study of <feedback> & action.';
  await editor.fill(draft);
  await editor.press('Control+End');
  await page.locator('#pub-cite-picker').selectOption('ye2022stochastic');
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue(draft + ' @ye2022stochastic');
  await expect(page.locator('#pub-output')).toContainText('<feedback> & action.');
  await page.locator('#pub-toggle').click();
  await expect(page.locator('#pub-output')).toContainText('#bibliography(');
  await runPaletteAction(page, 'Scholarly Web Browser');
  await expect(page.locator('#web-q-input')).toHaveValue('');
  await runPaletteAction(page, 'Write and publish');
  await expect(editor).toHaveValue(draft + ' @ye2022stochastic');
  await page.locator('#pub-format-select').selectOption('docx');
  await expect(page.locator('#pub-status')).toContainText('editable');
  const download = page.waitForEvent('download');
  await page.locator('#btn-save-pub-file').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.docx$/);
  const bytes = await readFile(await file.path());
  const document = new TextDecoder().decode((await readZip(bytes)).get('word/document.xml'));
  expect(document).toContain('[@ye2022stochastic]');
  expect(document).toContain('&lt;feedback&gt; &amp; action.');
  await page.setViewportSize({ width: 690, height: 820 });
  expectAccessible(await audit(page), 'Narrow Publisher');
  expect(pageErrors).toEqual([]);
});

test('The desktop Publisher shows the compiled page and invalidates the PDF on edit', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  await boot(page);
  await page.evaluate(() => {
    const { __TAURI_INTERNALS__: tauri } = window as unknown as {
      __TAURI_INTERNALS__: { invoke: (cmd: string, args: object) => Promise<unknown> };
    };
    const original = tauri.invoke;
    tauri.invoke = async (cmd, args) => cmd === 'compile_typst_manuscript' ? {
      page_count: 1, warnings: ['Review this page.'], pdf_base64: 'JVBERi0=',
      svg_pages: ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><text y="10">Test</text></svg>'],
    } : original(cmd, args);
  });
  await runPaletteAction(page, 'Write and publish');
  const editor = page.locator('#typst-editor');
  await editor.fill('= Learning');
  await page.locator('#btn-compile-typst').click();
  await expect(page.locator('#pub-status')).toContainText('Review this page.');
  const image = page.locator('#pub-output img');
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('#btn-export-typst-pdf')).toBeVisible();
  await editor.fill('= New draft');
  await expect(page.locator('#btn-export-typst-pdf')).toBeHidden();
  await expect(image).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
