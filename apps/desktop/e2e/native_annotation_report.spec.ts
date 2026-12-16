import type { Page } from '@playwright/test';
import type { NativeDocDetailPayload } from '../src/bridge';
import { details, layer, nativePdfPair, originalText, papers, underline } from './browser_primary_fixture';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

const longQuote = 'At the final visit, '.repeat(6) + 'the study found no significant difference at twelve months.';

// The Reader fixture owns actual insert payloads. Simulate a second device and a
// missing response independently from that write log, including after a reload.
async function vault(page: Page, mode: 'normal' | 'lost' | 'wrong-library' | 'failed') {
  await page.evaluate(({ mode, longQuote }) => {
    const ipc = window.__TAURI_INTERNALS__!;
    const invoke = ipc.invoke;
    Object.assign(ipc, { invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
      if (cmd === 'plugin:dialog|save') return 'simulated-report';
      if (cmd === 'write_text_file') {
        sessionStorage.setItem('text-export', String(args.content));
        return String(args.content).length;
      }
      if (cmd === 'export_word_docx_file') {
        sessionStorage.setItem('word-export', JSON.stringify(args.document));
        return 400;
      }
      const result = await invoke(cmd, args);
      if (cmd === 'add_document_annotation' && mode === 'lost') return null;
      if (cmd !== 'get_document_detail') return result;
      const detail = result as NativeDocDetailPayload, doc = detail.document;
      if (args.annotationsOnly && (mode === 'failed' || sessionStorage.getItem('reject-read'))) throw new Error('Vault read failed');
      if (args.annotationsOnly && mode === 'wrong-library') doc.library_id = 'another-library';
      const mark = (id: string, anchor_id: string, text: string, body: string, tags: string[],
        page = 1, hash = doc.content_blake3) => [
        { id, anchor_id, library_id: doc.library_id, modified_at_ms: 1, tags, body_md: body, color_argb: 0xffff9900 },
        { id: anchor_id, target_id: doc.id, library_id: doc.library_id, quote: { exact: text },
          locator: { kind: 'pdf_region', page, content_blake3: hash } },
      ];
      return { ...detail, annotations: [
        ...(!sessionStorage.getItem('peer-removed') ? [mark('peer', 'peer-anchor', longQuote, 'Synced peer note', ['peer'])] : []),
        ...(sessionStorage.getItem('untagged') ? [mark('untagged', 'untagged-anchor', 'No tag here', 'Untagged note', [])] : []),
        mark('prior', 'prior-anchor', 'Archived PDF only', '', ['archived'], 1, 'b'.repeat(64)),
        ...detail.annotations.map(([annotation, anchor]) => [{ ...annotation, tags: ['reader'] }, anchor]),
      ] };
    } });
  }, { mode, longQuote });
}

async function choose(page: Page, id: string) {
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator(`[data-cat-chk="${id}"]`).check();
}

async function generate(page: Page, id: string, tag?: string) {
  await choose(page, id);
  await clickToolbarButton(page, '#lc-btn-report');
  await page.locator('#ar-abs').uncheck();
  await page.locator('#ar-all-docs').uncheck();
  await expect(page.locator('[data-ar-tag="peer"]')).toBeVisible();
  await expect(page.locator('[data-ar-tag="archived"]')).toHaveCount(0);
  if (tag === 'all') await page.locator('#ar-sel-all').click();
  else if (tag) await page.locator(`[data-ar-tag="${tag}"]`).check();
  await page.locator('#ar-generate').click();
  await expect(page.locator('#rep-md')).toBeAttached();
}

async function exported(page: Page, kind: 'text' | 'word') {
  await page.evaluate((kind) => sessionStorage.removeItem(kind + '-export'), kind);
  await clickToolbarButton(page, kind === 'word' ? '#rep-word' : '#rep-md');
  const read = () => page.evaluate((kind) => sessionStorage.getItem(kind + '-export'), kind);
  await expect.poll(read).toBeTruthy();
  return (await read())!;
}

async function jsonExport(page: Page, id: string) {
  await choose(page, id);
  await page.evaluate(() => sessionStorage.removeItem('text-export'));
  await clickToolbarButton(page, '#lc-btn-export');
  await page.getByText('Export Code Annotations (.json)', { exact: true }).click();
  const read = () => page.evaluate(() => sessionStorage.getItem('text-export'));
  await expect.poll(read).toContain('"documents"');
  return JSON.parse((await read())!);
}

test('cold vault report, mixed Reader marks and native tags agree in Word, Markdown and JSON', async ({ page, pageErrors }) => {
  const { id, hashA } = await nativePdfPair(page);
  await boot(page);
  await expect(page.locator('#status-toast')).toContainText('Vault hydrated');
  await vault(page, 'normal');
  await generate(page, id);
  await expect(page.getByText('Highlights (1):', { exact: true })).toBeVisible();
  await expect(page.getByText('Saved in library', { exact: false })).toBeVisible();
  for (const kind of ['word', 'text'] as const) {
    const content = await exported(page, kind);
    expect(content).toContain(longQuote);
    expect(content).toContain('Page 1');
    expect(content).toContain('Synced peer note');
    expect(content).not.toContain('Archived PDF only');
  }
  await page.locator('[data-rep-open]').first().click();
  await expect(layer(page)).toContainText(originalText);
  await underline(page, id, 1);
  await expect.poll(() => details(page, id)).toMatchObject({ highlights: [{ nativeAnnotation: { id: 'mark-0' } }] });
  await generate(page, id);
  await expect(page.getByText('Highlights (2):', { exact: true })).toBeVisible();
  for (const kind of ['word', 'text'] as const) {
    const content = await exported(page, kind);
    expect(content.split(longQuote)).toHaveLength(2);
    expect(content.split(originalText)).toHaveLength(2);
  }
  await generate(page, id, 'peer');
  await expect(page.getByText('Highlights (1):', { exact: true })).toBeVisible();
  for (const kind of ['word', 'text'] as const) {
    const content = await exported(page, kind);
    expect(content).toContain(longQuote);
    expect(content).not.toContain(originalText);
  }
  const data = await jsonExport(page, id);
  expect(data.documents).toHaveLength(1);
  expect(data.documents[0]).toMatchObject({ id, notes: [], highlights: [
    { text: originalText, nativeAnnotation: { id: 'mark-0' }, tags: ['reader'] },
    { text: longQuote, page: 1, nativeAnnotation: { id: 'peer' }, tags: ['peer'], comment: 'Synced peer note',
      nativeLocator: { content_blake3: hashA } },
  ] });
  expect(pageErrors).toEqual([]);
});

test('a synced deletion disappears from all fresh exports and a restored receipt appears just once', async ({ page, pageErrors }) => {
  const { id } = await nativePdfPair(page);
  await boot(page);
  await expect(page.locator('#status-toast')).toContainText('Vault hydrated');
  await vault(page, 'normal');
  await generate(page, id);
  await page.locator('[data-rep-open]').first().click();
  await expect(layer(page)).toContainText(originalText);
  await underline(page, id, 1);
  await expect.poll(() => details(page, id)).toMatchObject({ highlights: [{ nativeAnnotation: { id: 'mark-0' } }] });
  await page.evaluate(() => sessionStorage.setItem('deleted-marks', '["mark-0"]'));
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Vault hydrated');
  await vault(page, 'normal');
  await generate(page, id);
  await expect(page.getByText('Highlights (1):', { exact: true })).toBeVisible();
  await expect(page.getByText(originalText, { exact: false })).toHaveCount(0);
  for (const kind of ['word', 'text'] as const) {
    const contents = await exported(page, kind);
    expect(contents).toContain(longQuote);
    expect(contents).not.toContain(originalText);
  }
  const removed = await jsonExport(page, id);
  expect(removed.documents[0].highlights).toMatchObject([{ nativeAnnotation: { id: 'peer' } }]);
  expect(JSON.stringify(removed)).not.toContain(originalText);
  expect((await details(page, id)).highlights).toMatchObject([{ nativeAnnotation: { id: 'mark-0' } }]);
  await papers(page);
  await page.locator('[data-rp-section=annotations]').click();
  await expect(page.locator('.rs-papers-passage')).toHaveText([longQuote, 'Synced peer note']);
  await page.evaluate(() => sessionStorage.removeItem('deleted-marks'));
  await page.locator('[data-rp-section=annotations]').click();
  await expect(page.locator('.rs-papers-passage')).toHaveText([originalText, longQuote, 'Synced peer note']);
  await generate(page, id);
  await expect(page.getByText('Highlights (2):', { exact: true })).toBeVisible();
  expect((await exported(page, 'text')).split(originalText)).toHaveLength(2);
  expect(pageErrors).toEqual([]);
});

test('cold Papers retries a vault read and captures a verified peer comment separately from the passage', async ({ page, pageErrors }) => {
  const { id, pdfId } = await nativePdfPair(page);
  await boot(page);
  await expect(page.locator('#status-toast')).toContainText('Vault hydrated');
  await vault(page, 'normal');
  await page.evaluate(() => sessionStorage.setItem('reject-read', 'yes'));
  await papers(page);
  await page.locator('[data-rp-section=annotations]').click();
  await expect(page.locator('[data-rp-detail] [role=alert]')).toContainText('Could not verify');
  await expect(page.locator('[data-rp-capture]')).toHaveCount(0);
  await page.evaluate(() => sessionStorage.removeItem('reject-read'));
  await page.getByRole('button', { name: 'Retry loading annotations' }).click();
  await expect(page.locator('.rs-papers-passage')).toHaveText([longQuote, 'Synced peer note']);
  await page.locator('.rs-papers-source').filter({ hasText: 'Synced peer note' }).locator('[data-rp-capture]').click();
  const form = page.locator('#rs-editor form');
  await expect(form.locator('[name=text]')).toHaveValue('Synced peer note');
  await expect(form.locator('[name=page]')).toHaveValue('1');
  await form.getByRole('button', { name: 'Save evidence' }).click();
  await expect(form).toHaveCount(0);
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('folio_research_projects_v1')!).libraries[0].projects[0].evidence);
  expect(saved).toMatchObject([{ docId: id, text: 'Synced peer note', page: 1, kind: 'Highlight comment', pdfId }]);
  expect((await details(page, id))?.highlights ?? []).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('Papers rechecks a vault passage on Capture and again before saving the evidence', async ({ page, pageErrors }) => {
  await nativePdfPair(page);
  await boot(page);
  await expect(page.locator('#status-toast')).toContainText('Vault hydrated');
  await vault(page, 'normal');
  await papers(page);
  await page.locator('[data-rp-section=annotations]').click();
  const capture = page.locator('.rs-papers-source').filter({ hasText: longQuote }).locator('[data-rp-capture]');
  await expect(capture).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem('peer-removed', 'yes'));
  await capture.click();
  await expect(page.locator('#status-toast')).toContainText('Could not verify this saved annotation');
  await expect(page.locator('.rs-papers-empty')).toContainText('No notes or highlights');
  const form = page.locator('#rs-editor form');
  await expect(form).toHaveCount(0);
  await page.evaluate(() => sessionStorage.removeItem('peer-removed'));
  await page.locator('[data-rp-section=annotations]').click();
  await capture.click();
  await expect(form.locator('[name=text]')).toHaveValue(longQuote);
  await form.locator('[name=interpretation]').fill('Keep this analysis intact.');
  await page.evaluate(() => sessionStorage.setItem('peer-removed', 'yes'));
  await form.getByRole('button', { name: 'Save evidence' }).click();
  await expect(form.locator('[data-rs-error]')).toContainText('Could not verify this saved annotation');
  await expect(form.locator('[name=interpretation]')).toHaveValue('Keep this analysis intact.');
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('folio_research_projects_v1') || '{}').libraries?.[0]?.projects?.[0]?.evidence ?? [])).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('Select All and no tag filter both include untagged passages and their notes', async ({ page, pageErrors }) => {
  const { id } = await nativePdfPair(page);
  await boot(page);
  await expect(page.locator('#status-toast')).toContainText('Vault hydrated');
  await vault(page, 'normal');
  await page.evaluate(() => sessionStorage.setItem('untagged', 'yes'));
  for (const tag of [undefined, 'all']) {
    await generate(page, id, tag);
    await expect(page.getByText('Highlights (2):', { exact: true })).toBeVisible();
    const markdown = await exported(page, 'text');
    for (const value of [longQuote, 'Synced peer note', 'No tag here', 'Untagged note']) expect(markdown).toContain(value);
  }
  expect(pageErrors).toEqual([]);
});

test('a missing insert receipt can be checked against the vault after reload without retrying or claiming it', async ({ page, pageErrors }) => {
  const { id } = await nativePdfPair(page);
  await boot(page);
  await expect(page.locator('#status-toast')).toContainText('Vault hydrated');
  await vault(page, 'lost');
  await generate(page, id);
  await page.locator('[data-rep-open]').first().click();
  await expect(layer(page)).toContainText(originalText);
  await underline(page, id, 1);
  await expect(page.locator('[data-reader-drafts]')).toContainText('unconfirmed');
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Vault hydrated');
  await vault(page, 'normal');
  await generate(page, id, 'reader');
  await expect(page.getByText('Highlights (1):', { exact: true })).toBeVisible();
  await expect(page.getByText('Saved in library', { exact: false })).toBeVisible();
  const markdown = await exported(page, 'text');
  expect(markdown.split(originalText)).toHaveLength(2);
  expect(markdown).not.toContain(longQuote);
  expect((await details(page, id)).highlights).toMatchObject([{ nativeDraft: { status: 'unknown' } }]);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('annotations') || '[]'))).toHaveLength(1);
  expect(pageErrors).toEqual([]);
});

test('a mismatched or failed vault read stops the export without a partial file', async ({ page, pageErrors }) => {
  const { id } = await nativePdfPair(page);
  await boot(page);
  await expect(page.locator('#status-toast')).toContainText('Vault hydrated');
  await vault(page, 'wrong-library');
  await choose(page, id);
  await clickToolbarButton(page, '#lc-btn-report');
  await expect(page.locator('#status-toast')).toContainText('The library or file changed');
  await expect(page.locator('#ar-generate')).toHaveCount(0);
  await vault(page, 'failed');
  await clickToolbarButton(page, '#lc-btn-export');
  await page.getByText('Export Code Annotations (.json)', { exact: true }).click();
  await expect(page.locator('#status-toast')).toContainText('Vault read failed');
  expect(await page.evaluate(() => sessionStorage.getItem('text-export'))).toBeNull();
  expect(pageErrors).toEqual([]);
});
