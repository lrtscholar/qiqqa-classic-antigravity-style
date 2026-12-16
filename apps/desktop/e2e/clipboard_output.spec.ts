import type { Page } from '@playwright/test';
import { boot, expect, runPaletteAction, test } from './fixtures';
import {
  capture, delayFormatEdit, denyReplacement, fakeClipboard, installLocalNotesRequest, linkedNotes,
  notes, pasteHead, peerOf, prepareTransfer, select, stack, useTestClipboard,
} from './clipboard_transfer';

test.beforeEach(async ({ context }) => useTestClipboard(context));

const foreign = 'Foreign Smith excerpt';
const local = 'Local Ye excerpt';
const personal = 'Private commentary';
const field = '#obs-md-textarea';

async function privateNote(page: Page) {
  await boot(page);
  await runPaletteAction(page, 'Open Markdown Research Notes');
  await page.locator('#obs-empty-new').click();
  await page.locator(field).fill(personal);
  await expect.poll(async () => (await notes(page))[0]?.body).toBe(personal);
}

async function pasteAsExcerpt(page: Page, text: string) {
  const before = await page.locator(field).inputValue();
  await page.evaluate((text) => navigator.clipboard.writeText(text), text);
  await page.locator(field).press('Control+End');
  await pasteHead(page, field);
  // Studio can keep the passage as a protected literal in ordinary vault
  // notes. A paste must not silently turn it into a local paper link.
  const after = before + text.replace(/\r\n?/g, '\n');
  await expect(page.locator(field)).toHaveValue(after);
  await expect.poll(async () => (await notes(page))[0].body).toBe(after);
}

async function verifyPrivate(page: Page) {
  const saved = await page.locator(field).inputValue();
  expect(saved.startsWith(personal)).toBe(true);
  expect(saved).toContain(foreign);
  await installLocalNotesRequest(page);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  expect((await notes(page))[0].body).toBe(saved);
  expect(await linkedNotes(page)).toEqual([]);
}

async function confirmed(page: Page, index: number) {
  await expect.poll(async () => {
    const q = (await stack(page)).queue;
    return q?.receipt?.confirmed && q.index;
  }).toBe(index);
}

async function start(page: Page) {
  await page.locator('#cs-queue').click();
  await confirmed(page, 0);
}

async function copySelection(page: Page, clip: string) {
  await select(page, clip);
  await page.locator('#cs-to-system').press('Enter');
  await expect.poll(() => fakeClipboard(page)).toContain(clip);
  await expect(page.locator('#status-toast')).toContainText('Copied 1 clip');
  const copied = await fakeClipboard(page);
  expect(copied).toContain(clip);
  return copied;
}

for (const mode of ['manual', 'peer replaces queue', 'denied Next then Stop', 'automatic Finish',
  'manual Finish', 'picker', 'deleted clip', 'native collection'] as const) {
  test(`Stack output protects a different window's private note after ${mode}`, async ({ page, pageErrors }) => {
    await privateNote(page);
    const sender = await peerOf(page, pageErrors);
    if (mode === 'native collection') {
      await sender.keyboard.press('Control+Alt+v');
      await sender.locator('#cs-collection').check();
      await expect.poll(async () => (await stack(sender)).collectionMode).toBe(true);
    }
    if (mode.endsWith('Finish')) {
      await capture(sender, local);
      await capture(sender, foreign, 'ye2022stochastic', 'peer-B');
      await select(sender, local, foreign);
      await sender.locator('#cs-format').selectOption('obsidian');
      await expect.poll(async () => (await stack(sender)).format).toBe('obsidian');
    } else await prepareTransfer(sender, 'obsidian');

    let copied: string;
    if (mode === 'manual' || mode === 'deleted clip') {
      copied = await copySelection(sender, foreign);
      if (mode === 'deleted clip') {
        await sender.locator('#cs-clear').click();
        await expect.poll(async () => (await stack(page)).clips).toEqual([]);
      }
    } else if (mode === 'picker') {
      await sender.locator('.qiqqa-statusbar').click({ position: { x: 5, y: 5 } });
      await sender.keyboard.press('Control+Shift+v');
      await sender.locator('#cs-picker-q').fill(foreign);
      await sender.locator('#cs-picker-q').press('Enter');
      await expect.poll(() => fakeClipboard(sender)).toContain(foreign);
      copied = await fakeClipboard(sender);
    } else if (mode === 'native collection') {
      copied = await sender.evaluate(() => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', 'Another selection');
        const ev = new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData });
        document.body.dispatchEvent(ev);
        if (!ev.defaultPrevented) throw new Error('Collection copy was declined');
        return clipboardData.getData('text/plain');
      });
      expect(copied).toContain('Another selection');
    } else {
      await start(sender);
      if (mode === 'denied Next then Stop') {
        await denyReplacement(sender, false);
        await sender.locator('#cs-q-stop').press('Enter');
        copied = await fakeClipboard(sender);
      } else {
        await sender.locator('#cs-q-next').click();
        await confirmed(sender, 1);
        if (mode === 'peer replaces queue') {
          const third = await peerOf(page, pageErrors);
          copied = await copySelection(third, foreign);
          await expect.poll(async () => (await stack(sender)).queue.receipt.confirmed).toBe(false);
        } else {
          copied = await fakeClipboard(sender);
          if (mode === 'automatic Finish') {
            await sender.evaluate(() => document.body.append(document.createElement('textarea')));
            await pasteHead(sender, 'body > textarea:last-child');
          } else await sender.locator('#cs-q-next').press('Enter');
        }
      }
      if (mode !== 'peer replaces queue') await expect.poll(async () => (await stack(page)).queue).toBeNull();
    }
    expect(copied).toContain(foreign);
    expect(copied).toContain('[[@ye2022stochastic]]');
    await pasteAsExcerpt(page, copied);
    await verifyPrivate(page);
    expect(pageErrors).toEqual([]);
  });
}

for (const mode of ['changed pending note', 'deleted tail'] as const) {
  test(`Stack output Retry reserves the reviewed head after a ${mode}`, async ({ page, pageErrors }) => {
    await boot(page);
    await prepareTransfer(page, 'obsidian');
    await start(page);
    const second = page.locator('.cs-card').filter({ hasText: local });
    if (mode === 'changed pending note') {
      await denyReplacement(page, false);
      await second.locator('[data-act=edit]').click();
      await page.locator('.cs-edit-note').fill('Reviewed annotation');
      await page.locator('.cs-edit-note').press('Control+Enter');
      await expect(second).toContainText('Reviewed annotation');
      await page.locator('#cs-format').selectOption('plain');
      await expect.poll(async () => (await stack(page)).format).toBe('plain');
    } else {
      await second.locator('[data-act=delete]').click();
      await expect.poll(async () => (await stack(page)).queue.ids.length).toBe(1);
    }
    const original = (await stack(page)).queue.receipt;
    expect(original.confirmed).toBe(false);
    const review = page.locator('.cs-queue summary');
    await review.press('Enter');
    const preview = page.getByLabel('Queued clip');
    const text = mode === 'deleted tail' ? foreign : 'Reviewed annotation';
    await expect(preview).toContainText(text);
    const expected = await preview.textContent();
    await page.locator('#cs-q-retry').press('Enter');
    await confirmed(page, mode === 'deleted tail' ? 0 : 1);
    expect(await fakeClipboard(page)).toBe(expected);
    const q = (await stack(page)).queue;
    expect(q.receipt.revision).not.toBe(original.revision);
    expect(q.receipt.format).toBe('obsidian');
    expect(q.receipt.prior).toBeUndefined();
    await expect(page.locator('#cs-q-next')).toBeFocused();
    expect(pageErrors).toEqual([]);
  });
}

test('Stack output retries refuse a newer unreviewed peer edit even while the writer is held', async ({ page, pageErrors }) => {
  await boot(page);
  await prepareTransfer(page, 'obsidian');
  await start(page);
  await denyReplacement(page, false);
  const earlier = await fakeClipboard(page);
  const peer = await peerOf(page, pageErrors);
  await select(peer, local);
  await page.evaluate(() => {
    void navigator.locks.request('folio-queue-copy', async () => {
      document.body.dataset.writerHeld = 'yes';
      await new Promise<void>((resolve) => window.addEventListener('release-writer', () => resolve(), { once: true }));
    });
  });
  await expect(page.locator('body')).toHaveAttribute('data-writer-held', 'yes');
  try {
    await page.locator('#cs-q-retry').click();
    await peer.locator('.cs-card').filter({ hasText: local }).locator('[data-act=edit]').click();
    await peer.locator('.cs-edit-note').fill('Newer annotation');
    await peer.locator('.cs-edit-note').press('Control+Enter');
    await expect.poll(async () => (await stack(page)).clips[1].note).toBe('Newer annotation');
  } finally {
    await page.evaluate(() => window.dispatchEvent(new Event('release-writer')));
  }
  await expect(page.locator('#status-toast')).toContainText('clipboard is unchanged');
  expect(await fakeClipboard(page)).toBe(earlier);
  await page.locator('#cs-q-retry').click();
  await confirmed(page, 1);
  expect(await fakeClipboard(page)).toContain('Newer annotation');
  expect(pageErrors).toEqual([]);
});

test('Stack output protects both possible manual replacements during a delayed peer setting save', async ({ page, pageErrors }) => {
  await privateNote(page);
  await page.keyboard.press('Control+Alt+v');
  const sender = await peerOf(page, pageErrors);
  await prepareTransfer(sender, 'obsidian');
  const prior = await copySelection(sender, foreign);
  const release = await delayFormatEdit(page);
  await select(sender, local);
  await sender.evaluate(() => {
    const write = navigator.clipboard.writeText;
    navigator.clipboard.writeText = async (text) => {
      await write(text);
      document.body.dataset.pendingCopy = 'yes';
      await new Promise<void>((resolve) => window.addEventListener('release-output', () => resolve(), { once: true }));
    };
  });
  try {
    await sender.locator('#cs-to-system').click();
    await expect(sender.locator('body')).toHaveAttribute('data-pending-copy', 'yes');
    const next = await fakeClipboard(sender);
    expect(next).toContain(local);
    await pasteAsExcerpt(page, prior);
    await pasteAsExcerpt(page, next);
  } finally {
    await sender.evaluate(() => window.dispatchEvent(new Event('release-output')));
    await release();
  }
  await expect(sender.locator('#status-toast')).toContainText('Copied 1 clip');
  await verifyPrivate(page);
  expect(pageErrors).toEqual([]);
});

test('Stack output refuses a manual write before permission on silent and thrown storage failures', async ({ page, pageErrors }) => {
  await privateNote(page);
  const sender = await peerOf(page, pageErrors);
  await prepareTransfer(sender, 'obsidian');
  const prior = await copySelection(sender, foreign);
  await sender.evaluate(() => {
    const set = Storage.prototype.setItem;
    const write = navigator.clipboard.writeText;
    navigator.clipboard.writeText = async (text) => {
      document.body.dataset.permissionRequested = 'yes';
      await write(text);
    };
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('folio_clip_output/')) {
        const mode = document.body.dataset.refusal;
        if (mode) document.body.dataset.attempted = mode;
        if (mode === 'silent') return;
        if (mode === 'quota' || (mode === 'confirm' && JSON.parse(value).status === 'confirmed')) {
          throw new DOMException('Full', 'QuotaExceededError');
        }
      }
      set.call(this, key, value);
    };
  });
  await select(sender, local);
  for (const mode of ['quota', 'silent', 'confirm']) {
    await sender.evaluate((mode) => { document.body.dataset.refusal = mode; }, mode);
    await sender.locator('#cs-to-system').click();
    await expect(sender.locator('body')).toHaveAttribute('data-attempted', mode);
    await expect(sender.locator('#status-toast')).toContainText(mode === 'confirm' ? 'could not confirm' : 'clipboard is unchanged');
    expect(await sender.locator('body').getAttribute('data-permission-requested')).toBe(mode === 'confirm' ? 'yes' : null);
    const copied = await fakeClipboard(sender);
    if (mode === 'confirm') expect(copied).toContain(local);
    else expect(copied).toBe(prior);
    await pasteAsExcerpt(page, copied);
  }
  await sender.evaluate(() => { delete document.body.dataset.refusal; });
  await copySelection(sender, foreign);
  await verifyPrivate(page);
  expect(pageErrors).toEqual([]);
});

test('Stack output serializes a manual peer without Web Locks and keeps verified Writer attribution', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Writer Pro');
  const writer = page.locator('#aos-w-body-ta');
  await writer.fill('Research draft. ');
  const sender = await peerOf(page, pageErrors);
  await prepareTransfer(sender, 'bulleted');
  await start(sender);
  const peer = await page.context().newPage();
  peer.on('pageerror', (error) => pageErrors.push(error.message));
  await peer.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined });
    window.addEventListener('storage', (event) => event.stopImmediatePropagation(), true);
  });
  await boot(peer);
  await select(peer, foreign);
  await sender.evaluate(() => {
    const write = navigator.clipboard.writeText;
    navigator.clipboard.writeText = async (text) => {
      document.body.dataset.permission = 'waiting';
      await new Promise<void>((resolve) => window.addEventListener('release-copy', () => resolve(), { once: true }));
      await write(text);
    };
  });
  try {
    await sender.locator('#cs-q-next').click();
    await expect(sender.locator('body')).toHaveAttribute('data-permission', 'waiting');
    await peer.evaluate(() => {
      const open = indexedDB.open.bind(indexedDB);
      indexedDB.open = (name, version) => {
        if (name === 'folio-stack-output') document.body.dataset.waiting = 'yes';
        return open(name, version);
      };
    });
    await peer.locator('#cs-to-system').click();
    await expect(peer.locator('body')).toHaveAttribute('data-waiting', 'yes');
    expect(await fakeClipboard(peer)).toBe('');
  } finally {
    await sender.evaluate(() => window.dispatchEvent(new Event('release-copy')));
  }
  await expect(peer.locator('#status-toast')).toContainText('Copied 1 clip');
  expect(await fakeClipboard(sender)).toContain(local);
  const first = await fakeClipboard(peer);
  expect(first).toContain(foreign);
  await expect.poll(async () => (await stack(page)).queue?.receipt?.confirmed).toBe(false);
  for (const count of [0, 1]) {
    const text = count ? await copySelection(peer, local) : first;
    await page.evaluate((text) => navigator.clipboard.writeText(text), text);
    await writer.press('Control+End');
    await pasteHead(page, '#aos-w-body-ta');
    await writer.blur();
    if (!count) {
      // The integrated Writer refuses an unverifiable source, even when the
      // other library uses an identical document ID and citekey.
      await expect(page.locator('#status-toast')).toContainText('Check the original library');
      await expect(writer).toHaveValue('Research draft. ');
    }
    await expect.poll(() => page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('folio_office_stats_lab_v1:default')!).writer;
      // Studio keeps literal spans separate from verified paper bindings.
      const literal = saved.captured?.map((span: { text: string }) => span.text).join('') ?? '';
      return {
        foreign: saved.bodyMarkdown.includes('Foreign Smith excerpt') || literal.includes('Foreign Smith excerpt'),
        local: literal.includes('Local Ye excerpt with literal [@ahrens2022smart]'),
        sources: saved.bindings?.map((binding: { docId: string }) => binding.docId) ?? [],
      };
    })).toEqual({ foreign: false, local: count === 1, sources: count ? ['doc-fsrs'] : [] });
    await expect(page.locator('.aos-root')).toContainText(count + ' cited');
    expect((await stack(page)).queue?.index).toBe(1);
  }
  await expect(writer).toHaveValue(/^Research draft\. [\s\S]*Local Ye excerpt/);
  expect(pageErrors).toEqual([]);
});
