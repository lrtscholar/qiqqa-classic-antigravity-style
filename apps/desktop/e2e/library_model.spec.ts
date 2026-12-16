import type { Page } from '@playwright/test';
import { boot, expect, runPaletteAction, test } from './fixtures';

const BIB = `@article{weick2005,
  title = {Organizing and the Process of {Sensemaking}},
  author = {Weick, Karl E. and Sutcliffe, Kathleen M. and Obstfeld, David},
  journal = {Organization Science}, year = {2005}, volume = {16}, number = {4}, pages = {409--421}
}
@book{march1994,
  title = {A Primer on Decision Making}, author = {March, James G.}, publisher = {Free Press}, year = {1994}
}`;

test('collections, unfiled view and trash work end to end in the browser build', async ({ page, pageErrors }) => {
  await boot(page);
  await page.locator('#hidden-file-picker').setInputFiles([{ name: 'refs.bib', mimeType: 'text/plain', buffer: Buffer.from(BIB) }]);
  await expect(page.locator('#status-toast')).toContainText('Imported 2 references', { timeout: 10000 });
  await runPaletteAction(page, 'Open Active Research Library');
  const list = page.locator('#lc-listview');
  await expect(list).toContainText('Sensemaking');
  await list.getByText('A Primer on Decision Making').first().click();
  await expect(list.locator('.q-cat-item[aria-current="true"]')).toContainText('A Primer on Decision Making');

  // New collection from the tree.
  await page.locator('#lm-new-col').click();
  await page.locator('#lm-ask-input').fill('Theory');
  await page.locator('#lm-ask-input').press('Enter');
  const col = page.locator('[data-lm-col]', { hasText: 'Theory' });
  await expect(col).toBeVisible();

  // File a paper by the context menu.
  await list.getByText('Organizing and the Process of Sensemaking').first().click({ button: 'right' });
  await expect(list.locator('.q-cat-item[aria-current="true"]')).toContainText('Sensemaking');
  await page.getByText('Add to collection…').first().click();
  await page.locator('[data-pick]', { hasText: 'Theory' }).click();
  await expect(col.locator('.lm-count')).toHaveText('1');

  // The collection shows only its paper; Unfiled shows the other one.
  await col.click();
  await expect(list).toContainText('Sensemaking');
  await expect(list).not.toContainText('A Primer on Decision Making');
  await page.locator('[data-lm-scope="unfiled"]').click();
  await expect(list).toContainText('A Primer on Decision Making');
  await expect(list).not.toContainText('Sensemaking');

  // Move to trash, then restore from the Trash view.
  await list.getByText('A Primer on Decision Making').first().click({ button: 'right' });
  await page.getByText('Move to trash').first().click();
  const confirm = page.getByRole('button', { name: /Move to trash/ }).last();
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await expect(page.locator('[data-lm-scope="trash"] .lm-count')).toHaveText('1');
  await page.locator('[data-lm-scope="trash"]').click();
  await expect(page.locator('.lm-trash')).toContainText('A Primer on Decision Making');
  await page.locator('[data-restore-doc]').first().click();
  await expect(page.locator('[data-lm-scope="trash"] .lm-count')).toHaveText('0');
  await page.locator('[data-lm-scope="library"]').click();
  await expect(list).toContainText('A Primer on Decision Making');
  expect(pageErrors).toEqual([]);
});

test('the collections tree and the Move to… list work from the keyboard alone', async ({ page, pageErrors }) => {
  await boot(page);
  await page.locator('#hidden-file-picker').setInputFiles([{ name: 'refs.bib', mimeType: 'text/plain', buffer: Buffer.from(BIB) }]);
  await expect(page.locator('#status-toast')).toContainText('Imported 2 references', { timeout: 10000 });
  await runPaletteAction(page, 'Open Active Research Library');
  for (const name of ['Methods', 'Theory']) {
    await page.locator('#lm-new-col').click();
    await page.locator('#lm-ask-input').fill(name);
    await page.locator('#lm-ask-input').press('Enter');
    await expect(page.locator('[data-lm-col]', { hasText: name })).toBeVisible();
  }
  const tree = page.getByRole('tree', { name: 'Library, collections and views' });
  const item = (name: RegExp) => tree.getByRole('treeitem', { name });
  // Section labels name groups of the tree; every row is a tree item with a selection state.
  await expect(tree.getByRole('group', { name: 'Views' }).getByRole('treeitem', { name: /^Trash, 0 items$/ })).toBeVisible();
  await expect(item(/^My library, \d+ items$/)).toHaveAttribute('aria-selected', 'true');
  await expect(item(/^My library/)).toHaveAttribute('aria-expanded', 'true');
  // One tab stop: only one row is in the tab order.
  await expect(tree.locator('[role="treeitem"][tabindex="0"]')).toHaveCount(1);

  // Arrow keys move, Enter opens (and the focus stays on the row).
  await item(/^My library/).focus();
  await page.keyboard.press('ArrowDown');
  await expect(item(/^Methods, 0 items$/)).toBeFocused();
  await expect(item(/^Methods/)).toHaveAttribute('aria-level', '2');
  await page.keyboard.press('Enter');
  await expect(item(/^Methods/)).toHaveAttribute('aria-selected', 'true');
  await expect(item(/^My library/)).toHaveAttribute('aria-selected', 'false');
  await expect(item(/^Methods/)).toBeFocused();

  // Shift+F10 opens the row menu; Move to… is a list box with one tab stop.
  await page.keyboard.press('Shift+F10');
  await page.getByText('Move to…').first().click();
  const box = page.getByRole('listbox', { name: 'New place for the collection' });
  await expect(box.getByRole('option', { name: /Top level \(here now\)/ })).toHaveAttribute('aria-disabled', 'true');
  await expect(box.getByRole('option', { name: 'Methods' })).toHaveCount(0);
  await expect(box.locator('[role="option"][tabindex="0"]')).toHaveCount(1);
  const theory = box.getByRole('option', { name: 'Theory' });
  await expect(theory).toBeFocused();
  await expect(theory).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page.locator('#status-toast')).toContainText('Moved "Methods" to "Theory"');

  // Methods is now a child of Theory, one level deeper, inside Theory's group.
  await expect(item(/^Theory/)).toHaveAttribute('aria-expanded', 'true');
  await expect(item(/^Theory/).getByRole('group').getByRole('treeitem', { name: /^Methods/ })).toHaveAttribute('aria-level', '3');
  await item(/^Methods/).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(item(/^Theory/)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(item(/^Theory/)).toHaveAttribute('aria-expanded', 'false');
  await expect(item(/^Methods/)).toHaveCount(0);
  await expect(item(/^Theory/)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(item(/^Theory/)).toHaveAttribute('aria-expanded', 'true');

  // F2 renames; End goes to the last row (Trash).
  await item(/^Theory/).focus();
  await page.keyboard.press('F2');
  await page.locator('#lm-ask-input').fill('Theories');
  await page.locator('#lm-ask-input').press('Enter');
  await expect(item(/^Theories/)).toBeVisible();
  await item(/^Theories/).focus();
  await page.keyboard.press('End');
  await expect(item(/^Trash/)).toBeFocused();
  expect(pageErrors).toEqual([]);
});

test('browser permanent deletion keeps Trash intact when IndexedDB fails and retries safely', async ({ page, pageErrors }) => {
  await boot(page);
  await page.locator('#hidden-file-picker').setInputFiles([{ name: 'refs.bib', mimeType: 'text/plain', buffer: Buffer.from(BIB) }]);
  await expect(page.locator('#status-toast')).toContainText('Imported 2 references');
  await runPaletteAction(page, 'Open Active Research Library');

  await page.locator('#lm-new-col').click();
  await page.locator('#lm-ask-input').fill('Theory');
  await page.locator('#lm-ask-input').press('Enter');
  const list = page.locator('#lc-listview');
  const paper = list.getByText('Organizing and the Process of Sensemaking').first();
  await paper.click({ button: 'right' });
  await page.getByText('Add to collection…').first().click();
  await page.locator('[data-pick]', { hasText: 'Theory' }).click();
  await expect(page.locator('[data-lm-col]', { hasText: 'Theory' }).locator('.lm-count')).toHaveText('1');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    let abortMove = true;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (abortMove && this.name === 'docs' && value?.trashed_at_ms) {
        abortMove = false;
        queueMicrotask(() => this.transaction.abort());
      }
      return request;
    };
  });
  const moveToTrash = async () => {
    await paper.click({ button: 'right' });
    await page.getByText('Move to trash').first().click();
    const confirmMove = page.locator('#del-ok');
    if (await confirmMove.isVisible()) await confirmMove.click();
  };
  await moveToTrash();
  await expect(page.locator('#status-toast')).toContainText('Could not move the papers to the trash');
  await expect(paper).toBeVisible();
  await moveToTrash();
  await expect(page.locator('#status-toast')).toContainText('Moved 1 paper to the trash');
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Loaded 2 references');
  await runPaletteAction(page, 'Open Active Research Library');
  await expect(page.locator('[data-lm-col]', { hasText: 'Theory' })).toBeVisible();
  await page.locator('[data-lm-scope="trash"]').click();
  const purge = page.locator('[data-purge-doc]');
  const docId = (await purge.getAttribute('data-purge-doc'))!;
  type TestStorage = {
    failNextPurge(store: string): void;
    rearmNextCleanup(): void;
    setPaperTrashed(trashed: boolean): Promise<void>;
    readPurgeState(): Promise<boolean[]>;
    readSavedDetails(title: string): Promise<string>;
  };
  await page.evaluate(async (id) => {
    const attachmentId = 'purge-test-attachment';
    const read = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await read(indexedDB.open('folio-studio-browser-library'));
    const attachments = await read(indexedDB.open('folio-studio-browser-attachments'));
    const pdf = new Uint8Array([37, 80, 68, 70]);
    await read(db.transaction('pdfs', 'readwrite').objectStore('pdfs').put(pdf, id));
    const attachmentWrite = attachments.transaction(['meta', 'files'], 'readwrite');
    await Promise.all([
      read(attachmentWrite.objectStore('meta').put({ id: attachmentId, doc_id: id, kind: 'pdf' })),
      read(attachmentWrite.objectStore('files').put(pdf, attachmentId)),
    ]);

    const savedExtras = localStorage.getItem('folio_qiqqa_doc_extra_v5') ?? '{}';
    let failStore = '';
    let rearmNext = false;
    const originalDelete = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (key) {
      const request = originalDelete.call(this, key);
      if (rearmNext && this.name === 'meta' && key === attachmentId) {
        rearmNext = false;
        const extras = JSON.parse(localStorage.getItem('folio_qiqqa_doc_extra_v5') ?? '{}');
        extras[id] = JSON.parse(savedExtras)[id];
        localStorage.setItem('folio_qiqqa_doc_extra_v5', JSON.stringify(extras));
        const purges = db.transaction('purges', 'readwrite').objectStore('purges');
        const get = purges.get(id);
        get.onsuccess = () => purges.put({ id, pending: true, revision: get.result.revision + 1 });
      }
      if (this.name === failStore && (key === id || key === attachmentId)) {
        failStore = '';
        queueMicrotask(() => this.transaction.abort());
      }
      return request;
    };
    Object.assign(window, {
      failNextPurge(store: string) { failStore = store; },
      rearmNextCleanup() { rearmNext = true; },
      async setPaperTrashed(trashed: boolean) {
        const transaction = db.transaction('docs', 'readwrite');
        const store = transaction.objectStore('docs');
        const record = await read(store.get(id));
        if (trashed) record.trashed_at_ms = Date.now();
        else delete record.trashed_at_ms;
        await read(store.put(record));
      },
      async readSavedDetails(title: string) {
        const docs = await read(db.transaction('docs', 'readonly').objectStore('docs').getAll());
        const doc = docs.find((record) => record.title === title);
        const extras = JSON.parse(localStorage.getItem('folio_qiqqa_doc_extra_v5') ?? '{}');
        return JSON.stringify(doc ? extras[doc.id] ?? {} : {});
      },
      async readPurgeState() {
        const library = db.transaction(['docs', 'pdfs'], 'readonly');
        const files = attachments.transaction(['meta', 'files'], 'readonly');
        const collections = localStorage.getItem('folio_library_collections_v1') ?? '';
        const extras = localStorage.getItem('folio_qiqqa_doc_extra_v5') ?? '';
        const records = await Promise.all([
          read(library.objectStore('docs').get(id)),
          read(library.objectStore('pdfs').get(id)),
          read(files.objectStore('meta').get(attachmentId)),
          read(files.objectStore('files').get(attachmentId)),
        ]);
        return [...records.map(Boolean), collections.includes(id), extras.includes(id)];
      },
    } satisfies TestStorage);
  }, docId);
  const readState = () => page.evaluate(() => (window as unknown as TestStorage).readPurgeState());
  const deletePaper = async (failStore: string) => {
    await page.evaluate((store) => (window as unknown as TestStorage).failNextPurge(store), failStore);
    await purge.click();
    await page.locator('#lm-confirm-ok').click();
  };

  await expect.poll(readState).toEqual([true, true, true, true, true, true]);
  await deletePaper('docs');
  await expect(page.locator('#status-toast')).toContainText('Could not delete the papers permanently');
  await expect(purge).toHaveCount(1);
  expect(await readState()).toEqual([true, true, true, true, true, true]);

  // A second tab can restore the stored paper before this tab receives the update.
  await page.evaluate(() => (window as unknown as TestStorage).setPaperTrashed(false));
  await deletePaper('');
  await expect(page.locator('#status-toast')).toContainText('A paper is no longer in the saved trash');
  expect(await readState()).toEqual([true, true, true, true, true, true]);
  await page.evaluate(() => (window as unknown as TestStorage).setPaperTrashed(true));

  const openStale = async () => {
    const tab = await page.context().newPage();
    // Reproduce a stale view while a backgrounded tab has not processed its updates.
    await tab.addInitScript(() => Object.defineProperty(window, 'BroadcastChannel', { value: undefined }));
    await boot(tab);
    await runPaletteAction(tab, 'Open Active Research Library');
    await tab.locator('[data-lm-scope="trash"]').click();
    await expect(tab.locator('[data-restore-doc]')).toHaveCount(1);
    return tab;
  };
  const writer = await openStale();
  const newBib = '@book{simon1947, title={Administrative Behavior}, author={Simon, Herbert A.}, year={1947}, publisher={Macmillan}}';
  await writer.locator('#hidden-file-picker').setInputFiles([
    { name: 'from-another-tab.bib', mimeType: 'text/plain', buffer: Buffer.from(newBib) },
  ]);
  await expect(writer.locator('#status-toast')).toContainText('Imported 1 reference');
  const savedDetails = () => page.evaluate(() => (window as unknown as TestStorage).readSavedDetails('Administrative Behavior'));
  await expect.poll(savedDetails).toContain('Macmillan');
  await writer.close();

  const stale = await openStale();
  const staleAutosave = await openStale();
  const staleRestore = stale.locator('[data-restore-doc]');

  await deletePaper('meta');
  const retry = page.getByRole('button', { name: /^Retry cleanup:/ });
  await expect(retry).toBeVisible();
  await expect(purge).toHaveCount(0);
  expect(await readState()).toEqual([false, false, true, true, false, false]);
  expect(await savedDetails()).toContain('Macmillan');
  await staleRestore.click();
  await expect(stale.locator('#status-toast')).toContainText('permanently deleted in another tab');
  await expect(staleRestore).toHaveCount(0);
  expect(await readState()).toEqual([false, false, true, true, false, false]);
  await stale.close();

  // An unrelated import saves this tab's library without writing back the retired paper.
  const extraBib = '@book{cyertmarch1963, title={A Behavioral Theory of the Firm}, author={Cyert, Richard M. and March, James G.}, year={1963}}';
  await staleAutosave.locator('#hidden-file-picker').setInputFiles([
    { name: 'another.bib', mimeType: 'text/plain', buffer: Buffer.from(extraBib) },
  ]);
  await expect(staleAutosave.locator('#status-toast')).toContainText('Imported 1 reference');
  expect((await readState()).slice(0, 2)).toEqual([false, false]);
  await staleAutosave.close();
  // An older cleanup cannot clear work created while it was deleting attachments.
  await page.evaluate(() => (window as unknown as TestStorage).rearmNextCleanup());
  await retry.click();
  await expect(page.locator('#status-toast')).toContainText('new data from another tab');

  // Startup can finish cleanup after the status action or the original tab is gone.
  const reopened = await page.context().newPage();
  await boot(reopened);
  await expect.poll(readState).toEqual([false, false, false, false, false, false]);
  expect(await savedDetails()).toContain('Macmillan');
  await reopened.close();
  await retry.click();
  await expect(page.locator('#status-toast')).toContainText('Finished cleaning up the deleted papers');
  expect(await readState()).toEqual([false, false, false, false, false, false]);
  expect(pageErrors).toEqual([]);
});

test('collection restore and permanent deletion rebase across browser tabs', async ({ page, pageErrors }) => {
  const openLibrary = (tab: Page) => runPaletteAction(tab, 'Open Active Research Library');
  const collection = (tab: Page, name: string) => tab.locator('[data-lm-col]', { hasText: name });
  const trashRow = (tab: Page, name: string) => tab.locator('.lm-trash-row', { hasText: name });
  const openTrash = (tab: Page) => tab.locator('[data-lm-scope="trash"]').click();
  const create = async (tab: Page, name: string) => {
    await tab.locator('#lm-new-col').click();
    await tab.locator('#lm-ask-input').fill(name);
    await tab.locator('#lm-ask-input').press('Enter');
    await expect(collection(tab, name)).toBeVisible();
  };

  await boot(page);
  await openLibrary(page);
  for (const name of ['Delete one', 'Empty later', 'Keep this']) {
    await create(page, name);
    await collection(page, name).click({ button: 'right' });
    await page.getByText('Move collection to trash', { exact: true }).click();
    await expect(collection(page, name)).toHaveCount(0);
  }
  await openTrash(page);

  const second = await page.context().newPage();
  second.on('pageerror', (error) => pageErrors.push(error.message));
  await boot(second);
  await openLibrary(second);
  await openTrash(second);
  await trashRow(second, 'Keep this').locator('[data-restore-col]').click();
  await expect(collection(second, 'Keep this')).toBeVisible();
  await create(second, 'Added in the second tab');
  await openTrash(second);

  // The first tab still displays the newly restored collection in its old Trash view.
  await expect(trashRow(page, 'Keep this')).toBeVisible();
  await trashRow(page, 'Delete one').locator('[data-purge-col]').click();
  await page.locator('#lm-confirm-ok').click();
  await expect(trashRow(page, 'Delete one')).toHaveCount(0);
  await expect(collection(page, 'Keep this')).toBeVisible();
  await expect(collection(page, 'Added in the second tab')).toBeVisible();

  // The second tab's old Restore control must rebase on the latest saved state.
  await trashRow(second, 'Delete one').locator('[data-restore-col]').click();
  await expect(second.locator('#status-toast')).toContainText('no longer in the trash');
  await expect(trashRow(second, 'Delete one')).toHaveCount(0);
  await create(second, 'Added before Empty trash');
  await page.locator('#lm-trash-empty').click();
  await page.locator('#lm-confirm-ok').click();
  await expect(page.locator('.lm-trash-row')).toHaveCount(0);
  await expect(collection(page, 'Added before Empty trash')).toBeVisible();

  // Both pages can save unrelated collections while holding different views of the same data.
  await Promise.all([create(page, 'Concurrent first'), create(second, 'Concurrent second')]);
  await second.close();
  await boot(page);
  await openLibrary(page);
  for (const name of ['Keep this', 'Added in the second tab', 'Added before Empty trash', 'Concurrent first', 'Concurrent second']) {
    await expect(collection(page, name)).toBeVisible();
  }
  await openTrash(page);
  await expect(page.locator('.lm-trash-row')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
