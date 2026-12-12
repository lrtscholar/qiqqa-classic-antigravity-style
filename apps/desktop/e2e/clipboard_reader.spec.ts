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
  return page.evaluate(async () => {
    // Resolve, select and dispatch together. The Reader can replace the
    // text layer between a Playwright locator lookup and its evaluation.
    const current = () => document.querySelectorAll('#pr-stage [data-pdf-text-layer="1"] span')[3];
    for (let tries = 0; tries < 120 && !current(); tries++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    const target = current();
    if (!target) throw new Error('The first page has no selectable text.');
    const selected = window.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(target);
    selected.removeAllRanges();
    selected.addRange(range);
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

async function cameraCrop(page: Page) {
  await clickToolbarButton(page, '#pr-tool-cam');
  const sheet = (await page.locator('#pr-stage [data-page-sheet="1"]').boundingBox())!;
  const x = sheet.x + sheet.width * 0.1, y = sheet.y + sheet.height * 0.12;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 145, y + 83, { steps: 6 });
  await page.mouse.up();
}

test('a failed image decoder keeps both crop fallbacks and still allows a plain LaTeX copy', async ({ page, pageErrors }) => {
  await reader(page);
  await page.evaluate(() => {
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = function () {
      if (this.alt === 'Snapshot' || this.alt === 'Cropped equation') return Promise.reject(new DOMException('Invalid image'));
      return decode.call(this);
    };
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (text: string) => { document.body.dataset.testCopied = text; },
    } });
    window.addEventListener('folio:clip', () => { document.body.dataset.testEmitted = 'true'; });
  });
  await cameraCrop(page);
  await page.locator('#cam-stack').click();
  await expect(page.locator('.qiqqa-statusbar')).toContainText('Snapshot not saved. The image could not be read.');
  await page.locator('#cam-equation').click();
  await page.locator('#eq-latex').fill('S = a + b');
  await page.locator('#eq-stack').click();
  await expect(page.locator('.qiqqa-statusbar')).toContainText('Equation not saved. The image could not be read.');
  await expect(page.locator('#eq-latex')).toHaveValue('S = a + b');
  await expect(page.locator('#eq-source')).toContainText('Your edited LaTeX');
  await page.locator('#eq-copy').click();
  await expect(page.locator('body')).toHaveAttribute('data-test-copied', 'S = a + b');
  expect(await page.locator('body').getAttribute('data-test-emitted')).toBeNull();
  expect(await pending(page)).toBe(0);
  expect((await saved(page)).clips).toEqual([]);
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
  await cameraCrop(page);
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

test('a pinned unpadded image survives reload and editing another clip without a byte change', async ({ page, pageErrors }) => {
  await boot(page);
  const original = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 12;
    // Select an encoding with trailing padding on the current browser.
    let png = '';
    for (let width = 12; width < 48; width++) {
      canvas.width = width;
      png = canvas.toDataURL();
      if (png.endsWith('=')) break;
    }
    if (!png.endsWith('=')) throw new Error('No padded test encoding');
    const url = png.replace(/=+$/, '');
    const decoded = new Image();
    decoded.src = url;
    await decoded.decode();
    localStorage.setItem('folio_clip_stack_v1', JSON.stringify({
      version: 1, clips: [{ id: 'pinned', contentType: 'image', text: 'Pinned image', imageDataUrl: url, pinned: true }],
    }));
    return url;
  });
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  expect(await page.evaluate(() => !window.dispatchEvent(new CustomEvent('folio:clip', {
    detail: { text: 'Unrelated new passage' }, cancelable: true,
  })))).toBe(true);
  await expect.poll(() => pending(page)).toBe(0);
  const state = await saved(page);
  expect(state.clips).toHaveLength(2);
  expect(state.clips[0]).toMatchObject({ id: 'pinned', pinned: true, imageDataUrl: original });
  expect(pageErrors).toEqual([]);
});

test('actual PNG, JPEG and WebP crops work while corrupt headers and empty frame shells keep the fallback', async ({ page, pageErrors }) => {
  await boot(page);
  const outcome = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 51;
    canvas.height = 23;
    const painter = canvas.getContext('2d')!;
    painter.fillStyle = '#451f87';
    painter.fillRect(5, 2, 34, 11);
    const valid = ['png', 'jpeg', 'webp'].map((mime) => canvas.toDataURL('image/' + mime));
    const bytes = atob(valid[0].split(',')[1]);
    const bad = [
      'data:image/png;base64,' + btoa(bytes.slice(0, 16) + '\0\0\0\0' + bytes.slice(20)),
      'data:image/jpeg;base64,' + btoa('\xff\xd8\xff\xda' + '\0'.repeat(26) + '\xff\xd9'),
      'data:image/webp;base64,' + btoa('RIFF\x18\0\0\0WEBPVP8 ' + '\0'.repeat(16)),
    ];
    const send = (imageDataUrl: string) => !window.dispatchEvent(new CustomEvent('folio:clip', {
      cancelable: true, detail: { text: 'Crop', contentType: 'image', imageDataUrl },
    }));
    const results = [];
    for (const url of [...bad, ...valid]) {
      const img = new Image();
      img.src = url;
      const decoded = await img.decode().then(() => true, () => false);
      results.push({ decoded, accepted: send(url) });
    }
    return results;
  });
  expect(outcome.map((v) => v.decoded)).toEqual([false, false, false, true, true, true]);
  expect(outcome.map((v) => v.accepted)).toEqual(outcome.map((v) => v.decoded));
  await expect.poll(() => pending(page)).toBe(0);
  expect((await saved(page)).clips).toHaveLength(3);
  expect(pageErrors).toEqual([]);
});

test('a matching document ID from another library cannot append to the wrong literature note', async ({ page, pageErrors }) => {
  await boot(page);
  const notes = () => page.evaluate(() => JSON.parse(localStorage.getItem('folio_knowledge_suites_v1') ?? '{}')
    .obsidian?.notes as { id: string; body: string; citationLibraryId?: string;
      capturedPapers?: { libraryId?: string; docId: string }[] }[] ?? []);
  const send = async (text: string, sourceLibraryId: string) => {
    const taken = await page.evaluate(({ text, sourceLibraryId }) => !window.dispatchEvent(new CustomEvent('folio:clip', {
      cancelable: true, detail: { text, contentType: 'quote', sourceLibraryId, sourceDocId: 'doc-fsrs',
        citekey: 'ye2022stochastic', page: 1 },
    })), { text, sourceLibraryId });
    expect(taken).toBe(true);
    await expect.poll(() => pending(page)).toBe(0);
    if (!await page.locator('.cs-pane').isVisible()) await page.keyboard.press('Control+Alt+v');
    await expect(page.locator('.cs-pane')).toBeVisible();
    const clear = page.locator('#cs-sel-none');
    if (await clear.isEnabled()) await clear.click();
    await page.locator('.cs-card').filter({ hasText: text }).locator('.cs-check').click();
    if (sourceLibraryId === 'default') {
      await page.locator('#cs-format').selectOption('obsidian');
      await expect.poll(async () => (await saved(page)).format).toBe('obsidian');
    }
    await page.locator('[data-target="vault"]').click();
    await expect.poll(async () => (await notes()).some((n) => n.body.includes(text))).toBe(true);
  };
  await send('First library passage', 'default');
  const before = (await notes()).find((n) => n.body.includes('First library passage'))!;
  await send('Second library passage', 'peer-B');
  const after = await notes();
  const foreign = after.find((n) => n.body.includes('Second library passage'))!;
  expect(foreign.id).not.toBe(before.id);
  expect(foreign.body).not.toContain('First library passage');
  expect(foreign.capturedPapers).toMatchObject([{ libraryId: 'peer-B', docId: 'doc-fsrs' }]);
  expect(after.find((n) => n.id === before.id)?.body).toBe(before.body);
  await expect(page.locator('#obs-live-preview')).toContainText('Second library passage');
  await expect(page.locator('[data-fks-open-doc="doc-fsrs"], [data-clip-doc="doc-fsrs"]')).toHaveCount(0);
  await expect(page.locator('#obs-live-preview [data-folio-prov]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('an unverified older clip cannot jump to a different paper with the same ID', async ({ page, pageErrors }) => {
  await page.addInitScript(() => {
    const key = 'folio_clip_stack_v1';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ version: 1, clips: [{
      id: 'legacy-clip', sourceDocId: 'doc-fsrs', citekey: 'foreign2022source', authors: 'Other author',
      title: 'A different paper from a prior library', text: 'Earlier passage', contentType: 'quote', page: 1,
    }] }));
  });
  await boot(page);
  await page.keyboard.press('Control+Alt+v');
  const card = page.locator('.cs-card[data-clip-id="legacy-clip"]');
  await expect(card).toBeVisible();
  await expect(card.locator('[data-act="jump"]')).toHaveCount(0);
  for (const shortcut of ['o', 'g']) {
    await card.press(shortcut);
    await expect(page.locator('[data-reader-document-id="doc-fsrs"] #pr-stage')).toHaveCount(0);
    await expect(card).toBeVisible();
  }
  expect(pageErrors).toEqual([]);
});

async function cameraText(page: Page, capture: boolean) {
  await reader(page, capture, false);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (text: string) => { document.body.dataset.testCopied = text; },
    } });
  });
  await clickToolbarButton(page, '#pr-tool-cam');
  // Draw around actual text on the first visible sheet. Different zoom
  // levels and personas move the text relative to the Reader frame.
  const box = await page.locator('#pr-stage [data-page-sheet="1"]').evaluate((sheet) => {
    const r = sheet.getBoundingClientRect(), stage = sheet.closest('#pr-stage')!.getBoundingClientRect();
    const x1 = Math.max(r.left, stage.left, 0) + 12, y1 = Math.max(r.top, stage.top, 0) + 12;
    const x2 = Math.min(r.right, stage.right, innerWidth) - 28, y2 = Math.min(r.bottom, stage.bottom, innerHeight) - 28;
    for (const span of sheet.querySelectorAll('[data-pdf-text-layer="1"] span')) {
      const rect = span.getBoundingClientRect();
      if (!span.textContent?.trim() || !rect.width || !rect.height) continue;
      const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
      if (x > x1 + 20 && x < x2 - 20 && y > y1 + 12 && y < y2 - 8) {
        return { x1: Math.max(x1, x - 140), y1: y - 12, x2: Math.min(x2, x + 140), y2: Math.min(y2, y + 75) };
      }
    }
    throw new Error('No selectable text inside the visible sheet');
  });
  await page.mouse.move(box.x1, box.y1);
  await page.mouse.down();
  await page.mouse.move(box.x2, box.y2, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('#cam-copy-tsv')).toBeEnabled();
}

test('copying tabulated camera text saves the actual table once with its source page', async ({ page, pageErrors }) => {
  await cameraText(page, true);
  await page.evaluate(() => window.addEventListener('folio:clip', (event) => {
    const rows = (event as CustomEvent).detail.tableRows;
    document.body.dataset.testTable = JSON.stringify(rows);
  }, { once: true }));
  const tsv = (await page.locator('#qiqqa-camera-modal pre').textContent())!;
  expect(tsv.trim().length).toBeGreaterThan(0);
  await page.locator('#cam-copy-tsv').click();
  await expect(page.locator('body')).toHaveAttribute('data-test-copied', tsv);
  await expect.poll(async () => (await saved(page)).clips.length).toBe(1);
  await expect.poll(() => pending(page)).toBe(0);
  const { clips } = await saved(page);
  expect(clips).toHaveLength(1);
  expect(clips[0]).toMatchObject({ contentType: 'table', page: 1, sourceLibraryId: 'default', text: tsv });
  // The event carries cells. Storage and the system clipboard use the
  // same lossless TSV, with no redundant copy of the cells in the vault.
  const rows = JSON.parse((await page.locator('body').getAttribute('data-test-table'))!);
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.flat().every((value: string) => !!value.trim())).toBe(true);
  expect(clips[0].sourceDocId).toBeTruthy();
  expect(clips[0].provenanceUrl).toMatch(/^folio:\/\/doc\//);
  expect(pageErrors).toEqual([]);
});

test('copying camera text for Word respects the Reader capture preference', async ({ page, pageErrors }) => {
  await cameraText(page, false);
  const raw = await page.locator('#cam-copy-raw').evaluate((button) => button.previousElementSibling!.textContent!);
  expect(raw.trim().length).toBeGreaterThan(0);
  await page.locator('#cam-copy-raw').click();
  await expect(page.locator('body')).toHaveAttribute('data-test-copied', raw);
  expect(await pending(page)).toBe(0);
  expect((await saved(page)).clips).toHaveLength(0);
  expect(pageErrors).toEqual([]);
});
