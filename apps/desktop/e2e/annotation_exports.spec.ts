import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { readZip } from '../src/ooxml_zip';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

async function library(page: Page) {
  await page.addInitScript(() => {
    const mark = (text: string, tag: string) => ({
      id: tag, text, page: 3, color: '#ffeb3b', comment: 'A note for ' + tag, style: 'underline',
      semanticLabel: 'Underline', tags: [tag], rects: [{ x: 0.2, y: 0.3, w: 0.4, h: 0.1 }], createdAt: '2026-01-01',
    });
    localStorage.setItem('folio_qiqqa_doc_extra_v5', JSON.stringify({
      'doc-fsrs': { highlights: [mark('Scope <literal> [@example]', 'included'), mark('Hidden by tag', 'other')] },
      'doc-asreview': { highlights: [mark('Unrelated secret', 'elsewhere')] },
    }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text: string) => { document.body.dataset.copied = text; },
    } });
  });
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-chk="doc-fsrs"]').check();
}

async function report(page: Page) {
  await library(page);
  await clickToolbarButton(page, '#lc-btn-report');
  await page.locator('#ar-abs').uncheck();
  await page.locator('[data-ar-tag="included"]').check();
  await page.locator('#ar-generate').click();
  await expect(page.locator('[data-rep-open][data-rep-page="1"]')).toHaveCount(1);
  await expect(page.getByText('Highlights (1):', { exact: true })).toBeVisible();
  await expect(page.getByText('Hidden by tag')).toHaveCount(0);
}

function checkText(text: string) {
  expect(text).toContain('Stochastic Shortest Path');
  expect(text).toContain('A note for included');
  expect(text).toContain('Page 3');
  expect(text).not.toMatch(/Abstract:|Hidden by tag|Unrelated secret|Key Excerpt:|ASReview/i);
}

test('Save Markdown and Word use only the visible report and leave the clipboard untouched', async ({ page, pageErrors }) => {
  await report(page);
  const markdown = page.waitForEvent('download');
  await clickToolbarButton(page, '#rep-md');
  const file = await markdown;
  expect(file.suggestedFilename()).toBe('annotation-report.md');
  const text = await readFile(await file.path(), 'utf8');
  checkText(text);
  expect(text).toContain('> Scope \\<literal\\> \\[@example\\]');
  const word = page.waitForEvent('download');
  await clickToolbarButton(page, '#rep-word');
  const xml = (await readZip(await readFile(await (await word).path()))).get('word/document.xml');
  checkText(new TextDecoder().decode(xml));
  expect(await page.locator('body').getAttribute('data-copied')).toBeNull();
  expect(pageErrors).toEqual([]);
});

test('canceling a desktop report never copies, writes or requests the unfiltered library', async ({ page, pageErrors }) => {
  await report(page);
  await page.evaluate(() => {
    const calls: string[] = [];
    Object.assign(window, { __TAURI_INTERNALS__: { invoke: async (name: string, args: { content?: string }) => {
      if (name === 'plugin:dialog|save' || name === 'write_text_file' || name === 'generate_annotation_report_md') {
        calls.push(name);
        document.body.dataset.report = calls.join(',');
      }
      if (name === 'plugin:dialog|save') return calls.length === 1 ? null : 'selected.md';
      if (name === 'write_text_file') { document.body.dataset.written = args.content; return args.content!.length; }
      if (name === 'generate_annotation_report_md') return [2, 'Unrelated secret'];
      return null;
    } } });
  });
  await clickToolbarButton(page, '#rep-md');
  await expect(page.locator('body')).toHaveAttribute('data-report', 'plugin:dialog|save');
  await clickToolbarButton(page, '#rep-md');
  const body = page.locator('body');
  await expect(body).toHaveAttribute('data-report', 'plugin:dialog|save,plugin:dialog|save,write_text_file');
  checkText((await body.getAttribute('data-written'))!);
  expect(await body.getAttribute('data-copied')).toBeNull();
  expect(pageErrors).toEqual([]);
});

test('Export annotations JSON respects checked papers and returns real data', async ({ page, pageErrors }) => {
  await library(page);
  await clickToolbarButton(page, '#lc-btn-export');
  const download = page.waitForEvent('download');
  await page.getByText('Export Code Annotations (.json)', { exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('annotations.json');
  const text = await readFile(await file.path(), 'utf8');
  const data = JSON.parse(text);
  expect(data.documents.map((doc: { id: string }) => doc.id)).toEqual(['doc-fsrs']);
  expect(data.documents[0].highlights.map((h: { text: string }) => h.text)).toEqual(['Scope <literal> [@example]', 'Hidden by tag']);
  expect(text).not.toContain('Unrelated secret');
  expect(await page.locator('body').getAttribute('data-copied')).toBeNull();
  expect(pageErrors).toEqual([]);
});

for (const threePane of [false, true]) test('Trash cannot export a previously checked paper in ' + (threePane ? 'three panes' : 'Classic'), async ({ page, pageErrors }) => {
  await library(page);
  if (threePane) {
    await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
    await page.locator('#lm-confirm-cancel').click();
    await expect(page.locator('[data-zotero-layout]')).toBeVisible();
  }
  const files: string[] = [];
  page.on('download', (download) => files.push(download.suggestedFilename()));
  await page.locator('[data-lm-scope="trash"]').click();
  await expect(page.locator('#lm-trash-empty')).toBeAttached();
  if (threePane) {
    await page.locator('#zl-folio-tools').click();
    await expect(page.getByText('Edit library…', { exact: true })).toBeVisible();
    await expect(page.getByText('Export annotations (JSON)…', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Annotation report…', { exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
  } else {
    await expect(page.locator('#lc-btn-export')).toBeDisabled();
    await expect(page.locator('#lc-btn-report')).toBeDisabled();
  }
  await expect(page.locator('#ar-generate')).toHaveCount(0);
  expect(files).toEqual([]);
  expect(pageErrors).toEqual([]);
});
