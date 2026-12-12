import type { Page } from '@playwright/test';
import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';
import { mockNativeHydration } from './native_library_fixture';

const first = 'Folio browser fixture alpha';
const other = 'Independent browser fixture beta';
const remoteTag = 'cross-tab-fixture-tag';

async function importReference(page: Page, title: string) {
  const key = title === first ? 'fixtureAlpha' : 'fixtureBeta';
  const bib = `@article{${key}, title={${title}}, author={Example, Fixture}, year={2001}}`;
  await page.locator('#hidden-file-picker').setInputFiles([
    { name: `${key}.bib`, mimeType: 'text/plain', buffer: Buffer.from(bib) },
  ]);
  await expect(page.locator('#status-toast')).toContainText('Imported 1 reference');
}

async function tagsOnDisk(page: Page, title = first): Promise<string[] | undefined> {
  return page.evaluate(async (title) => {
    const result = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await result(indexedDB.open('folio-studio-browser-library'));
    try {
      const docs = await result(db.transaction('docs', 'readonly').objectStore('docs').getAll());
      return docs.find((d) => d.title === title)?.tags;
    } finally {
      db.close();
    }
  }, title);
}

async function secondTab(page: Page, errors: string[], receiveBroadcasts: boolean) {
  const tab = await page.context().newPage();
  tab.on('pageerror', (error) => errors.push(error.message));
  await tab.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  if (!receiveBroadcasts) {
    // A suspended tab may not see the other tab's message before its own save.
    await tab.addInitScript(() => {
      Object.defineProperty(window, 'BroadcastChannel', { value: undefined });
      window.addEventListener('storage', (event) => event.stopImmediatePropagation(), true);
    });
  }
  await boot(tab);
  return tab;
}

async function showTagEditor(page: Page, title = first) {
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('#lc-listview').getByText(title, { exact: true }).first().click();
  await page.locator('[data-dm-tab="annotations"]').click();
  await expect(page.locator('#dm-tag-input')).toBeVisible();
}

async function addTag(page: Page, text: string) {
  const input = page.locator('#dm-tag-input');
  await input.fill(text);
  await input.press('Enter');
  await expect(page.locator(`[data-rm-tag="${text}"]`)).toBeVisible();
}

async function showPapers(page: Page) {
  await expect(page.locator('#sp-btn-research').first()).toBeAttached();
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-section-nav="papers"]').click();
  await expect(page.locator('[data-rp-results]')).toContainText(first);
}

async function showAnnotations(page: Page) {
  await showPapers(page);
  await page.locator('[data-rp-search]').fill(first);
  await page.locator('[data-rp-section="annotations"]').click();
  return (await page.locator('[data-rp-open]').first().getAttribute('data-rp-open'))!;
}

const readingNote = 'Review the case definitions in the appendix.';

async function readDetails(page: Page, id: string) {
  return page.evaluate((id) => JSON.parse(localStorage.getItem('folio_qiqqa_doc_extra_v5') ?? '{}')[id], id);
}

async function writeNote(page: Page, text: string) {
  const input = page.getByLabel('Personal review comments');
  await input.fill(text);
  await input.press('Tab');
}

const canClose = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

async function cancelReload(page: Page) {
  expect(await canClose(page)).toBe(false);
  const opening = page.waitForEvent('dialog', { timeout: 5_000 });
  await page.evaluate(() => setTimeout(() => location.reload(), 0));
  const dialog = await opening;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();
}

test('a focused reading note stops reload until its exact edit is undone or committed', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  await showTagEditor(page);
  const note = page.getByLabel('Personal review comments');
  const id = (await note.getAttribute('data-catalog-doc'))!;
  await writeNote(page, readingNote);
  await expect.poll(() => readDetails(page, id)).toMatchObject({ comments: readingNote });
  await expect.poll(() => canClose(page)).toBe(true);
  await note.fill('');
  expect(await canClose(page)).toBe(false);
  await note.fill(readingNote);
  expect(await canClose(page)).toBe(true);
  const draft = readingNote + '\nAdditional detail, still typing.';
  await note.fill(draft);
  await cancelReload(page);
  await expect(note).toBeFocused();
  await expect(note).toHaveValue(draft);
  expect((await readDetails(page, id)).comments).toBe(readingNote);
  await note.press('Tab');
  await expect.poll(() => readDetails(page, id)).toMatchObject({ comments: draft });
  await expect.poll(() => canClose(page)).toBe(true);
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
  await showTagEditor(page);
  await expect(note).toHaveValue(draft);
  expect(pageErrors).toEqual([]);
});

test('a queued note save cannot clear protection for later typing', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  await showTagEditor(page);
  const note = page.getByLabel('Personal review comments');
  const id = (await note.getAttribute('data-catalog-doc'))!;
  const lock = 'folio-document-details';
  await page.evaluate((name) => new Promise<void>((held) => {
    void navigator.locks.request(name, () => new Promise<void>((release) => {
      window.addEventListener('release-test-writer', () => release(), { once: true });
      held();
    }));
  }), lock);
  await writeNote(page, readingNote);
  const writers = () => page.evaluate(async (name) => {
    const { pending = [], held = [] } = await navigator.locks.query();
    return [...pending, ...held].filter((entry) => entry.name === name).length;
  }, lock);
  await expect.poll(writers).toBe(2);
  const revised = readingNote + ' Later typing.';
  await note.fill(revised);
  await page.evaluate(() => window.dispatchEvent(new Event('release-test-writer')));
  await expect.poll(writers).toBe(0);
  await expect(note).toHaveValue(revised);
  expect((await readDetails(page, id)).comments).not.toBe(revised);
  expect(await canClose(page)).toBe(false);
  await note.press('Tab');
  await expect.poll(() => readDetails(page, id)).toMatchObject({ comments: revised });
  await expect.poll(() => canClose(page)).toBe(true);
  expect(pageErrors).toEqual([]);
});

test('replacing a focused inspector and switching rows preserves the original paper’s note', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  await importReference(page, other);
  await showTagEditor(page);
  const note = page.getByLabel('Personal review comments');
  const id = (await note.getAttribute('data-catalog-doc'))!;
  const draft = '\nFirst line after a blank line.';
  await note.fill(draft);
  // A programmatic redraw does not move focus first, unlike a mouse click.
  await page.locator('#dm-ann-refresh').evaluate((el: HTMLButtonElement) => el.click());
  await expect(note).toHaveValue(draft);
  await expect.poll(() => readDetails(page, id)).toMatchObject({ comments: draft });
  await note.fill(readingNote);
  await page.locator('#lc-listview').getByText(other, { exact: true }).first().evaluate((el: HTMLElement) => el.click());
  await expect(note).not.toHaveAttribute('data-catalog-doc', id);
  await expect(note).toHaveValue('');
  await expect.poll(() => readDetails(page, id)).toMatchObject({ comments: readingNote });
  await expect.poll(() => canClose(page)).toBe(true);
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Loaded 2 references');
  await showTagEditor(page);
  await expect(note).toHaveValue(readingNote);
  expect(pageErrors).toEqual([]);
});

test('the desktop close request is intercepted while typing a reading note and released on save', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  await boot(page);
  await showTagEditor(page, 'Different current study');
  // Observe the real Tauri window API through the simulated bridge.
  await page.evaluate(() => {
    type Handler = (event: { id: number; event: string }) => void;
    const tauri = (window as unknown as { __TAURI_INTERNALS__: {
      transformCallback: (cb: Handler) => number;
      invoke: (command: string, args: { event?: string; handler?: number }) => Promise<unknown>;
    } }).__TAURI_INTERNALS__;
    const transform = tauri.transformCallback, invoke = tauri.invoke;
    const handlers = new Map<number, Handler>();
    const state = { listening: false, destroyed: false, request: () => {} };
    Object.assign(window, { noteClose: state });
    if (!('__TAURI_EVENT_PLUGIN_INTERNALS__' in window)) {
      Object.assign(window, { __TAURI_EVENT_PLUGIN_INTERNALS__: {
        unregisterListener: (_event: string, id: number) => handlers.delete(id),
      } });
    }
    tauri.transformCallback = (callback) => {
      const id = transform(callback);
      handlers.set(id, callback);
      return id;
    };
    tauri.invoke = (command, args) => {
      if (command === 'plugin:event|listen' && args.event === 'tauri://close-requested') {
        const id = args.handler!;
        state.listening = true;
        state.request = () => handlers.get(id)!({ id, event: 'tauri://close-requested' });
      }
      if (command === 'plugin:event|unlisten' && args.event === 'tauri://close-requested') state.listening = false;
      if (command === 'plugin:window|destroy') state.destroyed = true;
      return invoke(command, args);
    };
  });
  type CloseTest = Window & { noteClose: { listening: boolean; destroyed: boolean; request: () => void } };
  const listening = () => page.evaluate(() => (window as CloseTest).noteClose.listening);
  const note = page.getByLabel('Personal review comments');
  await note.fill(readingNote);
  expect(await canClose(page)).toBe(false);
  await expect.poll(listening).toBe(true);
  await page.evaluate(() => (window as CloseTest).noteClose.request());
  await expect(page.locator('#status-toast')).toContainText('Save your reading note');
  expect(await page.evaluate(() => (window as CloseTest).noteClose.destroyed)).toBe(false);
  await expect(note).toHaveValue(readingNote);
  await note.press('Tab');
  await expect.poll(() => readDetails(page, 'current-native-paper')).toMatchObject({ comments: readingNote });
  await expect.poll(listening).toBe(false);
  expect(await canClose(page)).toBe(true);
  const recovery = page.getByRole('dialog', { name: 'Unsaved reading note' });
  for (const action of ['retry', 'discard']) {
    await denyNextDetailsWrite(page);
    const draft = `Failed write for ${action}`;
    await note.fill(draft);
    await expect.poll(listening).toBe(true);
    await note.press('Tab');
    await expect(page.locator('#status-toast')).toContainText('the storage area is full');
    expect(await canClose(page)).toBe(false);
    await page.evaluate(() => (window as CloseTest).noteClose.request());
    await expect(recovery.getByLabel('Unsaved reading note')).toHaveValue(draft);
    expectAccessible(await audit(page), 'Unsaved reading note');
    if (action === 'retry') await recovery.getByRole('button', { name: 'Retry save' }).click();
    else {
      await recovery.getByRole('button', { name: 'Discard…' }).click();
      expect(await canClose(page)).toBe(false);
      expectAccessible(await audit(page), 'Confirm discarding a reading note');
      await recovery.getByRole('button', { name: 'Discard unsaved note' }).click();
    }
    await expect(recovery).toHaveCount(0);
    await expect.poll(listening).toBe(false);
    await expect(note).toHaveValue('Failed write for retry');
    expect((await readDetails(page, 'current-native-paper')).comments).toBe('Failed write for retry');
    expect(await canClose(page)).toBe(true);
  }
  expect(pageErrors).toEqual([]);
});

for (const action of ['open', 'import'] as const) {
  test(`a reading note refreshes Papers and survives ${action} and reload in the other tab`, async ({ page, pageErrors }) => {
    await boot(page);
    await importReference(page, first);
    const tab = await secondTab(page, pageErrors, true);
    const id = await showAnnotations(tab);
    const detail = tab.locator('[data-rp-detail]');
    await expect(detail).toContainText('No notes or highlights');
    await showTagEditor(page);
    await writeNote(page, readingNote);
    await expect.poll(() => readDetails(page, id)).toMatchObject({ comments: readingNote });
    // An extras-only save must refresh even before the catalog row changes.
    await expect(detail).toContainText(readingNote);
    await addTag(page, remoteTag);
    await expect.poll(() => tagsOnDisk(page)).toEqual(['imported', remoteTag]);
    await tab.locator('[data-rp-search]').fill(remoteTag);
    await expect(tab.locator('[data-rp-results]')).toContainText(first);
    if (action === 'open') {
      await tab.getByRole('button', { name: 'Open record' }).click();
      await expect.poll(() => readDetails(tab, id)).toMatchObject({ dateLastRead: expect.stringMatching(/^\d{4}-/) });
    } else {
      await importReference(tab, other);
      await expect.poll(() => tagsOnDisk(tab, other)).toEqual(['imported']);
    }
    await tab.reload();
    await showAnnotations(tab);
    await expect(detail).toContainText(readingNote);
    expect((await readDetails(tab, id)).comments).toBe(readingNote);
    expect(await tagsOnDisk(tab)).toEqual(['imported', remoteTag]);
    await tab.close();
    expect(pageErrors).toEqual([]);
  });
}

test('a suspended window merges a stale open and later import without any notifications', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  const tab = await secondTab(page, pageErrors, false);
  const id = await showAnnotations(tab);
  const stale = await tab.evaluate(() => localStorage.getItem('folio_qiqqa_doc_extra_v5'));
  await showTagEditor(page);
  await writeNote(page, readingNote);
  await expect.poll(() => readDetails(tab, id)).toMatchObject({ comments: readingNote });
  await expect(tab.locator('[data-rp-detail]')).toContainText('No notes or highlights');
  // Chrome can grant a writer lock before its storage cache has caught up. Force the
  // next two reads to return the older value even after the peer's save was acknowledged.
  await tab.evaluate((stale) => {
    const get = Storage.prototype.getItem;
    let delayed = 2;
    Storage.prototype.getItem = function (key) {
      if (key === 'folio_qiqqa_doc_extra_v5' && delayed-- > 0) return stale;
      return get.call(this, key);
    };
  }, stale);
  await tab.getByRole('button', { name: 'Open record' }).click();
  await expect.poll(() => readDetails(tab, id)).toMatchObject({ comments: readingNote, dateLastRead: expect.stringMatching(/^\d{4}-/) });
  const later = 'Another edit after the stale open';
  await writeNote(page, later);
  await expect.poll(() => readDetails(tab, id)).toMatchObject({ comments: later });
  await importReference(tab, other);
  await tab.reload();
  await showAnnotations(tab);
  await expect(tab.locator('[data-rp-detail]')).toContainText(later);
  await tab.close();
  expect(pageErrors).toEqual([]);
});

test('a missed permanent deletion cannot be undone by opening a stale copy and importing a paper', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  await showTagEditor(page);
  const id = (await page.locator('#dm-tag-input').getAttribute('data-catalog-doc'))!;
  await writeNote(page, readingNote);
  await expect.poll(() => readDetails(page, id)).toMatchObject({ comments: readingNote });
  const stale = await secondTab(page, pageErrors, false);
  await showAnnotations(stale);
  await page.locator('#lc-listview').getByText(first, { exact: true }).first().click({ button: 'right' });
  await page.getByText('Move to trash').first().click();
  const confirmMove = page.locator('#del-ok');
  if (await confirmMove.isVisible()) await confirmMove.click();
  await expect(page.locator('#status-toast')).toContainText('Moved 1 paper to the trash');
  await page.locator('[data-lm-scope="trash"]').click();
  await page.locator('[data-purge-doc]').click();
  await page.locator('#lm-confirm-ok').click();
  await expect(page.locator('#status-toast')).toContainText('Deleted 1 paper permanently');
  await expect.poll(() => readDetails(page, id)).toBeUndefined();
  await stale.getByRole('button', { name: 'Open record' }).click();
  await importReference(stale, other);
  await expect.poll(() => tagsOnDisk(stale, other)).toEqual(['imported']);
  expect(await readDetails(stale, id)).toBeUndefined();
  expect(await tagsOnDisk(stale)).toBeUndefined();
  await stale.close();
  await page.reload();
  await expect.poll(() => readDetails(page, id)).toBeUndefined();
  expect(pageErrors).toEqual([]);
});

test('a permanently deleted paper leaves a recoverable draft without resurrecting the paper', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  await showTagEditor(page);
  const note = page.getByLabel('Personal review comments');
  const id = (await note.getAttribute('data-catalog-doc'))!;
  await writeNote(page, 'Earlier version');
  await expect.poll(() => readDetails(page, id)).toMatchObject({ comments: 'Earlier version' });
  const peer = await secondTab(page, pageErrors, true);
  await showTagEditor(peer);
  await note.fill(readingNote);
  await peer.locator('#lc-listview').getByText(first, { exact: true }).first().click({ button: 'right' });
  await peer.getByText('Move to trash').first().click();
  const confirm = peer.locator('#del-ok');
  if (await confirm.isVisible()) await confirm.click();
  await expect(peer.locator('#status-toast')).toContainText('Moved 1 paper to the trash');
  await peer.locator('[data-lm-scope="trash"]').click();
  await peer.locator('[data-purge-doc]').click();
  await peer.locator('#lm-confirm-ok').click();
  await expect(peer.locator('#status-toast')).toContainText('Deleted 1 paper permanently');
  await expect(note).toBeFocused();
  await note.press('Tab');
  const recovery = page.getByRole('dialog', { name: 'Unsaved reading note' });
  await expect(recovery.getByLabel('Unsaved reading note')).toHaveValue(readingNote);
  await expect(recovery).toContainText('permanently deleted');
  await expect(recovery.getByRole('button', { name: 'Retry save' })).toHaveCount(0);
  await expect(page.locator('#lc-listview')).not.toContainText(first);
  expectAccessible(await audit(page), 'Recover note from deleted paper');
  await recovery.getByRole('button', { name: 'Keep in this window' }).click();
  await page.getByRole('button', { name: /Review note:/ }).click();
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async (text: string) => { document.body.dataset.testCopy = text; } },
  }));
  await recovery.getByRole('button', { name: 'Copy note' }).click();
  await expect(recovery.getByRole('status')).toContainText('copied');
  expect(await page.locator('body').getAttribute('data-test-copy')).toBe(readingNote);
  await recovery.getByRole('button', { name: 'Discard…' }).click();
  expect(await canClose(page)).toBe(false);
  await recovery.getByRole('button', { name: 'Discard unsaved note' }).click();
  await expect(recovery).toHaveCount(0);
  await expect.poll(() => canClose(page)).toBe(true);
  await importReference(page, other);
  await expect.poll(() => tagsOnDisk(page, other)).toEqual(['imported']);
  await expect.poll(() => canClose(page)).toBe(true);
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
  expect(await tagsOnDisk(page)).toBeUndefined();
  expect(await readDetails(page, id)).toBeUndefined();
  await peer.close();
  expect(pageErrors).toEqual([]);
});

test('the active reading note keeps its selection, then remains a local draft on conflict', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  const tab = await secondTab(page, pageErrors, true);
  await Promise.all([showTagEditor(tab), showTagEditor(page)]);
  const id = (await tab.locator('#dm-tag-input').getAttribute('data-catalog-doc'))!;
  const note = tab.getByLabel('Personal review comments');
  const mine = 'My conflicting draft';
  await note.fill(mine);
  await note.evaluate((input: HTMLTextAreaElement) => input.setSelectionRange(1, 8, 'backward'));
  await writeNote(page, readingNote);
  await expect.poll(() => readDetails(tab, id)).toMatchObject({ comments: readingNote });
  await addTag(page, remoteTag);
  await expect.poll(() => tagsOnDisk(tab)).toEqual(['imported', remoteTag]);
  await cancelReload(tab);
  await expect(note).toBeFocused();
  await expect(note).toHaveValue(mine);
  expect(await note.evaluate((input: HTMLTextAreaElement) =>
    [input.selectionStart, input.selectionEnd, input.selectionDirection])).toEqual([1, 8, 'backward']);
  await note.press('Tab');
  const warning = tab.getByRole('alert').filter({ hasText: 'Another tab changed this reading note' });
  await expect(warning).toBeVisible();
  expect(await canClose(tab)).toBe(false);
  await expect(tab.locator(`[data-rm-tag="${remoteTag}"]`)).toBeVisible();
  await expect(note).toHaveValue(mine);
  await importReference(tab, other);
  expect((await readDetails(tab, id)).comments).toBe(readingNote);
  await showTagEditor(tab);
  await expect(note).toHaveValue(mine);
  await expect(warning).toBeVisible();
  await tab.getByText('Review the saved note', { exact: true }).click();
  await expect(tab.getByLabel('Saved reading note')).toHaveValue(readingNote);
  await tab.getByRole('button', { name: 'Keep both notes' }).click();
  await expect.poll(() => readDetails(tab, id)).toMatchObject({ comments: readingNote + '\n\n' + mine });
  await expect(warning).toHaveCount(0);
  await expect.poll(() => canClose(tab)).toBe(true);
  await tab.close();
  await page.reload();
  await showAnnotations(page);
  await expect(page.locator('[data-rp-detail]')).toContainText(readingNote);
  await expect(page.locator('[data-rp-detail]')).toContainText(mine);
  expect(pageErrors).toEqual([]);
});

async function denyNextDetailsWrite(page: Page) {
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'folio_qiqqa_doc_extra_v5') {
        Storage.prototype.setItem = set;
        throw new DOMException('test quota failure', 'QuotaExceededError');
      }
      set.call(this, key, value);
    };
  });
}

test('a note save denied by storage keeps the draft and can be retried', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  await showTagEditor(page);
  const id = (await page.locator('#dm-tag-input').getAttribute('data-catalog-doc'))!;
  await denyNextDetailsWrite(page);
  await writeNote(page, readingNote);
  await expect(page.locator('#status-toast')).toContainText('the storage area is full');
  expect(await canClose(page)).toBe(false);
  await expect(page.getByLabel('Personal review comments')).toHaveValue(readingNote);
  expect((await readDetails(page, id)).comments).toBe('');
  await writeNote(page, readingNote + ' Revised.');
  await expect.poll(() => readDetails(page, id)).toMatchObject({ comments: readingNote + ' Revised.' });
  await expect.poll(() => canClose(page)).toBe(true);
  expect(pageErrors).toEqual([]);
});

test('simultaneous notes on separate papers survive in two Chrome windows without Web Locks', async ({ page, pageErrors }) => {
  await page.context().addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined });
  });
  await boot(page);
  await importReference(page, first);
  await importReference(page, other);
  const opened = page.waitForEvent('popup');
  await page.evaluate(() => { window.open('about:blank', '_blank', 'popup,width=1280,height=800'); });
  const peer = await opened;
  peer.on('pageerror', (error) => pageErrors.push(error.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(peer);
  await Promise.all([showTagEditor(page), showTagEditor(peer, other)]);
  const firstId = (await page.locator('#dm-tag-input').getAttribute('data-catalog-doc'))!;
  const otherId = (await peer.locator('#dm-tag-input').getAttribute('data-catalog-doc'))!;
  for (let i = 1; i <= 8; i++) {
    const firstNote = `First window ${i}`, otherNote = `Second window ${i}`;
    await Promise.all([writeNote(page, firstNote), writeNote(peer, otherNote)]);
    await expect.poll(async () => [(await readDetails(page, firstId)).comments, (await readDetails(page, otherId)).comments])
      .toEqual([firstNote, otherNote]);
  }
  await peer.close();
  await page.reload();
  await showAnnotations(page);
  await expect(page.locator('[data-rp-detail]')).toContainText('First window 8');
  await page.locator('[data-rp-search]').fill(other);
  await expect(page.locator('[data-rp-detail]')).toContainText('Second window 8');
  expect(pageErrors).toEqual([]);
});

test('a classic tag refreshes open Papers and survives an unrelated import in the other tab', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  const tab = await secondTab(page, pageErrors, true);
  await showPapers(tab);
  const search = tab.locator('[data-rp-search]');
  await search.fill(remoteTag);
  await search.evaluate((input: HTMLInputElement) => input.setSelectionRange(1, 4, 'backward'));
  await expect(tab.locator('[data-rp-view]')).toHaveCount(0);
  await showTagEditor(page);
  await addTag(page, remoteTag);
  await expect.poll(() => tagsOnDisk(page)).toEqual(['imported', remoteTag]);
  await expect(tab.locator('[data-rp-results]')).toContainText(first);
  await expect(search).toHaveValue(remoteTag);
  await expect(search).toBeFocused();
  expect(await search.evaluate((input: HTMLInputElement) =>
    [input.selectionStart, input.selectionEnd, input.selectionDirection])).toEqual([1, 4, 'backward']);
  const member = tab.locator('[data-rp-results] [data-rp-member]');
  await member.click();
  await expect(member).toHaveAttribute('aria-pressed', 'true');
  await importReference(tab, other);
  await expect.poll(() => tagsOnDisk(tab, other)).toEqual(['imported']);
  await tab.reload();
  await expect.poll(() => tagsOnDisk(tab)).toEqual(['imported', remoteTag]);
  await showPapers(tab);
  await search.fill(remoteTag);
  await expect(member).toHaveAttribute('aria-pressed', 'true');
  await tab.close();
  expect(pageErrors).toEqual([]);
});

test('a stale tab without broadcasts writes only its new import', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  const tab = await secondTab(page, pageErrors, false);
  await showPapers(tab);
  await showTagEditor(page);
  await addTag(page, remoteTag);
  await expect.poll(() => tagsOnDisk(page)).toEqual(['imported', remoteTag]);
  await tab.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    const titles: string[] = [];
    Object.assign(window, { writtenTitles: titles });
    IDBObjectStore.prototype.put = function (record, key) {
      if (this.name === 'docs') titles.push(record.title);
      return put.call(this, record, key);
    };
  });
  await importReference(tab, other);
  await expect.poll(() => tagsOnDisk(tab, other)).toEqual(['imported']);
  expect(await tab.evaluate(() => (window as Window & { writtenTitles?: string[] }).writtenTitles)).toEqual([other]);
  expect(await tagsOnDisk(page)).toEqual(['imported', remoteTag]);
  await tab.close();
  expect(pageErrors).toEqual([]);
});

test('concurrent edits to the same record keep the saved version and warn the stale tab', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  const tab = await secondTab(page, pageErrors, false);
  await showTagEditor(tab);
  await showTagEditor(page);
  await addTag(page, remoteTag);
  await expect.poll(() => tagsOnDisk(page)).toEqual(['imported', remoteTag]);
  await tab.clock.install();
  await addTag(tab, 'local-draft-tag');
  await expect(tab.locator('#status-toast')).toContainText('Another tab changed the same paper');
  expect(await canClose(tab)).toBe(false);
  // Flush the research graph's delayed notification. It must not claim that
  // the rejected tag synced or hide the explanation of how to recover it.
  await tab.clock.fastForward(1500);
  await expect(tab.locator('#status-toast')).toContainText('Another tab changed the same paper');
  await expect(tab.locator('[data-rm-tag="local-draft-tag"]')).toBeVisible();
  expect(await tagsOnDisk(tab)).toEqual(['imported', remoteTag]);
  await tab.close();
  await page.reload();
  await expect.poll(() => tagsOnDisk(page)).toEqual(['imported', remoteTag]);
  expect(pageErrors).toEqual([]);
});

test('a pending tag stays editable when the other tab adds a tag to the same paper', async ({ page, pageErrors }) => {
  await boot(page);
  await importReference(page, first);
  const tab = await secondTab(page, pageErrors, true);
  await showTagEditor(page);
  await showTagEditor(tab);
  const draft = tab.locator('#dm-tag-input');
  await draft.fill('typed-here');
  await addTag(page, remoteTag);
  await expect(tab.locator(`[data-rm-tag="${remoteTag}"]`)).toBeVisible();
  await expect(draft).toHaveValue('typed-here');
  await expect(draft).toBeFocused();
  await draft.press('Enter');
  await expect.poll(() => tagsOnDisk(page)).toEqual(['imported', remoteTag, 'typed-here']);
  await tab.close();
  expect(pageErrors).toEqual([]);
});
