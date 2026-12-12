import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';
import { mockNativeHydration } from './native_library_fixture';

const extras = 'folio_qiqqa_doc_extra_v5';
const suite = 'folio_submission_desk_v1';
const queue = 'folio_pending_bundle_mount_v1';
const alpha = 'Backup experiment Alpha';
const beta = 'Independent Beta archive';
const noteA = 'Annotation in the original library';
const noteB = 'Annotation in the independent library';
const file = (text: string) => ({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) });
const stored = (page: Page, key: string) => page.evaluate((key) => localStorage.getItem(key), key);
const put = (page: Page, key: string, value: unknown) =>
  page.evaluate(([key, text]) => localStorage.setItem(key, text), [key, JSON.stringify(value)]);
const details = async (page: Page, key = extras) => JSON.parse(await stored(page, key) ?? '{}');

async function records(page: Page, id = 'default'): Promise<{ id: string; title: string; browserStoredPdf?: boolean }[]> {
  return page.evaluate(async (id) => {
    const result = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await result(indexedDB.open('folio-studio-browser-library' + (id === 'default' ? '' : ':' + id)));
    try { return await result(db.transaction('docs').objectStore('docs').getAll()); }
    finally { db.close(); }
  }, id);
}

async function alphaPaper(page: Page) {
  const bib = '@article{alpha, title={' + alpha + '}, author={Example, Anne}, year={2001}}';
  await page.locator('#hidden-file-picker').setInputFiles({
    name: 'alpha.bib', mimeType: 'text/plain', buffer: Buffer.from(bib),
  });
  await expect(page.locator('#status-toast')).toContainText('Imported 1 reference');
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('#lc-listview').getByText(alpha, { exact: true }).first().click();
  await page.locator('[data-dm-tab=annotations]').click();
  const note = page.getByLabel('Personal review comments');
  const id = (await note.getAttribute('data-catalog-doc'))!;
  await note.fill(noteA);
  await note.press('Tab');
  await expect.poll(async () => (await details(page))[id]?.comments).toBe(noteA);
  return id;
}

async function openBackup(page: Page) {
  await page.keyboard.press('Control+Alt+b');
  await expect(page.locator('#studio-vault-modal')).toBeVisible();
}

async function exportBackup(page: Page) {
  await openBackup(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#svm-export').click()]);
  return readFile((await download.path())!, 'utf8');
}

async function restore(page: Page, selector = '#svm-restore-confirm') {
  await Promise.all([page.waitForEvent('load'), page.locator(selector).click()]);
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
}

async function namedLibrary(page: Page, id: string) {
  if (!await page.locator('#sp-btn-libraries').count()) await page.keyboard.press('F1');
  await expect(page.locator('#sp-btn-libraries').first()).toBeAttached();
  await clickToolbarButton(page, '#sp-btn-libraries');
  await page.getByText('Open / Build a Bundle Library (.qiqqa-bundle)', { exact: true }).click();
  const bundle = {
    format: 'qiqqa-bundle-v6', library: { title: 'Beta collection' },
    docs: [
      { id, doc_kind: 'pdf', title: beta, authors_display: 'Beta author', tags: [] },
      { id: 'outsider-b', doc_kind: 'epub_reflow', title: 'Outside chapter', tags: [] },
    ],
    docExtras: { [id]: { comments: noteB } },
  };
  await page.locator('#intr-import-bundle').setInputFiles(file(JSON.stringify(bundle)));
  await page.locator('#bundle-preview [data-save]').click();
  await expect(page).toHaveURL(/folioLibrary=bundle-/);
  await expect(page.locator('#lc-listview')).toContainText(beta);
  return new URL(page.url()).searchParams.get('folioLibrary')!;
}

test('a named library backup never changes another catalog, even with colliding paper IDs', async ({ page, pageErrors }) => {
  await boot(page);
  const id = await alphaPaper(page);
  const initial = await records(page);
  const catalog = await namedLibrary(page, id);
  const key = extras + ':' + catalog;
  await put(page, suite, { version: 1, project: 'B at export' });
  const backup = await exportBackup(page);
  expect(JSON.parse(backup).library.library.id).toEqual(catalog);
  await page.goto('/');
  await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
  await put(page, suite, { version: 1, project: 'A after export' });
  await openBackup(page);
  await page.locator('#svm-restore-file').setInputFiles(file(backup));
  await expect(page.locator('#studio-vault-modal')).toContainText('different library');
  await expect(page.locator('#svm-restore-confirm')).toHaveCount(0);
  await expect(page.locator('#svm-recover')).toBeVisible();
  expectAccessible(await audit(page), 'Backup from a different catalog');
  expect(await stored(page, queue)).toBeNull();
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
    expect(await records(page)).toEqual(initial);
    expect((await details(page))[id].comments).toBe(noteA);
    expect((await details(page, key))[id].comments).toBe(noteB);
    expect(await stored(page, suite)).toContain('A after export');
  }
  // Restore in the owner. A newer, unrelated annotation must remain untouched.
  await put(page, extras, { [id]: { comments: 'Later work in Alpha' } });
  await put(page, key, { [id]: { comments: 'Later work in Beta' } });
  await page.goto('/?folioLibrary=' + catalog);
  await expect(page.locator('#status-toast')).toContainText('Loaded 2 references');
  await openBackup(page);
  await page.locator('#svm-restore-file').setInputFiles(file(backup));
  await restore(page);
  await expect(page.locator('#status-toast')).toContainText('Loaded 2 references');
  expect(await stored(page, suite)).toContain('B at export');
  expect((await details(page, key))[id].comments).toBe(noteB);
  expect((await details(page))[id].comments).toBe('Later work in Alpha');
  expect(await records(page)).toEqual(initial);
  expect((await records(page, catalog)).map((d) => d.title).sort()).toEqual([beta, 'Outside chapter'].sort());
  expect(pageErrors).toEqual([]);
});

test('a changed paper after preview blocks restore before any suite writes', async ({ page, pageErrors }) => {
  await boot(page);
  const id = await alphaPaper(page);
  const backup = await exportBackup(page);
  await put(page, suite, { version: 1, project: 'Keep after preview' });
  await page.locator('#svm-restore-file').setInputFiles(file(backup));
  await expect(page.locator('#svm-restore-confirm')).toBeVisible();
  // Simulate a tab that committed a new row but never delivered its broadcast.
  await page.evaluate(async ({ id, suite, extras }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('folio-studio-browser-library');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('docs', 'readwrite');
        const docs = tx.objectStore('docs');
        const read = docs.get(id);
        read.onsuccess = () => docs.put({ ...read.result, title: 'Another paper after preview' });
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
    const save = Storage.prototype.setItem;
    const remove = Storage.prototype.removeItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === suite || key === extras) document.body.dataset.restoreWrite = key;
      save.call(this, key, value);
    };
    Storage.prototype.removeItem = function (key) {
      if (key === suite || key === extras) document.body.dataset.restoreWrite = key;
      remove.call(this, key);
    };
  }, { id, suite, extras });
  await page.locator('#svm-restore-confirm').click();
  await expect(page.locator('#studio-vault-modal')).toContainText('different paper');
  expect(await page.locator('body').getAttribute('data-restore-write')).toBeNull();
  expect((await records(page))[0].title).toBe('Another paper after preview');
  expect(await stored(page, suite)).toContain('Keep after preview');
  // The previous unscoped startup queue must never be mounted into the active library.
  await put(page, queue, JSON.parse(backup).library);
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
  expect((await records(page))[0].title).toBe('Another paper after preview');
  expect(pageErrors).toEqual([]);
});

test('a named browser backup can recreate its missing directory, references and full annotations', async ({ page, browser, pageErrors }) => {
  await boot(page);
  const catalog = await namedLibrary(page, 'owned');
  const key = extras + ':' + catalog;
  const marks = {
    comments: noteB, pdfPassword: 'private-device-password', customBibFields: [{ key: 'edition', value: 'third' }],
    inkStrokes: { 1: [{ color: '#000000', points: [{ x: 0.1, y: 0.2 }] }] },
    ocrPages: { 1: { text: 'private OCR', words: [] } },
  };
  await put(page, key, { owned: marks });
  await put(page, suite, { version: 1, project: 'Transfer marker' });
  const text = await exportBackup(page);
  expect(text).not.toContain('private-device-password');
  expect(JSON.stringify(JSON.parse(text).library)).not.toContain('private OCR');
  const fresh = await browser.newPage({ baseURL: new URL(page.url()).origin, serviceWorkers: 'block' });
  fresh.on('pageerror', (error) => pageErrors.push(error.message));
  await fresh.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(fresh);
  await openBackup(fresh);
  await fresh.locator('#svm-restore-file').setInputFiles(file(text));
  await expect(fresh.locator('#studio-vault-modal')).toContainText('Recreate');
  await restore(fresh);
  await expect(fresh).toHaveURL(new RegExp('folioLibrary=' + catalog));
  await expect(fresh.locator('#lc-listview')).toContainText(beta);
  await fresh.reload();
  await expect(fresh.locator('#status-toast')).toContainText('Loaded 2 references');
  const restored = (await details(fresh, key)).owned;
  expect(restored).toMatchObject({ comments: noteB, customBibFields: marks.customBibFields, inkStrokes: marks.inkStrokes, ocrPages: marks.ocrPages });
  expect(restored.pdfPassword).toBeUndefined();
  expect((await records(fresh, catalog)).map((d) => d.id).sort()).toEqual(['outsider-b', 'owned']);
  expect(await records(fresh)).toEqual([]);
  expect(await stored(fresh, suite)).toContain('Transfer marker');
  await fresh.close();
  expect(pageErrors).toEqual([]);
});

test('unbound or colliding legacy references require explicit isolation and cannot replace suites', async ({ page, pageErrors }) => {
  await boot(page);
  const id = await alphaPaper(page);
  const backup = JSON.parse(await exportBackup(page));
  delete backup.librarySha256;
  delete backup.library.storage;
  backup.library.docs[0].title = beta;
  backup.library.docExtras[id].comments = noteB;
  await put(page, suite, { version: 1, project: 'Keep this project' });
  await page.locator('#svm-restore-file').setInputFiles(file(JSON.stringify(backup)));
  await expect(page.locator('#studio-vault-modal')).toContainText('different paper');
  await expect(page.locator('#svm-restore-confirm')).toHaveCount(0);
  delete backup.library.library.id;
  await page.locator('#svm-restore-file').setInputFiles(file(JSON.stringify(backup)));
  await expect(page.locator('#studio-vault-modal')).toContainText('does not identify its library');
  await expect(page.locator('#svm-restore-confirm')).toHaveCount(0);
  await restore(page, '#svm-recover');
  await expect(page.locator('#lc-listview')).toContainText(beta);
  const catalog = new URL(page.url()).searchParams.get('folioLibrary')!;
  expect((await details(page, extras + ':' + catalog))[id].comments).toBe(noteB);
  expect((await details(page))[id].comments).toBe(noteA);
  expect((await records(page))[0].title).toBe(alpha);
  expect(await stored(page, suite)).toContain('Keep this project');
  expect(await stored(page, queue)).toBeNull();
  expect(pageErrors).toEqual([]);
});

test('a desktop backup validates the active native catalog before replacing any suites', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  const id = 'current-native-paper';
  await page.addInitScript(({ key, id }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
      [id]: { comments: 'Native at export', pdfPassword: 'local-only-password' },
      unrelated: { comments: 'A different native library' },
    }));
  }, { key: extras, id });
  await boot(page);
  await page.evaluate(() => {
    const bridge = (window as unknown as { __TAURI_INTERNALS__: {
      invoke: (cmd: string, args: { content?: string; pruneMissing?: boolean }) => Promise<unknown>;
    } }).__TAURI_INTERNALS__;
    const original = bridge.invoke;
    bridge.invoke = async (cmd, args) => {
      if (cmd === 'plugin:dialog|save') return 'test-only-backup.json';
      if (cmd === 'write_text_file') {
        sessionStorage.setItem('captured-file', args.content!);
        return args.content!.length;
      }
      if (cmd === 'save_studio_suite_snapshot' && args.pruneMissing) {
        sessionStorage.setItem('restored-snapshot', JSON.stringify(args));
        return { written: 1, backups: [] };
      }
      return original(cmd, args);
    };
  });
  await put(page, suite, { version: 1, project: 'Native full suite marker' });
  await openBackup(page);
  await page.locator('#svm-export').click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('captured-file'))).toBeTruthy();
  const backup = (await page.evaluate(() => sessionStorage.getItem('captured-file')))!;
  expect(backup).not.toContain('local-only-password');
  const edited = JSON.parse(backup);
  expect(edited.library.library.id).toBe('library-a');
  expect(edited.library.docExtras.unrelated).toBeUndefined();
  edited.library.library.id = 'library-b';
  await put(page, suite, { version: 1, project: 'Native later' });
  await put(page, extras, {
    [id]: { comments: 'Native later', pdfPassword: 'later-device-password' },
    unrelated: { comments: 'Later unrelated note' },
  });
  await page.locator('#svm-restore-file').setInputFiles(file(JSON.stringify(edited)));
  await expect(page.locator('#studio-vault-modal')).toContainText('Library integrity check failed');
  delete edited.librarySha256;
  await page.locator('#svm-restore-file').setInputFiles(file(JSON.stringify(edited)));
  await expect(page.locator('#studio-vault-modal')).toContainText('different library');
  await expect(page.locator('#svm-restore-confirm')).toHaveCount(0);
  await expect(page.locator('#svm-recover')).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('restored-snapshot'))).toBeNull();
  expect(await stored(page, suite)).toContain('Native later');
  expect((await details(page))[id].comments).toBe('Native later');
  expect(await stored(page, queue)).toBeNull();
  await page.locator('#svm-restore-file').setInputFiles(file(backup));
  await restore(page);
  const saved = JSON.parse((await page.evaluate(() => sessionStorage.getItem('restored-snapshot')))!);
  expect(saved.backUpOverwritten).toBe(true);
  expect(saved.entries[suite]).toContain('Native full suite marker');
  expect((await details(page))[id]).toMatchObject({ comments: 'Native at export', pdfPassword: 'later-device-password' });
  expect((await details(page)).unrelated.comments).toBe('Later unrelated note');
  expect(await stored(page, queue)).toBeNull();
  expect(pageErrors).toEqual([]);
});

test('a failed restore rolls back new catalog rows and suite changes together', async ({ page, pageErrors }) => {
  await boot(page);
  const id = await alphaPaper(page);
  const backup = JSON.parse(await exportBackup(page));
  delete backup.librarySha256;
  backup.library.docs.push({ id: 'new-row', title: 'New addition', doc_kind: 'vanilla', tags: [] });
  await put(page, suite, { version: 1, project: 'Must survive failure' });
  await put(page, extras, { [id]: { comments: 'Newer than the backup' } });
  await page.locator('#svm-restore-file').setInputFiles(file(JSON.stringify(backup)));
  await page.evaluate((key) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, value) {
      if (k === key) {
        Storage.prototype.setItem = original;
        throw new DOMException('Fixture quota', 'QuotaExceededError');
      }
      original.call(this, k, value);
    };
  }, extras);
  await page.locator('#svm-restore-confirm').click();
  await expect(page.locator('#studio-vault-modal')).toContainText('Current suites are unchanged');
  expect(await stored(page, suite)).toContain('Must survive failure');
  expect((await details(page))[id].comments).toBe('Newer than the backup');
  expect((await records(page)).map((d) => d.id)).toEqual([id]);
  expect(await stored(page, queue)).toBeNull();
  expect(pageErrors).toEqual([]);
});
