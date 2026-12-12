import type { Page } from '@playwright/test';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('folio_clip_stack_v1') ?? '{"clips":[]}'));
const pending = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('folio_clip_pending/')).length);

async function reader(page: Page, captureAll = true, dedupe = true) {
  await page.addInitScript(({ captureAll, dedupe }) => {
    if (!localStorage.getItem('folio_clip_stack_v1')) {
      localStorage.setItem('folio_clip_stack_v1', JSON.stringify({ version: 1, clips: [], collectionMode: false, captureAll, dedupe }));
    }
  }, { captureAll, dedupe });
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-open]').first().click();
  await expect(page.locator('#pr-stage [data-pdf-text-layer="1"] span').nth(3)).toBeVisible({ timeout: 15000 });
}

async function nativeCopy(page: Page) {
  const span = page.locator('#pr-stage [data-pdf-text-layer="1"] span').nth(3);
  await span.selectText();
  return span.evaluate((target) => {
    const data = new DataTransfer();
    target.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }));
    return {
      pending: Object.keys(localStorage).filter((k) => k.startsWith('folio_clip_pending/')).length,
      selection: window.getSelection()?.toString().trim().replace(/\s+/g, ' '),
    };
  });
}

test('Reader opt-out covers the actual selection, while the explicit keyboard action saves once', async ({ page, pageErrors }) => {
  await reader(page, false, false);
  const result = await nativeCopy(page);
  expect(result.selection?.length).toBeGreaterThan(1);
  expect(result.pending).toBe(0);
  expect((await saved(page)).clips).toHaveLength(0);
  await page.keyboard.press('Control+Shift+C');
  await expect.poll(() => pending(page)).toBe(0);
  await expect.poll(async () => (await saved(page)).clips.length).toBe(1);
  const first = (await saved(page)).clips[0];
  expect(first).toMatchObject({ text: result.selection, page: 1, contentType: 'quote' });
  expect(first.provenanceUrl).toMatch(/^folio:\/\/doc\//);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  expect((await saved(page)).clips).toEqual([first]);
  expect(pageErrors).toEqual([]);
});

test('native reader copies have only one owner even when duplicate filtering is disabled', async ({ page, pageErrors }) => {
  await reader(page, true, false);
  const result = await nativeCopy(page);
  expect(result.pending).toBe(1);
  await expect.poll(() => pending(page)).toBe(0);
  expect((await saved(page)).clips).toMatchObject([{ text: result.selection, page: 1, contentType: 'quote' }]);
  expect(pageErrors).toEqual([]);
});

test('identical words in different places get distinct highlight links on the same page', async ({ page, pageErrors }) => {
  await reader(page);
  await clickToolbarButton(page, '#pr-tool-hl');
  const word = await page.locator('#pr-stage [data-pdf-text-layer="1"]').evaluate((layer) => {
    const seen = new Map<string, { node: Node; offset: number }>();
    for (const span of layer.querySelectorAll('span')) {
      const node = span.firstChild;
      if (!node || node.nodeType !== Node.TEXT_NODE) continue;
      for (const match of (node.textContent ?? '').matchAll(/\b[a-z]{3,}\b/g)) {
        const earlier = seen.get(match[0]);
        if (!earlier) { seen.set(match[0], { node, offset: match.index }); continue; }
        if (earlier.node === node) continue;
        for (const pos of [earlier, { node, offset: match.index }]) {
          const range = document.createRange();
          range.setStart(pos.node, pos.offset);
          range.setEnd(pos.node, pos.offset + match[0].length);
          const selection = window.getSelection()!;
          selection.removeAllRanges();
          selection.addRange(range);
          pos.node.parentElement!.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        }
        return match[0];
      }
    }
    return '';
  });
  expect(word.length).toBeGreaterThan(2);
  await expect.poll(() => pending(page)).toBe(0);
  const clips = (await saved(page)).clips;
  expect(clips).toHaveLength(2);
  const links = clips.map((c: { text: string; provenanceUrl: string }) => {
    expect(c.text).toBe(word);
    return new URL(c.provenanceUrl).searchParams;
  });
  const ids = await page.locator('[data-pdf-hl-layer="1"] [data-hl-id]').evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-hl-id')));
  for (const link of links) {
    expect(ids).toContain(link.get('ann'));
    expect(link.get('rect')).toBeTruthy();
  }
  expect(links[0].get('ann')).not.toEqual(links[1].get('ann'));
  expect(links[0].get('rect')).not.toEqual(links[1].get('rect'));
  expect(pageErrors).toEqual([]);
});

test('a camera or equation that could not be saved never reports success', async ({ page, pageErrors }) => {
  await reader(page);
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('folio_clip_pending/') || key === 'folio_clip_stack_v1') throw new DOMException('Full', 'QuotaExceededError');
      set.call(this, key, value);
    };
  });
  await clickToolbarButton(page, '#pr-tool-cam');
  const sheet = (await page.locator('#pr-stage [data-page-sheet="1"]').boundingBox())!;
  const x = sheet.x + sheet.width * 0.1, y = sheet.y + sheet.height * 0.12;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 145, y + 83, { steps: 6 });
  await page.mouse.up();
  await page.locator('#cam-stack').click();
  await expect(page.locator('.qiqqa-statusbar')).toContainText('Snapshot not saved');
  await page.locator('#cam-equation').click();
  await page.locator('#eq-latex').fill('S = a + b');
  await page.locator('#eq-stack').click();
  await expect(page.locator('.qiqqa-statusbar')).toContainText('Equation not saved');
  expect(await pending(page)).toBe(0);
  expect((await saved(page)).clips).toEqual([]);
  expect(pageErrors).toEqual([]);
});
