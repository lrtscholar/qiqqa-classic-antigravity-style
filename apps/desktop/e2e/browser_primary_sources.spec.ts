import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { audit, AUDIT_SCRIPT, boot, clickToolbarButton, expect, expectAccessible, test } from './fixtures';
import { pdfWithText } from './native_library_fixture';
import {
  details, file, inspect, layer, nativePdfPair, original, originalText, otherWindow, papers, promote, saved, setup,
  supplement, supplementText, underline,
} from './browser_primary_fixture';

const metric = (page: Page, id: string) => page.evaluate((id) =>
  JSON.parse(localStorage.getItem('folio_synthesis_matrix_v7') || '{}').cells?.[id]?.metric, id);
const evidence = (page: Page) => page.evaluate(() =>
  JSON.parse(localStorage.getItem('folio_research_projects_v1')!).libraries[0].projects[0].evidence[0]);
const loaded = (page: Page, native = false) => expect(page.locator('#status-toast')).toContainText(
  native ? 'Vault hydrated' : 'Loaded 1 reference');
const open = async (page: Page, text = originalText) => {
  await page.locator('#att-p-open').click();
  await expect(layer(page)).toContainText(text);
};

/** Use the rendered PDF text nodes, including partial first/last lines.
 * The browser's Selection is the same input as a pointer drag. */
async function select(page: Page, first: string, last = first, lastPage = 1) {
  const span = (n: number, text: string) => page.locator(`#pr-stage [data-pdf-text-layer="${n}"] span`).filter({ hasText: text }).first();
  await expect(span(1, first)).toBeVisible();
  await page.locator(`#pr-stage [data-page-sheet="${lastPage}"]`).scrollIntoViewIfNeeded();
  await expect(span(lastPage, last)).toBeVisible();
  await span(lastPage, last).scrollIntoViewIfNeeded();
  await span(lastPage, last).click({ trial: true });
  return page.evaluate(({ first, last, lastPage }) => {
    document.querySelector<HTMLElement>('#pr-root-focus')!.focus({ preventScroll: true });
    const text = (page: number, term: string) => {
      const layer = document.querySelector(`#pr-stage [data-pdf-text-layer="${page}"]`)!;
      const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        if (node.data.includes(term)) return node;
      }
      throw new Error('Expected phrase is missing from the PDF text layer.');
    };
    const a = text(1, first), b = text(lastPage, last);
    const range = document.createRange();
    range.setStart(a, a.data.indexOf(first));
    range.setEnd(b, b.data.indexOf(last) + last.length);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    return selection.toString();
  }, { first, last, lastPage });
}

async function popup(page: Page) {
  await page.evaluate(() => {
    const range = getSelection()!.getRangeAt(0);
    const rect = range.getClientRects()[0];
    range.endContainer.parentElement!.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true, clientX: rect.left + 2, clientY: rect.top + 1,
    }));
  });
  await expect(page.locator('.aug-popup-menu')).toBeVisible();
}

async function sendMetric(page: Page) {
  expect(await select(page, originalText)).toBe(originalText);
  await popup(page);
  await page.locator('.aug-menu-item').filter({ hasText: 'Key Quantitative Metric' }).click();
  await expect(page.locator('#status-toast')).toContainText('Saved selection');
  await page.evaluate(() => getSelection()?.removeAllRanges());
}

for (const model of [false, true]) {
  test('Matrix undo restores ' + (model ? 'an unsupported model answer and its review gate' : 'a Reader quote and its PDF'),
    async ({ page, pageErrors }) => {
      await setup(page);
      const { id, fileId } = await saved(page);
      if (model) {
        await page.evaluate((id) => localStorage.setItem('folio_synthesis_matrix_v7', JSON.stringify({
          columns: [{ id: 'metric', label: 'Key Metric & Finding', builtIn: true }],
          cells: { [id]: { metric: { value: 'Unmatched model text', verified: false, autoExtracted: true,
            fillMethod: 'local-model', unverifiedModelAnswer: true } } },
        })), id);
      } else {
        await open(page);
        await sendMetric(page);
      }
      const before = await metric(page, id);
      const review = async () => {
        await papers(page);
        await page.locator('[data-rp-section=matrix]').click();
      };
      await review();
      await page.locator('[data-rp-matrix]').click();
      const cell = page.locator(`[data-sm-doc="${id}"][data-sm-col=metric]`);
      const verify = page.locator(`[data-sm-ver-doc="${id}"][data-sm-ver-col=metric]`);
      await expect(cell).toHaveValue(before.value);
      await cell.press('Control+End');
      await cell.press('Space');
      await expect(verify).toHaveText('Verify');
      await cell.press('Control+z');
      await expect(cell).toHaveValue(before.value);
      await cell.press('Control+Shift+z');
      await expect(cell).toHaveValue(before.value + ' ');
      await expect.poll(() => metric(page, id)).toMatchObject({ value: before.value + ' ', verified: false });
      await cell.press('Control+z');
      await expect.poll(() => metric(page, id)).toEqual(before);
      await expect(page.locator('[data-sm-save]')).toBeEmpty();
      await page.reload();
      await loaded(page);
      await review();
      const card = page.locator('.rs-papers-source').filter({ hasText: before.value });
      if (model) {
        await expect(card).toContainText('Matrix suggestion · Local model answer');
        await expect(card.locator('[data-rp-capture]')).toHaveCount(0);
        await page.locator('[data-rp-matrix]').click();
        await cell.fill(before.value + ' revised');
        await expect.poll(() => metric(page, id)).toMatchObject({ revisedModelAnswer: true, verified: false });
        await page.reload();
        await loaded(page);
        await review();
        await expect(card).toContainText('revised');
        await expect(card.locator('[data-rp-capture]')).toHaveCount(0);
        await page.locator('[data-rp-matrix]').click();
        await verify.click();
        await expect.poll(() => metric(page, id)).toMatchObject({ revisedModelAnswer: true, verified: true });
        await review();
        await expect(card).toContainText('Verified matrix · Local model answer');
        await expect(card.locator('[data-rp-capture]')).toBeVisible();
      } else {
        await expect(card.locator('[data-rp-page="1"]')).toHaveAttribute('data-rp-file', fileId);
        await expect(card.locator('[data-rp-origin=saved] .rs-papers-passage')).toHaveText(originalText);
      }
      expect(pageErrors).toEqual([]);
    });
}

for (const model of [false, true]) {
  test('erasing a temporary underline restores the ' + (model ? 'checked local model answer' : 'explicit Reader selection'),
    async ({ page, pageErrors }) => {
      await setup(page);
      const { id, fileId } = await saved(page);
      if (model) {
        await page.evaluate(({ id, fileId, quote }) => localStorage.setItem('folio_synthesis_matrix_v7', JSON.stringify({
          columns: [{ id: 'metric', label: 'Key Metric & Finding', builtIn: true }],
          cells: { [id]: { metric: { value: 'A checked model answer', verified: true, autoExtracted: true,
            sourceQuote: quote, sourcePage: 1, sourcePdfId: fileId, sourceKind: 'page 1 text', fillMethod: 'local-model' } } },
        })), { id, fileId, quote: originalText });
      }
      await open(page);
      if (!model) await sendMetric(page);
      const initial = await metric(page, id);
      expect(initial).toMatchObject({ sourceQuote: originalText, sourcePage: 1, sourcePdfId: fileId, verified: true });
      await underline(page, id, 1);
      await expect.poll(() => metric(page, id)).toMatchObject({
        entries: [expect.objectContaining({ value: initial.value, sourceKind: initial.sourceKind, sourcePdfId: fileId })],
        contributors: [expect.objectContaining({ quote: originalText, pdfId: fileId })],
      });
      await page.reload();
      await loaded(page);
      await inspect(page);
      await open(page);
      await clickToolbarButton(page, '#pr-tool-hl');
      await page.locator('#pr-hl-eraser').click();
      await page.locator('.pdf-mark-underline').first().click();
      await expect.poll(() => metric(page, id)).toMatchObject(initial);
      expect((await metric(page, id)).contributors).toBeUndefined();
      await page.reload();
      await loaded(page);
      await papers(page);
      await page.locator('[data-rp-section=matrix]').click();
      const card = page.locator('.rs-papers-source');
      await expect(card).toHaveCount(1);
      await expect(card.locator('[data-rp-page="1"]')).toHaveAttribute('data-rp-file', fileId);
      await expect(card.locator('[data-rp-origin=saved] .rs-papers-passage')).toHaveText(originalText);
      if (model) await expect(card).toContainText('Verified matrix · Local model answer');
      await card.getByRole('button', { name: 'Capture answer' }).click();
      await page.locator('#rs-editor form').getByRole('button', { name: 'Save evidence' }).click();
      await expect(page.locator('#rs-editor')).toHaveCount(0);
      expect(await evidence(page)).toMatchObject({ text: initial.value, pdfId: fileId, page: 1, checked: false,
        kind: model ? 'Verified matrix · Local model answer' : 'Verified matrix' });
      expect(pageErrors).toEqual([]);
    });
}

test('two explicit saves of the same words on different files expose both sources through reload', async ({ page, pageErrors }) => {
  const correction = Buffer.concat([original, Buffer.from('\n% corrections\n')]);
  await setup(page, correction);
  const a = await saved(page);
  await open(page);
  await sendMetric(page);
  await inspect(page);
  await promote(page);
  await expect(page.locator('#status-toast')).toContainText('now the primary file');
  const b = await saved(page);
  expect(b.fileId).not.toBe(a.fileId);
  await open(page);
  await sendMetric(page);
  await sendMetric(page);
  await page.reload();
  await loaded(page);
  expect((await metric(page, a.id)).entries.map((e: { sourcePdfId: string }) => e.sourcePdfId)).toEqual([a.fileId, b.fileId]);
  await papers(page);
  await page.locator('[data-rp-section=matrix]').click();
  const cards = page.locator('.rs-papers-source');
  await expect(cards).toHaveCount(2);
  const older = cards.filter({ hasText: 'different PDF' });
  await expect(older).toHaveCount(1);
  await expect(older.locator('[data-rp-page],[data-rp-capture]')).toHaveCount(0);
  const current = cards.filter({ has: page.locator(`[data-rp-file="${b.fileId}"]`) });
  await expect(current).toHaveCount(1);
  await current.locator('summary').click();
  await current.getByRole('button', { name: 'Capture saved text' }).click();
  await page.locator('#rs-editor form').getByRole('button', { name: 'Save evidence' }).click();
  await expect(page.locator('#rs-editor')).toHaveCount(0);
  expect(await evidence(page)).toMatchObject({ pdfId: b.fileId, page: 1, text: originalText });
  await page.locator('[data-rp-section=matrix]').click();
  await page.locator('[data-rp-matrix]').click();
  const cell = page.locator('td').filter({ has: page.locator(`[data-sm-doc="${a.id}"][data-sm-col=metric]`) });
  await expect(cell.locator('[data-sm-src-unavailable]')).toHaveCount(1);
  await expect(cell.locator('[data-sm-src-doc]')).toHaveAttribute('data-sm-src-file', b.fileId);
  await cell.locator('[data-sm-src-doc]').click();
  await expect(page.locator('.pdf-evidence-rect').first()).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('a checked reading note keeps a printed page beyond the measured PDF as text after reload', async ({ page, pageErrors }) => {
  await setup(page);
  const { fileId } = await saved(page);
  await open(page);
  await papers(page);
  await page.locator('[data-rp-note]').click();
  const form = page.locator('#rs-editor form');
  await form.locator('[name=text]').fill('See the printed page number.');
  await form.locator('[name=page]').fill('19');
  await expect(form.locator('[data-printed-page]')).toContainText('This PDF has 1 page');
  await form.locator('[name=checked]').check();
  await form.getByRole('button', { name: 'Save evidence' }).click();
  await expect(form).toHaveCount(0);
  expect(await evidence(page)).toMatchObject({ checked: true, page: 19, pdfId: fileId, pdfPageCount: 1 });
  await page.reload();
  await loaded(page);
  await papers(page);
  await page.locator('[data-section-nav=evidence]').click();
  const card = page.locator('[data-evidence]');
  await expect(card).toContainText('Page 19 is a printed locator');
  await expect(card.locator('[data-act=source]')).toHaveCount(0);
  await card.locator('[data-act=edit]').click();
  await expect(form.locator('[name=page]')).toHaveValue('19');
  await form.locator('[name=page]').fill('1');
  await expect(form.locator('[data-printed-page]')).toBeHidden();
  await expect(form.locator('[name=checked]')).not.toBeChecked();
  await form.getByRole('button', { name: 'Save changes' }).click();
  await card.locator('[data-act=source]').click();
  await expect(layer(page)).toContainText(originalText);
  expect(pageErrors).toEqual([]);
});

test('a cold Reader reports an out-of-range source instead of substituting a page', async ({ page, pageErrors }) => {
  await setup(page);
  // The first request predates measurement. A catalog estimate cannot prove
  // that a PDF is short (the page-three test also starts with a one-page estimate).
  await papers(page);
  await page.locator('[data-rp-note]').click();
  const form = page.locator('#rs-editor form');
  await form.locator('[name=text]').fill('A printed locator before the first opening');
  await form.locator('[name=page]').fill('19');
  await form.getByRole('button', { name: 'Save evidence' }).click();
  await expect(form).toHaveCount(0);
  await page.locator('[data-section-nav=evidence]').click();
  await page.locator('[data-act=source]').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Page 19 is a printed locator' })).toBeVisible();
  await expect(layer(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Open PDF at page 1' }).click();
  await expect(layer(page)).toContainText(originalText);
  await expect(page.locator('.pdf-evidence-rect')).toHaveCount(0);
  await papers(page);
  await page.locator('[data-section-nav=evidence]').click();
  await expect(page.locator('[data-evidence]')).toContainText('Page 19 is a printed locator');
  await expect(page.locator('[data-act=source]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

const start = 'First result.';
const end = 'Second finding.';
const report = Buffer.from(pdfWithText(`Exclude this. ${start}\f${end} More unselected words.`));
for (const native of [false, true]) {
  test('a partial selection across a page break saves only the text and rectangles on each ' +
    (native ? 'native' : 'browser') + ' page', async ({ page, pageErrors }) => {
    let id: string, pdfId: string;
    if (native) {
      ({ id, pdfId } = await nativePdfPair(page, report));
      await boot(page);
      await loaded(page, true);
      await inspect(page);
    } else {
      await setup(page, supplement, report);
      ({ id, fileId: pdfId } = await saved(page));
    }
    await open(page, start);
    const selected = await select(page, start, end, 2);
    expect(selected).toContain(start);
    expect(selected).toContain(end);
    await popup(page);
    await page.locator('.aug-popup-menu').getByRole('button', { name: 'Underline', exact: true }).click();
    await expect.poll(async () => (await details(page, id))?.highlights).toMatchObject([
      { page: 1, text: start, style: 'underline' }, { page: 2, text: end, style: 'underline' },
    ]);
    const marks = (await details(page, id)).highlights;
    for (const mark of marks) {
      expect(mark.rects).toHaveLength(1);
      expect(mark.rects[0].width).toBeGreaterThan(0);
      expect(mark.rects[0].height).toBeLessThan(0.08);
    }
    expect(marks[0].rects[0].left).toBeGreaterThan(marks[1].rects[0].left);
    if (native) {
      const writes = await page.evaluate(() => JSON.parse(sessionStorage.getItem('annotations') ?? '[]'));
      expect(writes).toHaveLength(2);
      for (const [i, mark] of marks.entries()) {
        const { left, top, width, height } = mark.rects[0];
        expect(writes[i]).toMatchObject({
          docId: id, expectedBlake3: pdfId.slice(7), page: i + 1, quote: mark.text,
          quads: [{ x: left, y: top, w: width, h: height }],
        });
      }
    } else {
      await expect.poll(() => metric(page, id)).toMatchObject({ contributors: [
        expect.objectContaining({ page: 1, pdfId, quote: start }), expect.objectContaining({ page: 2, pdfId, quote: end }),
      ] });
      await select(page, start, end, 2);
      await popup(page);
      await page.getByRole('button', { name: 'Send Selection → Matrix (Methodology)', exact: true }).click();
      await expect(page.locator('#status-toast')).toContainText('Saved selection');
      const entries = await page.evaluate((id) =>
        JSON.parse(localStorage.getItem('folio_synthesis_matrix_v7')!).cells[id].methodology.entries, id);
      expect(entries).toMatchObject([
        { sourcePage: 1, sourceQuote: start, sourcePdfId: pdfId }, { sourcePage: 2, sourceQuote: end, sourcePdfId: pdfId },
      ]);
    }
    await page.reload();
    await loaded(page, native);
    await papers(page);
    await page.locator('[data-rp-section=annotations]').click();
    const cards = page.locator('.rs-papers-source');
    await expect(cards).toHaveCount(2);
    await expect(cards.locator('.rs-papers-passage')).toHaveText([start, end]);
    await cards.filter({ has: page.locator('[data-rp-page="2"]') }).locator('[data-rp-capture]').click();
    const form = page.locator('#rs-editor form');
    await expect(form.locator('[name=text]')).toHaveValue(end);
    await expect(form.locator('[name=page]')).toHaveValue('2');
    await form.getByRole('button', { name: 'Save evidence' }).click();
    await expect(form).toHaveCount(0);
    expect(await evidence(page)).toMatchObject({ page: 2, pdfId, text: end });
    expect(pageErrors).toEqual([]);
  });
}

const caption = 'Figure 2. Results by treatment group.';
const illustrated = Buffer.from(pdfWithText('See Figure 2 for results.\f' + caption));

async function showPins(page: Page) {
  if (await page.locator('#pr-close-portal').isVisible()) return;
  await clickToolbarButton(page, '#pr-btn-explore');
  await page.locator('.aug-menu-item').filter({ hasText: 'Show Sioyek Portal Split' }).click();
  await expect(page.locator('#pr-close-portal')).toBeVisible();
}

for (const native of [false, true]) {
  test('a pinned figure commits to its displayed ' + (native ? 'native' : 'browser') +
    ' file and recovers the caption and page after two promotions', async ({ page, pageErrors }) => {
    if (native) {
      await nativePdfPair(page, illustrated);
      await boot(page);
      await loaded(page, true);
      await inspect(page);
    } else await setup(page, supplement, illustrated);
    const primary = page.locator('.att-row.is-primary .att-title');
    const originalName = native ? 'original.pdf' : await primary.innerText();
    expect(originalName).toMatch(/\.pdf$/);
    await open(page, 'Figure 2');
    expect(await select(page, 'Figure 2')).toBe('Figure 2');
    await page.keyboard.press('Alt+Enter');
    const popup = page.locator('#reader-portal-pop');
    await expect(popup).toContainText(caption);
    const pin = popup.locator('[data-rp-pin]');
    // Fail the real pin path once. A refused operation must leave no success
    // message or optimistic pin that could block a second attempt.
    await page.evaluate((native) => {
      if (native) sessionStorage.setItem('reject-pin', '1');
      else {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (doc, key) {
          if (this.name === 'docs' && doc.portals?.length) {
            IDBObjectStore.prototype.put = put;
            this.transaction.abort();
            return {} as IDBRequest<IDBValidKey>;
          }
          return put.call(this, doc, key);
        };
      }
    }, native);
    await pin.click();
    await expect(page.locator('#status-toast')).toContainText(/Could not pin|Pin refused/i);
    await expect(pin).toBeEnabled();
    await page.evaluate(() => sessionStorage.removeItem('reject-pin'));
    await pin.click();
    await expect(page.locator('#status-toast')).toContainText('Pinned Figure 2');
    if (native) {
      const args = await page.evaluate(() => JSON.parse(sessionStorage.getItem('pin:' + 'a'.repeat(64))!));
      expect(args).toMatchObject({ sourcePage: 1, targetPage: 2, label: 'Figure 2', caption, expectedBlake3: 'a'.repeat(64) });
    }
    for (const state of ['original', 'supplement', 'restored']) {
      if (state !== 'original') {
        await inspect(page);
        await promote(page);
        await expect(primary).toHaveText(state === 'supplement' ? 'supplement.pdf' : originalName);
      }
      await page.reload();
      await loaded(page, native);
      await inspect(page);
      await open(page, state === 'supplement' ? supplementText : 'Figure 2');
      await showPins(page);
      if (state === 'supplement') {
        await expect(page.locator('[data-portal-idx]')).toHaveCount(0);
        await expect(page.getByText(caption, { exact: true })).toHaveCount(0);
        continue;
      }
      await expect(page.locator('[data-portal-idx]')).toHaveText('Figure 2');
      await expect(page.locator('[data-portal-caption]')).toHaveText(caption);
      await expect(page.locator('#pr-jump-portal')).toHaveText('Open page 2');
      await expect(layer(page)).toContainText('Figure 2');
      await page.locator('#pr-jump-portal').click();
      await expect(page.locator('#pr-page-input')).toHaveValue('2');
      await expect(page.locator('[data-pdf-text-layer="2"] span').first()).toBeInViewport();
    }
    expect(pageErrors).toEqual([]);
  });
}

test('direct evidence from a selection across pages lets the reader choose one exact passage', async ({ page, pageErrors }) => {
  await setup(page, supplement, report);
  const { fileId } = await saved(page);
  await open(page, start);
  await select(page, start, end, 2);
  await popup(page);
  await page.getByRole('button', { name: 'Save as evidence in Research Studio' }).click();
  await expect(page.locator('.aug-popup-menu button')).toHaveText(['Page 1 · ' + start, 'Page 2 · ' + end]);
  await page.getByRole('button', { name: 'Page 2 · ' + end, exact: true }).click();
  const form = page.locator('#rs-editor form');
  await expect(form.locator('[name=text]')).toHaveValue(end);
  await expect(form.locator('[name=page]')).toHaveValue('2');
  await form.getByRole('button', { name: 'Save evidence' }).click();
  await expect(form).toHaveCount(0);
  expect(await evidence(page)).toMatchObject({ text: end, page: 2, pdfId: fileId, kind: 'Direct quote' });
  expect(pageErrors).toEqual([]);
});

async function previewFigure(page: Page) {
  await open(page, 'Figure 2');
  expect(await select(page, 'Figure 2')).toBe('Figure 2');
  await page.keyboard.press('Alt+Enter');
  await expect(page.locator('#reader-portal-pop')).toContainText(caption);
  return page.locator('[data-rp-pin]');
}

for (const archived of [false, true]) {
  test('a private backup reconnects ' + (archived ? 'an archived' : 'an active') +
    ' portal only to its original PDF', async ({ page, browser, pageErrors }) => {
    await setup(page, supplement, illustrated);
    const { id, fileId } = await saved(page);
    await (await previewFigure(page)).click();
    await expect(page.locator('#status-toast')).toContainText('Pinned Figure 2');
    if (archived) {
      await inspect(page);
      await promote(page);
      await expect(page.locator('#status-toast')).toContainText('now the primary file');
    }
    const snapshot = async (owner: Page) => {
      await owner.keyboard.press('Control+Alt+b');
      const [download] = await Promise.all([owner.waitForEvent('download'), owner.locator('#svm-export').click()]);
      const text = await readFile((await download.path())!, 'utf8');
      await owner.keyboard.press('Escape');
      return text;
    };
    const text = await snapshot(page);
    const backup = JSON.parse(text).library;
    const [pin] = backup.browserPortalFiles[id][fileId];
    expect(pin).toMatchObject({ id: expect.any(String), pdfId: fileId, sourcePage: 1, page: 2, caption });
    expect(backup.docs[0].portals).toEqual([]);
    expect(text).not.toContain('localPdfBytes');
    const fresh = await browser.newPage({ baseURL: new URL(page.url()).origin, serviceWorkers: 'block' });
    try {
      fresh.on('pageerror', (error) => pageErrors.push(error.message));
      await fresh.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
      await boot(fresh);
      await fresh.keyboard.press('Control+Alt+b');
      await fresh.locator('#svm-restore-file').setInputFiles({
        name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text),
      });
      await Promise.all([fresh.waitForEvent('load'), fresh.locator('#svm-restore-confirm').click()]);
      await loaded(fresh);
      expect(JSON.parse(await snapshot(fresh)).library.browserPortalFiles[id][fileId]).toEqual([pin]);
      await inspect(fresh);
      const [picker] = await Promise.all([fresh.waitForEvent('filechooser'), fresh.locator('#att-add').click()]);
      const match = file('renamed.pdf', illustrated);
      await picker.setFiles(archived ? [file('original.pdf', supplement), match] : [match]);
      await expect(fresh.locator('#status-toast')).toContainText('Added');
      if (archived) {
        await open(fresh, supplementText);
        await showPins(fresh);
        await expect(fresh.locator('[data-portal-idx]')).toHaveCount(0);
        await inspect(fresh);
        await promote(fresh);
        await expect(fresh.locator('#status-toast')).toContainText('now the primary file');
      }
      await open(fresh, 'Figure 2');
      await showPins(fresh);
      await expect(fresh.locator('[data-portal-caption]')).toHaveText(caption);
      await fresh.locator('#pr-jump-portal').click();
      await expect(fresh.locator('#pr-page-input')).toHaveValue('2');
      await fresh.reload();
      await loaded(fresh);
      await inspect(fresh);
      await open(fresh, 'Figure 2');
      await showPins(fresh);
      await expect(fresh.locator('[data-portal-idx]')).toHaveText('Figure 2');
      await expect(fresh.locator('[data-portal-caption]')).toHaveText(caption);
      expect(pageErrors).toEqual([]);
    } finally {
      await fresh.close();
    }
  });
}

test('a portal preview cannot write to a replacement PDF after a missed peer update', async ({ page, pageErrors }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'BroadcastChannel', { value: undefined });
    window.addEventListener('storage', (event) => event.stopImmediatePropagation(), true);
  });
  await setup(page, supplement, illustrated);
  const peer = await otherWindow(page, pageErrors);
  const pin = await previewFigure(page);
  // Crossing the gap to the controls can take longer than the hover
  // dismissal timeout. Focus acquired via Alt+Enter must keep them alive.
  await expect(page.locator('[data-rp-close]')).toBeFocused();
  await page.mouse.move(2, 2);
  await promote(peer);
  await expect(peer.locator('#status-toast')).toContainText('now the primary file');
  await pin.hover();
  await page.waitForTimeout(350); // longer than the 260 ms pointer-leave grace period
  await expect(pin).toBeVisible();
  await pin.click();
  await expect(page.locator('#status-toast')).toContainText('Another tab changed the same paper');
  await expect(pin).toBeEnabled();
  await page.reload();
  await loaded(page);
  await inspect(page);
  await open(page, supplementText);
  await showPins(page);
  await expect(page.locator('[data-portal-idx]')).toHaveCount(0);
  await peer.close();
  expect(pageErrors).toEqual([]);
});

for (const native of [false, true]) {
  test('a ' + (native ? 'native' : 'browser') +
    ' portal window opens the selected file and rejects stale or out-of-range requests', async ({ page, pageErrors }) => {
    let id: string, fileId: string;
    if (native) {
      ({ id, pdfId: fileId } = await nativePdfPair(page, illustrated));
      await boot(page);
      await loaded(page, true);
      await inspect(page);
    } else {
      await page.context().addInitScript(AUDIT_SCRIPT);
      await page.context().route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,
        (route) => route.abort('internetdisconnected'));
      await setup(page, supplement, illustrated);
      ({ id, fileId } = await saved(page));
    }
    const pin = await previewFigure(page);
    await pin.click();
    await expect(page.locator('#status-toast')).toContainText('Pinned Figure 2');
    await showPins(page);
    const button = page.locator('[data-open-portal]');
    let portal: Page;
    if (native) {
      await button.click();
      await expect(page.locator('#status-toast')).toContainText('Opened a portal window on page 2');
      const args = await page.evaluate(() => JSON.parse(sessionStorage.getItem('portal-window')!));
      expect(args).toMatchObject({ targetDocId: id, fileId, page: 2, libraryId: 'library-native' });
      expect(args.portalId).toContain(fileId);
      const params = new URLSearchParams({
        view: 'portal', lib: args.libraryId, doc: args.targetDocId, file: args.fileId, page: String(args.page),
      });
      portal = page;
      await portal.goto('/?' + params);
    } else {
      const opened = page.waitForEvent('popup');
      await button.click();
      portal = await opened;
      portal.on('pageerror', (error) => pageErrors.push(error.message));
    }
    await expect(portal.locator('#pw-text')).toContainText(caption);
    const link = new URL(portal.url());
    expect(link.searchParams.get('file')).toBe(fileId);
    expect(link.searchParams.get('doc')).toBe(id);
    await expect(portal.locator('#pw-page')).toHaveText('p.2 / 2');
    await expect(portal.locator('#pw-next')).toBeDisabled();
    await portal.locator('#pw-prev').click();
    await expect(portal.locator('#pw-text')).toContainText('See Figure 2 for results.');
    await expect(portal.locator('#pw-prev')).toBeDisabled();
    await expect(portal.locator('#pw-next')).toBeFocused();
    await portal.keyboard.press('Enter');
    await expect(portal.locator('#pw-text')).toContainText(caption);
    await expect(portal.locator('#pw-prev')).toBeFocused();
    await portal.setViewportSize({ width: 400, height: 640 });
    expectAccessible(await audit(portal), 'Portal window');
    const width = await portal.locator('#pw-canvas').evaluate((el) => el.clientWidth);
    await portal.locator('#pw-zin').click();
    await expect(portal.locator('#pw-text')).toContainText(caption);
    expect(await portal.locator('#pw-canvas').evaluate((el) => el.clientWidth)).toBeGreaterThan(width);
    await portal.locator('#pw-theme').click();
    await expect(portal.locator('#pw-text')).toContainText(caption);
    expectAccessible(await audit(portal), 'Dark portal window');
    for (const [key, value, message] of [
      ['page', '19', 'Page 19 is outside this PDF'], ['lib', 'another-library', 'Could not open this portal'],
      ['file', 'file-incorrect', 'no longer the primary file'],
    ]) {
      const stale = new URL(link);
      stale.searchParams.set(key, value);
      await portal.goto(stale.toString());
      await expect(portal.getByRole('alert')).toContainText(message);
      await expect(portal.locator('#pw-canvas')).toHaveCount(0);
    }
    if (!native) {
      await inspect(page);
      await promote(page);
      await expect(page.locator('#status-toast')).toContainText('now the primary file');
      await portal.goto(link.toString());
      await expect(portal.getByRole('alert')).toContainText('no longer the primary file');
      await expect(portal.locator('#pw-canvas')).toHaveCount(0);
      await portal.close();
    }
    expect(pageErrors).toEqual([]);
  });
}
