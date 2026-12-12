import { audit, boot, expect, expectAccessible, test } from './fixtures';
import type { Page } from '@playwright/test';

// Scholarly Clipboard Manager (Domain 1): multi-copy capture with provenance, batch paste in
// several formats, the Ctrl+Shift+V picker, Collection Mode, the FIFO queue and jump-to-source.

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

async function readClipboard(page: Page): Promise<string> {
  // Windows Chrome exposes native CRLF. Keep the exact text and number of
  // line breaks identical for the APA and bulleted format assertions.
  return (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
}

/** Clips as the reader announces them (copy, equation crop, snapshot). */
async function emitReaderClips(page: Page) {
  const taken = await page.evaluate(() => {
    const out: boolean[] = [];
    const send = (detail: Record<string, unknown>) => {
      const ev = new CustomEvent('folio:clip', { detail, cancelable: true });
      window.dispatchEvent(ev);
      out.push(ev.defaultPrevented);
    };
    send({ text: 'Stability grows after each successful review.', contentType: 'quote', sourceDocId: 'doc-fsrs', page: 3, highlightColor: '#ffeb3b' });
    send({ text: 'Active learning cut screening effort by 83%.', contentType: 'quote', sourceDocId: 'doc-asreview', page: 7 });
    send({ text: 'R(t) = (1 + t / (9 S))^{-1}', latex: 'R(t) = (1 + \\frac{t}{9S})^{-1}', contentType: 'equation', sourceDocId: 'doc-fsrs', page: 4 });
    return out;
  });
  // The stack cancels each event once the clip is saved, so the sender skips its own fallback.
  expect(taken).toEqual([true, true, true]);
}

test('clips collected across papers paste all at once with citations, and jump back to their page', async ({ page, pageErrors }) => {
  await boot(page);
  await emitReaderClips(page);
  await page.keyboard.press('Control+Alt+v');
  const pane = page.locator('.cs-pane');
  await expect(pane).toBeVisible();
  await expect(pane.locator('.cs-card')).toHaveCount(3);
  await expect(pane.locator('.cs-card').first()).toContainText('p. 3');
  await expect(pane.locator('.cs-card').nth(2).locator('.cs-badge')).toHaveText('EQ');

  // Select all, choose APA quotes and paste to the system clipboard.
  await pane.locator('#cs-sel-all').click();
  await expect(pane.locator('.cs-selcount')).toHaveText('3 selected');
  await pane.locator('#cs-format').selectOption('apa');
  await expect(pane.locator('.cs-preview-text')).toContainText('References');
  // Stack copies are serialized across windows. A click can return before
  // the clipboard has left its previous value. Check every byte of this batch.
  const copyBatch = async () => {
    const expected = await pane.locator('.cs-preview-text').textContent();
    await pane.locator('#cs-to-system').click();
    await expect.poll(() => readClipboard(page)).toBe(expected);
    return expected!;
  };
  const apa = await copyBatch();
  expect(apa).toMatch(/“Stability grows after each successful review\.” \([^)]*\d{4}[^)]*, p\. 3\)/);
  expect(apa).toMatch(/References\n\n/);

  // Bulleted with inline citekeys.
  await pane.locator('#cs-format').selectOption('bulleted');
  const bullets = (await copyBatch()).split('\n');
  expect(bullets).toHaveLength(3);
  expect(bullets[0]).toMatch(/^- “Stability grows after each successful review\.” \[@[\w:.-]+, p\. 3\]$/);
  expect(bullets[2]).toMatch(/^- \$R\(t\) = \(1 \+ \\frac\{t\}\{9S\}\)\^\{-1\}\$ \[@[\w:.-]+, p\. 4\]$/);

  // Select by paper keeps only that paper's clips; the evidence table has one row per clip.
  await pane.locator('#cs-sel-paper').selectOption({ index: 1 });
  await expect(pane.locator('.cs-selcount')).toHaveText('2 selected');
  await pane.locator('#cs-format').selectOption('tsv');
  await expect(pane.locator('.cs-preview-text')).toContainText('Paper\tPage\tExcerpt\tNote');

  expectAccessible(await audit(page), 'Clipboard Stack');

  // Provenance jump opens the source paper in the Reader.
  await pane.locator('.cs-card').first().locator('[data-act="jump"]').click();
  await expect(page.locator('#dtl-root').getByText(/A Stochastic Short/).first()).toBeVisible();
  await expect(page.locator('[data-clip-doc="doc-fsrs"] .pdf-page-sheet').first()).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('Collection Mode: several Ctrl+C copies add up and Ctrl+V pastes the whole collection', async ({ page, pageErrors }) => {
  await boot(page);
  await page.keyboard.press('Control+Alt+v');
  await page.locator('#cs-collection').check();
  await page.locator('#cs-format').selectOption('plain');
  // Copy two different texts from the app (outside the clipboard pane) with the keyboard.
  await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'cs-test-source';
    host.innerHTML = '<p id="cs-a">First collected sentence.</p><p id="cs-b">Second collected sentence.</p>';
    document.querySelector('.qiqqa-main-window, body')!.appendChild(host);
  });
  for (const id of ['cs-a', 'cs-b']) {
    await page.evaluate((elId) => {
      const r = document.createRange();
      r.selectNodeContents(document.getElementById(elId)!);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(r);
    }, id);
    await page.keyboard.press('Control+c');
  }
  await expect.poll(() => readClipboard(page)).toBe('First collected sentence.\n\nSecond collected sentence.');
  await expect(page.locator('.cs-card.in-collection')).toHaveCount(2);
  expect(pageErrors).toEqual([]);
});

test('Ctrl+Shift+V picker pastes marked clips at the caret; FIFO queue advances on paste', async ({ page, pageErrors }) => {
  await boot(page);
  await emitReaderClips(page);
  await page.keyboard.press('Alt+l');
  const search = page.locator('#lc-quick-search');
  await expect(search).toBeVisible();
  await search.click();
  await search.fill('');
  await page.keyboard.press('Control+Shift+v');
  const picker = page.getByRole('dialog', { name: /Clipboard Stack/ });
  await expect(picker).toBeVisible();
  await picker.locator('#cs-picker-format').selectOption('plain');
  await picker.locator('#cs-picker-q').fill('screening');
  await expect(picker.locator('.cs-card')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(picker).toBeHidden();
  await expect(search).toHaveValue('Active learning cut screening effort by 83%.');

  // After leaving the field (click on blank space), the picker no longer types into it.
  await page.locator('.qiqqa-statusbar').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+Shift+v');
  await expect(picker).toBeVisible();
  await expect(picker.locator('.cs-picker-status')).toContainText('copies to the clipboard');
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();

  // FIFO queue over two clips: clip 1 on the clipboard, pasting it in Folio loads clip 2.
  await page.keyboard.press('Control+Alt+v');
  const pane = page.locator('.cs-pane');
  await pane.locator('#cs-format').selectOption('plain');
  await pane.locator('.cs-card').nth(0).locator('[data-act="check"]').click();
  await pane.locator('.cs-card').nth(1).locator('[data-act="check"]').click({ modifiers: ['Shift'] });
  await expect(pane.locator('.cs-selcount')).toHaveText('2 selected');
  // "Insert at caret" follows the caret field live: on when a field has focus, off after leaving it.
  const toCursor = pane.locator('#cs-to-cursor');
  await search.click();
  await expect(toCursor).toBeEnabled();
  await page.locator('.qiqqa-statusbar').click({ position: { x: 5, y: 5 } });
  await expect(toCursor).toBeDisabled();
  await pane.locator('#cs-queue').click();
  await expect(pane.locator('.cs-queue')).toContainText('clip 1 of 2');
  await expect.poll(() => readClipboard(page)).toBe('Stability grows after each successful review.');
  await page.evaluate(() => {
    const ta = document.createElement('textarea');
    ta.id = 'cs-test-target';
    ta.setAttribute('aria-label', 'Test target');
    document.body.appendChild(ta);
    ta.focus();
  });
  await page.keyboard.press('Control+v');
  await expect(page.locator('#cs-test-target')).toHaveValue('Stability grows after each successful review.');
  await expect.poll(() => readClipboard(page)).toBe('Active learning cut screening effort by 83%.');
  await expect(pane.locator('.cs-queue')).toContainText('clip 2 of 2');
  expect(pageErrors).toEqual([]);
});

test('delete and clear are undoable; pinned clips survive a clear; clips persist across reloads', async ({ page, pageErrors }) => {
  await boot(page);
  await emitReaderClips(page);
  await page.keyboard.press('Control+Alt+v');
  const pane = page.locator('.cs-pane');
  await pane.locator('.cs-card').first().locator('[data-act="pin"]').click();
  await pane.locator('#cs-clear').click();
  await expect(pane.locator('.cs-card')).toHaveCount(1);
  await pane.locator('#cs-undo').click();
  await expect(pane.locator('.cs-card')).toHaveCount(3);
  // Keyboard: focus a card, Delete removes it, Undo brings it back.
  await pane.locator('.cs-card').nth(1).click();
  await page.keyboard.press('Delete');
  await expect(pane.locator('.cs-card')).toHaveCount(2);
  await pane.locator('#cs-undo').click();
  await expect(pane.locator('.cs-card')).toHaveCount(3);
  // Merge two clips, then undo: the three originals come back and the merged clip goes.
  await expect(pane.locator('.cs-selcount')).toHaveText('0 selected');
  await pane.locator('.cs-card').nth(0).locator('[data-act="check"]').click();
  await pane.locator('.cs-card').nth(1).locator('[data-act="check"]').click();
  await pane.locator('#cs-merge').click();
  await expect(pane.locator('.cs-card')).toHaveCount(2);
  await expect(pane.locator('.cs-selcount')).toHaveText('1 selected');
  await pane.locator('#cs-undo').click();
  await expect(pane.locator('.cs-card')).toHaveCount(3);
  // Keyboard on a card's own buttons: Enter on "Delete clip" deletes (it does not copy).
  await pane.locator('.cs-card').nth(2).getByRole('button', { name: 'Delete clip' }).focus();
  await page.keyboard.press('Enter');
  await expect(pane.locator('.cs-card')).toHaveCount(2);
  await pane.locator('#cs-undo').click();
  await expect(pane.locator('.cs-card')).toHaveCount(3);
  // Inline edit + tag, then reload.
  await pane.locator('.cs-card').nth(1).locator('[data-act="edit"]').click();
  await pane.locator('.cs-edit-note').fill('Key effect size');
  await pane.locator('.cs-edit-tags').fill('evidence');
  await pane.locator('[data-act="save"]').click();
  await expect(pane.locator('.cs-card').nth(1)).toContainText('Key effect size');
  await page.reload();
  await expect(page.locator('#dtl-root')).toBeVisible();
  await page.waitForTimeout(600);
  await page.keyboard.press('Control+Alt+v');
  await expect(page.locator('.cs-pane .cs-card')).toHaveCount(3);
  await expect(page.locator('.cs-pane .cs-card').nth(1)).toContainText('#evidence');
  expect(pageErrors).toEqual([]);
});

test('a clip that cannot be saved is reported and left uncancelled for the sender', async ({ page, pageErrors }) => {
  await boot(page);
  const taken = await page.evaluate(() => {
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k.startsWith('folio_clip')) throw new DOMException('full', 'QuotaExceededError');
      return real.call(this, k, v);
    };
    const ev = new CustomEvent('folio:clip', { detail: { text: 'Unsaved excerpt about routines.', contentType: 'quote' }, cancelable: true });
    window.dispatchEvent(ev);
    Storage.prototype.setItem = real;
    return ev.defaultPrevented;
  });
  expect(taken).toBe(false);
  await expect(page.getByText(/for this session only/).first()).toBeVisible();
  expect(pageErrors).toEqual([]);
});
