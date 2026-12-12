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
  expect(text).not.toContain('Compare DSR stability');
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

async function openMarkedPaper(page: Page) {
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-open="doc-fsrs"]').first().click();
  await expect(page.locator('#pr-stage [data-pdf-text-layer="1"] span').nth(3)).toBeVisible({ timeout: 15000 });
}

async function markReaderPassages(page: Page, passages: string[]) {
  await clickToolbarButton(page, '#pr-tool-hl');
  // Mark synthetic text so a paper's title or abstract cannot satisfy an export assertion.
  await page.locator('#pr-stage [data-pdf-text-layer="1"]').evaluate((layer, texts) => {
    const spans = layer.querySelectorAll('span');
    texts.forEach((text, i) => {
      const span = spans[i + 2];
      span.textContent = text;
      const range = document.createRange();
      range.selectNodeContents(span);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      span.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
  }, passages);
}

async function checkAfterErase(page: Page, remaining: string[]) {
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-chk="doc-fsrs"]').check();
  await clickToolbarButton(page, '#lc-btn-export');
  const json = page.waitForEvent('download');
  await page.getByText('Export Code Annotations (.json)', { exact: true }).click();
  const contents = await readFile(await (await json).path(), 'utf8');
  const [paper] = JSON.parse(contents).documents;
  expect(paper.id).toBe('doc-fsrs');
  expect(paper.highlights.map((h: { text: string }) => h.text)).toEqual(remaining);
  expect(paper.notes).toHaveLength(2);
  expect(paper.notes[0]).toContain('Compare DSR stability');
  expect(contents).not.toContain('Erased reader passage');
  await clickToolbarButton(page, '#lc-btn-report');
  await page.locator('#ar-all-docs').uncheck();
  await page.locator('#ar-generate').click();
  await expect(page.getByText(/Compare DSR stability/)).toBeVisible();
  const md = page.waitForEvent('download');
  await clickToolbarButton(page, '#rep-md');
  const text = await readFile(await (await md).path(), 'utf8');
  expect(text).toContain('Compare DSR stability');
  expect(text).not.toContain('Erased reader passage');
  expect(text.split('Second reader passage').length - 1).toBe(remaining.length);
  expect(await page.locator('body').getAttribute('data-copied')).toBeNull();
}

for (const count of [1, 2]) {
  test(`erasing ${count === 1 ? 'the only highlight' : 'one highlight and then the last'} keeps independent notes in JSON and Markdown`, async ({ page, pageErrors }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async (value: string) => { document.body.dataset.copied = value; },
      } });
    });
    await boot(page);
    await openMarkedPaper(page);
    const remaining = count === 1 ? [] : ['Second reader passage'];
    await markReaderPassages(page, ['Erased reader passage', ...remaining]);
    const marks = page.locator('#pr-stage [data-pdf-hl-layer="1"] [data-hl-id]');
    await marks.first().dispatchEvent('click');
    await page.locator('#hlp-del').click();
    await expect.poll(() => marks.evaluateAll((nodes) => new Set(nodes.map((node) => node.getAttribute('data-hl-id'))).size))
      .toBe(remaining.length);
    await checkAfterErase(page, remaining);
    if (count === 2) {
      await openMarkedPaper(page);
      await page.locator('#pr-hl-eraser').click();
      await marks.first().dispatchEvent('click');
      await expect(marks).toHaveCount(0);
      await checkAfterErase(page, []);
      await page.reload();
      await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
      await checkAfterErase(page, []);
    }
    expect(pageErrors).toEqual([]);
  });
}

const independent = 'Shared opening with a Reader passage. '.repeat(6) + 'Keep the entire quote.';

async function nativeLibrary(page: Page) {
  await page.addInitScript((independent) => {
    const library = { id: 'native', title: 'Test library', description: '', watch_folders: [], created_at_ms: 1 };
    const paper = {
      id: 'doc-fsrs', library_id: library.id, doc_kind: 'pdf', content_blake3: null,
      title: 'Reader export test', authors_display: 'Test author', year: 2024, venue: 'Test journal',
      citekey: 'sample', reading_stage: 'Unread', rating: 0, page_or_spine_cnt: 1, abstract_text: '',
    };
    const catalog = [
      paper,
      { ...paper, id: 'doc-cold', title: 'Unopened paper', citekey: 'unopened' },
      { ...paper, id: 'doc-other', title: 'Unselected paper', citekey: 'unselected' },
    ];
    const row = (docId: string, id: string, exact: string, body_md = '', suppress_in_report = false) => [
      { id, anchor_id: 'anchor-' + id, body_md, suppress_in_report, color_argb: 0, library_id: library.id },
      { id: 'anchor-' + id, target_id: docId, library_id: library.id, quote: { exact }, locator: {} },
    ];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async () => { document.body.dataset.copied = 'yes'; },
    } });
    let handler = 0;
    const listeners = new Map<number, string>();
    Object.assign(window, {
      __TAURI_EVENT_PLUGIN_INTERNALS__: {
        unregisterListener(event: string, id: number) {
          if (listeners.get(id) !== event) throw new Error('Unexpected listener cleanup');
          listeners.delete(id);
        },
      },
    });
    Object.assign(window, { __TAURI_INTERNALS__: {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
      transformCallback: () => ++handler,
      invoke: async (cmd: string, args: { quote: string; content: string; docId: string; event: string; handler: number; eventId: number }) => {
        if (cmd === 'plugin:event|listen') {
          listeners.set(args.handler, args.event);
          return args.handler;
        }
        if (cmd === 'plugin:event|unlisten' && listeners.has(args.eventId)) throw new Error('Listener was not released');
        if (cmd === 'bootstrap_library_state') return {
          active_library_id: library.id, libraries: [library], documents: catalog.map((document) => ({ document, tags: [] })),
          notebooks: [], default_notebook_id: 'scratchpad', due_cards: [],
        };
        if (cmd === 'get_document_detail') {
          const { docId } = args;
          const selected = catalog.find((doc) => doc.id === docId);
          if (!selected) throw new Error('Unexpected paper');
          const audit = document.body.dataset;
          audit.reads = [audit.reads, docId].filter(Boolean).join(',');
          if (docId !== paper.id) {
            if (audit.failure === 'refuse') throw new Error('Saved notes unavailable');
            if (audit.failure === 'missing') return null;
            const owner = audit.failure === 'foreign' ? { ...selected, library_id: 'foreign' } : selected;
            const body = docId === 'doc-cold' ? 'Saved unopened note' : 'Unselected secret';
            return { document: owner, annotations: [row(docId, docId + '-note', '', body)], portals: [], epub_chapters: [] };
          }
          const mirror = sessionStorage.getItem('test-mirror');
          const annotations = [row(docId, 'note', independent, audit.note || 'My own note'), row(docId, 'private', 'Hidden passage', 'Private', true)];
          if (mirror) {
            annotations.push(row(docId, 'mirror', mirror));
            document.body.dataset.reloadedMirror = mirror;
          }
          return { document: paper, annotations, portals: [], epub_chapters: [] };
        }
        if (cmd === 'add_document_annotation') {
          sessionStorage.setItem('test-mirror', args.quote);
          return { id: 'mirror', library_id: library.id };
        }
        if (cmd === 'plugin:dialog|save') { document.body.dataset.dialog = 'yes'; return 'test-output'; }
        if (cmd === 'write_text_file') { document.body.dataset.written = args.content; return args.content.length; }
        return null;
      },
    } });
  }, independent);
  await boot(page);
}

async function nativeJson(page: Page) {
  await clickToolbarButton(page, '#lc-btn-export');
  await page.getByText('Export Code Annotations (.json)', { exact: true }).click();
}

async function nativeReport(page: Page) {
  await clickToolbarButton(page, '#lc-btn-report');
  await page.locator('#ar-all-docs').uncheck();
  await page.locator('#ar-generate').click();
}

test('desktop exports read saved notes for a checked paper before its first Reader visit', async ({ page, pageErrors }) => {
  await nativeLibrary(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-chk="doc-fsrs"]').check();
  const body = page.locator('body');
  expect(await body.getAttribute('data-reads')).toBeNull();
  await nativeJson(page);
  await expect(body).toHaveAttribute('data-written', /My own note/);
  const docs = JSON.parse((await body.getAttribute('data-written'))!).documents;
  expect(docs.map((d: { notes: string[] }) => d.notes)).toEqual([[`"${independent}" — My own note`]]);
  await nativeReport(page);
  await expect(page.getByText(/My own note/)).toBeVisible();
  await clickToolbarButton(page, '#rep-md');
  await expect(body).toHaveAttribute('data-written', /^# Qiqqa Annotation Report/);
  const markdown = await body.getAttribute('data-written');
  expect(markdown).toContain('My own note');
  expect(markdown).not.toMatch(/Hidden passage|Private|Unselected secret|Saved unopened note/);
  await expect(body).toHaveAttribute('data-reads', 'doc-fsrs,doc-fsrs');
  expect(pageErrors).toEqual([]);
});

test('desktop report and JSON refresh opened and unopened papers together without reading other records', async ({ page, pageErrors }) => {
  await nativeLibrary(page);
  await openMarkedPaper(page);
  await runPaletteAction(page, 'Open Active Research Library');
  const body = page.locator('body');
  await body.evaluate((el) => { el.dataset.note = 'Updated since Reader'; delete el.dataset.reads; });
  await page.locator('[data-cat-chk="doc-fsrs"]').check();
  await page.locator('[data-cat-chk="doc-cold"]').check();
  await nativeJson(page);
  await expect(body).toHaveAttribute('data-written', /Saved unopened note/);
  const json = (await body.getAttribute('data-written'))!;
  expect(json).toContain('Updated since Reader');
  expect(json).not.toMatch(/My own note|Hidden passage|Private|Unselected secret/);
  await nativeReport(page);
  await expect(page.getByText('Saved unopened note', { exact: true })).toBeVisible();
  await clickToolbarButton(page, '#rep-md');
  await expect(body).toHaveAttribute('data-written', /^# Qiqqa Annotation Report/);
  const markdown = await body.getAttribute('data-written');
  expect(markdown).toContain('Saved unopened note');
  expect(markdown).toContain('Updated since Reader');
  expect(markdown).not.toMatch(/My own note|Hidden passage|Private|Unselected secret/);
  expect((await body.getAttribute('data-reads'))?.split(',').sort()).toEqual(['doc-cold', 'doc-cold', 'doc-fsrs', 'doc-fsrs']);
  expect(pageErrors).toEqual([]);
});

test('a failed or mismatched native read stops the whole export and the report offers retry', async ({ page, pageErrors }) => {
  await nativeLibrary(page);
  await runPaletteAction(page, 'Open Active Research Library');
  const body = page.locator('body');
  await page.locator('[data-cat-chk="doc-fsrs"]').check();
  await page.locator('[data-cat-chk="doc-cold"]').check();
  await body.evaluate((el) => { el.dataset.failure = 'refuse'; });
  await nativeJson(page);
  await expect(page.locator('#status-toast')).toContainText('Saved notes unavailable');
  await body.evaluate((el) => { el.dataset.failure = 'missing'; });
  await nativeJson(page);
  await expect(page.locator('#status-toast')).toContainText('Could not verify the saved annotations');
  await body.evaluate((el) => { el.dataset.failure = 'foreign'; });
  await nativeReport(page);
  await expect(page.locator('#rep-retry')).toBeVisible();
  await expect(page.locator('#rep-md, #rep-word')).toHaveCount(0);
  await expect(page.getByText(/Could not verify the saved annotations/).first()).toBeVisible();
  expect(await body.getAttribute('data-dialog')).toBeNull();
  expect(await body.getAttribute('data-written')).toBeNull();
  await body.evaluate((el) => { delete el.dataset.failure; });
  await page.locator('#rep-retry').click();
  await expect(page.getByText('Saved unopened note', { exact: true })).toBeVisible();
  await expect(page.locator('#rep-md')).toBeAttached();
  expect(await body.getAttribute('data-copied')).toBeNull();
  expect(pageErrors).toEqual([]);
});

test('desktop refresh after erasing a Reader highlight keeps the full independent note and its privacy settings', async ({ page, pageErrors }) => {
  await nativeLibrary(page);
  await openMarkedPaper(page);
  const erased = 'Shared opening with a Reader passage. Erased end.';
  await markReaderPassages(page, [erased]);
  await page.locator('#pr-stage [data-hl-id]').first().dispatchEvent('click');
  await page.locator('#hlp-del').click();
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await openMarkedPaper(page);
  const body = page.locator('body');
  await expect(body).toHaveAttribute('data-reloaded-mirror', erased);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-chk="doc-fsrs"]').check();
  await clickToolbarButton(page, '#lc-btn-export');
  await page.getByText('Export Code Annotations (.json)', { exact: true }).click();
  await expect(body).toHaveAttribute('data-written', /My own note/);
  const [paper] = JSON.parse((await body.getAttribute('data-written'))!).documents;
  expect(paper.highlights).toEqual([]);
  expect(paper.notes).toEqual([`"${independent}" — My own note`]);
  await clickToolbarButton(page, '#lc-btn-report');
  await page.locator('#ar-generate').click();
  await expect(page.locator('#rep-md')).toBeAttached();
  await clickToolbarButton(page, '#rep-md');
  await expect(body).toHaveAttribute('data-written', /^# Qiqqa Annotation Report/);
  const markdown = await body.getAttribute('data-written');
  expect(markdown).toContain(independent);
  expect(markdown).not.toMatch(/Erased end|Hidden passage|Private/);
  expect(await body.getAttribute('data-copied')).toBeNull();
  expect(pageErrors).toEqual([]);
});
