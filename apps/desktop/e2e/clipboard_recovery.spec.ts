import type { Page } from '@playwright/test';
import { audit, boot, expect, expectAccessible, test } from './fixtures';

const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('folio_clip_stack_v1') ?? '{"clips":[]}'));
const pending = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('folio_clip_pending/')).length);
async function stack(page: Page) {
  await page.keyboard.press('Control+Alt+v');
  await expect(page.locator('.cs-pane')).toBeVisible();
}
async function hold(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    void navigator.locks.request('folio-clip-stack', () => new Promise<void>((release) => {
      window.addEventListener('release-test-stack', () => release(), { once: true });
      resolve();
    })).catch(reject);
  }));
  return () => page.evaluate(() => window.dispatchEvent(new Event('release-test-stack')));
}

test('tagging an annotated excerpt retains both lines, its rectangle and the second same-page color', async ({ page, pageErrors }) => {
  await boot(page);
  const raw = 'First line\r\nSecond line';
  const links = ['folio://doc/doc-fsrs?page=2&rect=0.1%2C0.2%2C0.3%2C0.1&ann=first',
    'folio://doc/doc-fsrs?page=2&rect=0.1%2C0.5%2C0.3%2C0.1&ann=second'];
  const release = await hold(page);
  try {
    const queued = await page.evaluate(({ note, links }) => {
      const accepted = links.map((link, i) => !window.dispatchEvent(new CustomEvent('folio:clip', {
        cancelable: true,
        detail: { text: 'Same-page note', contentType: 'quote', sourceDocId: 'doc-fsrs', page: 2, note,
          highlightColor: i ? '#0000ff' : '#ff0000', provenanceUrl: link },
      })));
      const copies = Object.keys(localStorage).filter((k) => k.startsWith('folio_clip_pending/')).map((k) =>
        JSON.parse(localStorage.getItem(k)!).provenanceUrl);
      return { accepted, copies };
    }, { note: raw, links });
    expect(queued.accepted).toEqual([true, true]);
    expect(queued.copies.sort()).toEqual([...links].sort());
  } finally { await release(); }
  await expect.poll(() => pending(page)).toBe(0);
  await stack(page);
  await expect(page.locator('.cs-card')).toHaveCount(2);
  await page.locator('[data-act=edit]').first().click();
  await expect(page.locator('.cs-edit-note')).toHaveValue('First line\nSecond line');
  await page.locator('.cs-edit-tags').fill('method');
  await page.locator('.cs-edit-tags').press('Control+Enter');
  await expect(page.locator('.cs-edit')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  expect((await saved(page)).clips).toMatchObject([
    { note: raw, tags: ['method'], provenanceUrl: links[0], highlightColor: '#ff0000' },
    { note: raw, provenanceUrl: links[1], highlightColor: '#0000ff' },
  ]);
  expect(pageErrors).toEqual([]);
});

test('automatic capture stops on opt-out, before the writer lock is granted', async ({ page, pageErrors }) => {
  await boot(page);
  await stack(page);
  const release = await hold(page);
  try {
    await page.locator('#cs-capture').press('Space');
    await expect(page.locator('#cs-capture')).not.toBeChecked();
    await expect(page.getByText('Saving capture settings…')).toBeVisible();
    await page.evaluate(() => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', 'Private test passage');
      document.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, clipboardData }));
    });
    expect(await pending(page)).toBe(0);
    expectAccessible(await audit(page), 'Saving clipboard preference');
  } finally { await release(); }
  await expect.poll(async () => (await saved(page)).captureAll).toBe(false);
  expect((await saved(page)).clips).toEqual([]);
  await expect(page.locator('#cs-capture')).toBeFocused();
  expect(pageErrors).toEqual([]);
});

test('Shared FIFO waits for the writer before copying and advances only after an editable paste', async ({ page, pageErrors }) => {
  await boot(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (value: string) => {
        const receipt = JSON.parse(localStorage.getItem('folio_clip_stack_v1')!).queue?.receipt;
        if (receipt?.confirmed !== false) throw new Error('Missing queue reservation');
        document.body.dataset.queueText = value;
      },
    } });
    for (const text of ['First item', 'Second item']) {
      window.dispatchEvent(new CustomEvent('folio:clip', { detail: { text }, cancelable: true }));
    }
  });
  await expect.poll(() => pending(page)).toBe(0);
  await stack(page);
  await page.locator('#cs-format').selectOption('plain');
  await expect.poll(async () => (await saved(page)).format).toBe('plain');
  for (let i = 0; i < 2; i++) await page.locator('[data-act=check]').nth(i).click();
  const release = await hold(page);
  try {
    await page.locator('#cs-queue').click();
    await expect.poll(() => page.evaluate(async () =>
      (await navigator.locks.query()).pending?.some((lock) => lock.name === 'folio-clip-stack'))).toBe(true);
    expect((await saved(page)).queue).toBeNull();
    expect(await page.locator('body').getAttribute('data-queue-text')).toBeNull();
  } finally { await release(); }
  await expect(page.locator('body')).toHaveAttribute('data-queue-text', 'First item');
  await expect.poll(async () => (await saved(page)).queue?.receipt?.confirmed).toBe(true);
  await page.evaluate(() => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', document.body.dataset.queueText!);
    const field = document.createElement('textarea');
    field.id = 'queue-test-field';
    document.body.appendChild(field);
    field.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  });
  await expect(page.locator('#queue-test-field')).toHaveValue('First item');
  await expect(page.locator('body')).toHaveAttribute('data-queue-text', 'Second item');
  await expect.poll(async () => (await saved(page)).queue?.index).toBe(1);
  expect(pageErrors).toEqual([]);
});

test('snapshot refusal leaves fallback available for blank, mismatched and corrupt bytes', async ({ page, pageErrors }) => {
  await boot(page);
  const accepted = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 12;
    const png = canvas.toDataURL('image/png');
    const wrong = png.replace('image/png', 'image/jpeg');
    return ['', undefined, 'data:image/png;base64,@@@@@', wrong, png.slice(0, -4), png, canvas.toDataURL('image/jpeg'),
      canvas.toDataURL('image/webp')].map((imageDataUrl, i) => !window.dispatchEvent(new CustomEvent('folio:clip', {
        detail: { contentType: 'image', text: 'Image ' + i, imageDataUrl }, cancelable: true,
      })));
  });
  expect(accepted).toEqual([false, false, false, false, false, true, true, true]);
  await expect.poll(() => pending(page)).toBe(0);
  expect((await saved(page)).clips).toHaveLength(3);
  expect(pageErrors).toEqual([]);
});
test('a rejected desktop restore cannot clear a new peer capture when neither snapshot had clips', async ({ page, context, pageErrors }) => {
  await boot(page);
  const peer = await context.newPage();
  peer.on('pageerror', (error) => pageErrors.push(error.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(peer);
  await page.evaluate(() => {
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        invoke: async (name: string) => {
          if (name === 'list_suite_backups') return [];
          if (name === 'back_up_before_restore') return;
          if (name === 'save_studio_suite_snapshot') {
            document.body.dataset.restoring = 'yes';
            await new Promise<void>((resolve) => window.addEventListener('deny-save', () => resolve(), { once: true }));
            throw new Error('Simulated vault save failure');
          }
          throw new Error('Unexpected desktop call ' + name);
        },
      },
    });
  });
  await page.keyboard.press('Control+Alt+b');
  const bundle = {
    format: 'folio-studio-suites', version: 1, device_id: 'test', hlc: '', saved_at_ms: 1,
    entries: { folio_word_doc_v8: JSON.stringify({ blocks: [] }) },
  };
  await page.locator('#svm-restore-file').setInputFiles({
    name: 'before.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bundle)),
  });
  await page.locator('#svm-restore-confirm').click();
  await expect(page.locator('body')).toHaveAttribute('data-restoring', 'yes');
  try {
    const accepted = await peer.evaluate(() => !window.dispatchEvent(new CustomEvent('folio:clip', {
      detail: { text: 'Saved during restore' }, cancelable: true,
    })));
    expect(accepted).toBe(true);
    await expect.poll(() => pending(peer)).toBe(0);
    await expect.poll(async () => (await saved(page)).clips.length).toBe(1);
  } finally { await page.evaluate(() => window.dispatchEvent(new Event('deny-save'))); }
  await expect(page.locator('#studio-vault-modal')).toContainText(/Restore undone|Restore stopped/);
  await peer.reload();
  await expect(peer.locator('.qiqqa-statusbar')).toBeVisible();
  expect((await saved(peer)).clips).toMatchObject([{ text: 'Saved during restore' }]);
  expect(await pending(peer)).toBe(0);
  await peer.close();
  expect(pageErrors).toEqual([]);
});

test('a clip highlights its own primary reader when another page bears the same number', async ({ page, pageErrors }) => {
  await boot(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const accepted = await page.evaluate(() => {
    // Stand-ins for already visible pages earlier in the dock. The destination
    // opens in the real reader and must win even if it takes longer to render.
    for (const [id, pane] of [['doc-asreview', 'primary'], ['doc-fsrs', 'secondary']]) {
      const other = document.createElement('aside');
      other.dataset.readerDocumentId = id;
      other.dataset.readerLibraryId = 'another-library';
      const sheet = document.createElement('div');
      sheet.dataset.pageSheet = '2';
      sheet.dataset.pane = pane;
      other.append(sheet);
      document.body.prepend(other);
    }
    return !window.dispatchEvent(new CustomEvent('folio:clip', {
      cancelable: true,
      detail: { text: 'Follow a precise annotation', contentType: 'quote', sourceDocId: 'doc-fsrs', page: 2,
        provenanceUrl: 'folio://doc/doc-fsrs?page=2&rect=0.12%2C0.5%2C0.3%2C0.1&ann=second' },
    }));
  });
  expect(accepted).toBe(true);
  await expect.poll(() => pending(page)).toBe(0);
  await stack(page);
  await page.locator('.cs-card [data-act="jump"]').click();
  const mark = page.locator('[data-reader-document-id="doc-fsrs"] [data-page-sheet="2"][data-pane="primary"] .folio-prov-flash');
  await expect(mark).toBeVisible();
  await expect.poll(() => mark.evaluate((el) =>
    [el.style.left, el.style.top, getComputedStyle(el).animationName])).toEqual(['12%', '50%', 'none']);
  await expect(page.locator('[data-reader-library-id="another-library"] .folio-prov-flash')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

for (const refusal of ['quota', 'silent']) test(`a failed opt-out remains private after reload and can be saved again (${refusal})`, async ({ page, pageErrors }) => {
  await boot(page);
  await stack(page);
  await page.evaluate((mode) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'folio_clip_stack_v1') {
        if (mode === 'silent') return;
        throw new DOMException('Stack write refused', 'QuotaExceededError');
      }
      set.call(this, key, value);
    };
  }, refusal);
  await page.locator('#cs-capture').press('Space');
  const retry = page.locator('[data-cs-retry-setting="captureAll"]');
  await expect(retry).toBeVisible();
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  if (!await page.locator('.cs-pane').isVisible()) await stack(page);
  await expect(page.locator('#cs-capture')).not.toBeChecked();
  await expect(retry).toBeVisible();
  await page.evaluate(() => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'Not for capture after restarting');
    document.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, clipboardData }));
  });
  expect(await pending(page)).toBe(0);
  await retry.click();
  await expect.poll(async () => (await saved(page)).captureAll).toBe(false);
  await expect(retry).toHaveCount(0);
  expect((await saved(page)).clips).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('folio_clip_paused/captureAll'))).toBe(null);
  expect(pageErrors).toEqual([]);
});

test('an interrupted desktop restore cannot capture a private peer copy or miss a fresh local clip', async ({ page, context, pageErrors }) => {
  await boot(page);
  await stack(page);
  await page.locator('#cs-capture').press('Space');
  await expect.poll(async () => (await saved(page)).captureAll).toBe(false);
  await page.keyboard.press('Escape');
  const peer = await context.newPage();
  peer.on('pageerror', (e) => pageErrors.push(e.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(peer);
  const clipKey = 'folio_clip_stack_v1';
  const backup = {
    format: 'folio-studio-suites', version: 1, device_id: 'test', hlc: '', saved_at_ms: 1,
    entries: { [clipKey]: JSON.stringify({ version: 1, clips: [], captureAll: true, collectionMode: true }) },
  };
  await page.evaluate((key) => {
    Object.assign(window, {
      __TAURI_INTERNALS__: { invoke: async (name: string, args: { entries: Record<string, string> }) => {
        if (name === 'list_suite_backups') return [];
        if (name === 'back_up_before_restore') {
          document.body.dataset.preserved = String(args.entries[key] === localStorage.getItem(key) &&
            args.entries[key].includes('Saved just before restore'));
          return;
        }
        if (name === 'save_studio_suite_snapshot') {
          document.body.dataset.restoring = 'yes';
          await new Promise<void>((resolve) => window.addEventListener('deny-save', () => resolve(), { once: true }));
          throw new Error('Simulated vault save failure');
        }
        throw new Error('Unexpected desktop call ' + name);
      } },
    });
  }, clipKey);
  await page.keyboard.press('Control+Alt+b');
  const select = () => page.locator('#svm-restore-file').setInputFiles({
    name: 'older.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  });
  await select();
  await expect(page.locator('#svm-restore-confirm')).toBeVisible();
  await peer.evaluate(() => window.dispatchEvent(new CustomEvent('folio:clip', {
    cancelable: true, detail: { text: 'Saved just before restore' },
  })));
  await expect.poll(async () => (await saved(peer)).clips.length).toBe(1);
  await page.locator('#svm-restore-confirm').click();
  await expect(page.locator('#studio-vault-modal')).toContainText('Clipboard Stack changed');
  await select();
  await page.locator('#svm-restore-confirm').click();
  await expect(page.locator('body')).toHaveAttribute('data-restoring', 'yes');
  try {
    await expect(page.locator('body')).toHaveAttribute('data-preserved', 'true');
    expect(await saved(peer)).toMatchObject({ clips: [], captureAll: false, collectionMode: false });
    await peer.evaluate(() => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', 'This private text must not enter the queue');
      document.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, clipboardData }));
    });
    expect(await pending(peer)).toBe(0);
  } finally { await page.evaluate(() => window.dispatchEvent(new Event('deny-save'))); }
  await expect(page.locator('#studio-vault-modal')).toContainText(/Restore undone|Restore stopped/);
  await peer.reload();
  await expect(peer.locator('.qiqqa-statusbar')).toBeVisible();
  expect(await saved(peer)).toMatchObject({
    clips: [{ text: 'Saved just before restore' }], captureAll: false, collectionMode: false,
  });
  expect(await pending(peer)).toBe(0);
  await peer.close();
  expect(pageErrors).toEqual([]);
});

test('an explicit text join keeps both pinned snapshots byte for byte after reload', async ({ page, pageErrors }) => {
  await boot(page);
  const images = await page.evaluate(() => ['#0000cc', '#cc4400'].map((color) => {
    const canvas = document.createElement('canvas');
    canvas.width = 12;
    canvas.height = 12;
    const drawing = canvas.getContext('2d')!;
    drawing.fillStyle = color;
    drawing.fillRect(0, 0, 12, 12);
    const imageDataUrl = canvas.toDataURL();
    const accepted = !window.dispatchEvent(new CustomEvent('folio:clip', {
      detail: { contentType: 'image', text: 'Snapshot on page 2', imageDataUrl }, cancelable: true,
    }));
    if (!accepted) throw new Error('A valid clip was refused.');
    return imageDataUrl;
  }));
  await expect.poll(() => pending(page)).toBe(0);
  await stack(page);
  const cards = page.locator('.cs-card');
  await expect(cards).toHaveCount(2);
  await page.locator('#cs-sel-all').click();
  await page.locator('#cs-pin-sel').click();
  await expect.poll(async () => (await saved(page)).clips.filter((c: { pinned: boolean }) => c.pinned).length).toBe(2);
  const join = page.locator('#cs-merge');
  await expect(join).toHaveText('Join text');
  await join.click();
  await expect(cards).toHaveCount(3);
  await page.locator('#cs-undo').click();
  await expect(cards).toHaveCount(2);
  await page.locator('#cs-sel-all').click();
  await join.click();
  await expect(cards).toHaveCount(3);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  const clips: { imageDataUrl: string | null; pinned: boolean }[] = (await saved(page)).clips;
  expect(clips.filter((c) => c.pinned).map((c) => c.imageDataUrl).sort()).toEqual(images.sort());
  expect(clips[0]).toMatchObject({ contentType: 'text', imageDataUrl: null, pinned: false });
  expect(pageErrors).toEqual([]);
});

test('equations and table rows are distinct even with the same display text', async ({ page, pageErrors }) => {
  await boot(page);
  const accepted = await page.evaluate(() => [
    { contentType: 'equation', latex: 'x_1' }, { contentType: 'equation', latex: 'X_1' },
    { contentType: 'table', tableRows: [['A B', 'C']] }, { contentType: 'table', tableRows: [['A', 'B C']] },
    { contentType: 'table', tableRows: [['A', 'B C', '']] }, { contentType: 'table', tableRows: [['A'], ['B C']] },
  ].map((fields) => !window.dispatchEvent(new CustomEvent('folio:clip', {
    detail: { ...fields, text: 'A B C' }, cancelable: true,
  }))));
  expect(accepted).toEqual(Array(6).fill(true));
  await expect.poll(() => pending(page)).toBe(0);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  const texts = (await saved(page)).clips.map((c: { text: string }) => c.text);
  expect(texts.sort()).toEqual(['x_1', 'X_1', 'A B\tC', 'A\tB C', 'A\tB C\t', 'A\nB C'].sort());
  expect(pageErrors).toEqual([]);
});

test('a silent storage refusal keeps an exact retry and acknowledges only durable clips', async ({ page, pageErrors }) => {
  await boot(page);
  await stack(page);
  for (const refuse of ['folio_clip_pending/', 'folio_clip_stack_v1']) {
    const text = 'Preserve precisely \n  ' + refuse;
    const accepted = await page.evaluate(({ text, refuse }) => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith(refuse)) return;
        set.call(this, key, value);
      };
      window.addEventListener('allow-clip', () => { Storage.prototype.setItem = set; }, { once: true });
      return !window.dispatchEvent(new CustomEvent('folio:clip', {
        detail: { text, contentType: 'equation' }, cancelable: true,
      }));
    }, { text, refuse });
    const durable = refuse === 'folio_clip_stack_v1';
    expect(accepted).toBe(durable);
    const retry = page.locator('[data-cs-retry]');
    await expect(retry).toBeEnabled();
    expect(await pending(page)).toBe(durable ? 1 : 0);
    await page.evaluate(() => window.dispatchEvent(new Event('allow-clip')));
    if (durable) {
      await page.reload();
      await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
      if (!await page.locator('.cs-pane').isVisible()) await stack(page);
    }
    await retry.click();
    await expect(retry).toHaveCount(0);
    await expect.poll(() => pending(page)).toBe(0);
    expect((await saved(page)).clips.filter((c: { text: string }) => c.text === text)).toHaveLength(1);
  }
  expect(pageErrors).toEqual([]);
});

test('a desktop restore locks Cancel and Escape during the read and releases them on failure', async ({ page, pageErrors }) => {
  await boot(page);
  await page.evaluate(() => {
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        invoke: async (name: string) => {
          if (name === 'list_suite_backups') return [{
            file_name: 'clips.json', path: 'clips.json', kind: 'overwritten', saved_at_ms: 1,
            keys: ['folio_clip_stack_v1'], error: null,
          }];
          if (name === 'read_suite_backup') {
            document.body.dataset.readingBackup = 'yes';
            await new Promise<void>((resolve) => window.addEventListener('deny-read', () => resolve(), { once: true }));
            throw new Error('Simulated desktop read refusal');
          }
          throw new Error('Unexpected desktop call ' + name);
        },
      },
    });
  });
  await page.keyboard.press('Control+Alt+b');
  const modal = page.locator('#studio-vault-modal');
  await modal.locator('[data-svm-backup]').click();
  await modal.locator('[data-svm-confirm]').click();
  await expect(page.locator('body')).toHaveAttribute('data-reading-backup', 'yes');
  try {
    await expect(modal.locator('[data-svm-confirm]')).toBeDisabled();
    await expect(modal.locator('[data-svm-cancel]')).toBeDisabled();
    await expect(modal.locator('[data-close-modal]')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(modal.locator('[data-svm-confirm]')).toBeVisible();
  } finally { await page.evaluate(() => window.dispatchEvent(new Event('deny-read'))); }
  await expect(modal.locator('[data-svm-backup]')).toBeFocused();
  await expect(modal.locator('[data-close-modal]')).toBeEnabled();
  await modal.locator('[data-svm-backup]').click();
  await modal.locator('[data-svm-cancel]').click();
  await expect(modal.locator('[data-svm-confirm]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('Sheet rows preserve evidence as text until the researcher selects Auto', async ({ page, pageErrors }) => {
  await boot(page);
  const text = '=SUM(C2:C2)';
  expect(await page.evaluate((text) => !window.dispatchEvent(new CustomEvent('folio:clip', {
    detail: { text, contentType: 'quote', sourceDocId: 'doc-fsrs', sourceLibraryId: 'default', page: 3 },
    cancelable: true,
  })), text)).toBe(true);
  await expect.poll(() => pending(page)).toBe(0);
  await stack(page);
  await page.locator('.cs-card').filter({ hasText: text }).locator('.cs-check').click();
  await page.locator('[data-target="calc"]').click();
  const cell = page.locator('[data-sr="2"][data-sc="4"]');
  const input = page.locator('[data-sact="fx-input"]');
  const mode = page.getByRole('combobox', { name: 'Cell format' });
  const apply = page.locator('[data-sact="fx-apply"]');
  const storedCell = () => page.evaluate(() => {
    const book = JSON.parse(localStorage.getItem('folio_workbook_v8')!);
    return book.sheets[0].cells.find((item: { row: number; col: number }) => item.row === 2 && item.col === 4);
  });
  await expect(cell).toHaveText(text);
  await page.locator('[data-sr="3"][data-sc="3"]').click();
  await input.fill('2');
  await apply.click();
  await expect(cell).toHaveText(text);
  await cell.click();
  await expect(mode).toHaveValue('text');
  await apply.click();
  await expect(cell).not.toHaveClass(/formula/);
  await expect.poll(storedCell).toMatchObject({ input: text, display: text, literal: true });
  await input.fill('=SUM(C2:C2)\nA verbatim second line');
  await apply.click();
  await expect(input).toHaveValue('=SUM(C2:C2)\nA verbatim second line');
  await input.fill(text);
  await apply.click();
  await mode.selectOption('auto');
  await expect(cell).toHaveText('3');
  await expect.poll(storedCell).toMatchObject({ input: text, display: '3', literal: false });
  await mode.selectOption('text');
  await expect(cell).toHaveText(text);
  await expect.poll(storedCell).toMatchObject({ input: text, display: text, literal: true });
  expect(pageErrors).toEqual([]);
});

test('case-sensitive units on one page survive separate captures and a reload', async ({ page, pageErrors }) => {
  await boot(page);
  const samples = ['5 mW', '5 MW', '5 mm', '5 mM'];
  for (const text of samples) {
    expect(await page.evaluate((text) => !window.dispatchEvent(new CustomEvent('folio:clip', {
      detail: { text, sourceDocId: 'doc-fsrs', page: 3, contentType: 'quote' }, cancelable: true,
    })), text)).toBe(true);
    await expect.poll(() => pending(page)).toBe(0);
  }
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  expect((await saved(page)).clips.map((c: { text: string }) => c.text).sort()).toEqual(samples.sort());
  expect(pageErrors).toEqual([]);
});
