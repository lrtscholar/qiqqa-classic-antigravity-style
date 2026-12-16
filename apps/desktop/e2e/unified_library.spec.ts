import type { Browser, Page } from '@playwright/test';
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

async function addPaper(page: Page, title = alpha, comments = noteA) {
  const key = title === alpha ? 'alpha' : 'beta';
  const bib = '@article{' + key + ', title={' + title + '}, author={Example, Anne}, year={2001}}';
  await page.locator('#hidden-file-picker').setInputFiles({
    name: key + '.bib', mimeType: 'text/plain', buffer: Buffer.from(bib),
  });
  await expect(page.locator('#status-toast')).toContainText('Imported 1 reference');
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('#lc-listview').getByText(title, { exact: true }).first().click();
  await page.locator('[data-dm-tab=annotations]').click();
  const note = page.getByLabel('Personal review comments');
  const id = (await note.getAttribute('data-catalog-doc'))!;
  await note.fill(comments);
  await note.press('Tab');
  await expect.poll(async () => (await details(page))[id]?.comments).toBe(comments);
  return id;
}

async function openBackup(page: Page) {
  await page.keyboard.press('Control+Alt+b');
  await expect(page.locator('#studio-vault-modal')).toBeVisible();
}

async function editSavedNote(page: Page, id: string, comment: string) {
  const note = page.getByLabel('Personal review comments');
  await expect(note).toHaveAttribute('data-catalog-doc', id);
  await note.fill(comment);
  await note.press('Tab');
  await expect.poll(async () => (await details(page))[id]?.comments).toBe(comment);
  await expect.poll(() => page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true);
}

async function detailReceipt(page: Page, name = 'folio-document-details') {
  return page.evaluate(async (name) => {
    const read = <T>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await read(indexedDB.open(name));
    try { return await read(db.transaction('writers').objectStore('writers').get('lock')); }
    finally { db.close(); }
  }, name);
}

async function exportBackup(page: Page) {
  if (!await page.locator('#studio-vault-modal').count()) await openBackup(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#svm-export').click()]);
  return readFile((await download.path())!, 'utf8');
}

async function anotherWindow(page: Page, errors: string[], browser?: Browser) {
  const fresh = browser
    ? await browser.newPage({ baseURL: new URL(page.url()).origin, serviceWorkers: 'block' })
    : await page.context().newPage();
  fresh.on('pageerror', (error) => errors.push(error.message));
  await fresh.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(fresh);
  return fresh;
}

async function noNotifications(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'BroadcastChannel', { value: undefined });
    window.addEventListener('storage', (event) => event.stopImmediatePropagation(), true);
    Object.defineProperty(navigator, 'locks', { value: undefined });
  });
}

// A writer can commit metadata and stop before sending its notification.
async function updateStoredRow(page: Page, id: string, fields: Record<string, unknown>) {
  await page.evaluate(async ({ id, fields }) => {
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
        read.onsuccess = () => docs.put({ ...read.result, ...fields });
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  }, { id, fields });
}

async function pauseExport(page: Page) {
  await page.evaluate(() => {
    const original = SubtleCrypto.prototype.digest;
    SubtleCrypto.prototype.digest = async function (algorithm, bytes) {
      SubtleCrypto.prototype.digest = original;
      await new Promise<void>((resume) => {
        window.addEventListener('resume-export', () => {
          delete document.body.dataset.hashing;
          resume();
        }, { once: true });
        document.body.dataset.hashing = 'paused';
      });
      return original.call(this, algorithm, bytes);
    };
  });
  await page.locator('#svm-export').click();
  await expect(page.locator('body')).toHaveAttribute('data-hashing', 'paused');
  return () => page.evaluate(() => window.dispatchEvent(new Event('resume-export')));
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

for (const silent of [false, true]) {
  test('a second tab backs up restored papers and notes ' + (silent ? 'without notifications or Web Locks' : 'after a catalog notification'), async ({ browser, page, pageErrors }) => {
    if (silent) await noNotifications(page);
    await boot(page);
    const source = await anotherWindow(page, pageErrors, browser);
    const idA = await addPaper(source);
    const original = await exportBackup(source);
    await source.close();

    const idB = await addPaper(page, beta, noteB);
    const previous = await stored(page, extras);
    const betaReceipt = await detailReceipt(page);
    if (silent) await page.context().addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
    await page.keyboard.press('F1');
    await clickToolbarButton(page, '#sp-btn-research');
    await page.locator('[data-section-nav="papers"]').click();
    const results = page.locator('[data-rp-results]');
    await expect(results).toContainText(beta);
    await expect(results).not.toContainText(alpha);
    const peer = await anotherWindow(page, pageErrors);
    await openBackup(peer);
    await peer.locator('#svm-restore-file').setInputFiles(file(original));
    await restore(peer);
    await expect(peer.locator('#status-toast')).toContainText('Loaded 2 references');
    const restoredReceipt = await detailReceipt(peer);
    expect(restoredReceipt.revision).not.toBe(betaReceipt.revision);
    expect(JSON.stringify(restoredReceipt)).not.toContain(noteA);
    await page.bringToFront();
    if (silent) await expect(results).not.toContainText(alpha);
    else await expect(results).toContainText(alpha);
    const second = await exportBackup(page);
    const snapshot = JSON.parse(second).library;
    expect(snapshot.docs.map((d: { id: string }) => d.id).sort()).toEqual([idA, idB].sort());
    expect(snapshot.docExtras[idA].comments).toBe(noteA);
    expect(snapshot.docExtras[idB].comments).toBe(noteB);
    await expect(results).toContainText(alpha);
    await page.keyboard.press('Escape');
    await page.locator('[data-rp-search]').fill(alpha);
    await page.locator('[data-rp-section="annotations"]').click();
    await expect(page.locator('[data-rp-detail]')).toContainText(noteA);
    // A refresh must also leave the already-open peer able to save future changes.
    await runPaletteAction(page, 'Open Active Research Library');
    await page.locator('#lc-listview').getByText(alpha, { exact: true }).first().click();
    await page.locator('[data-dm-tab=annotations]').click();
    await expect(page.getByLabel('Personal review comments')).toHaveValue(noteA);
    if (silent) {
      // A window may render the new note but see the older storage cache
      // when the first exclusive writer gets its turn. Delay two attempts.
      await page.evaluate(({ key, stale }) => {
        const get = IDBObjectStore.prototype.get;
        const read = Storage.prototype.getItem;
        let delay = false;
        let attempts = 0;
        IDBObjectStore.prototype.get = function (name) {
          const request = get.call(this, name);
          if (name === 'lock' && this.transaction.db.name === 'folio-document-details') {
            request.addEventListener('success', () => {
              delay = ++attempts <= 2;
              document.body.dataset.attempts = String(attempts);
            });
          }
          return request;
        };
        Storage.prototype.getItem = function (name) {
          if (name === key && delay) return stale;
          return read.call(this, name);
        };
      }, { key: extras, stale: previous });
    }
    await editSavedNote(page, idA, 'First edit after restore');
    if (silent) expect(Number(await page.locator('body').getAttribute('data-attempts'))).toBeGreaterThanOrEqual(3);
    await editSavedNote(page, idA, 'Second edit after restore');
    expect((await details(page))[idB].comments).toBe(noteB);
    const updated = JSON.parse(await exportBackup(page));
    expect(updated.library.docExtras[idA].comments).toBe('Second edit after restore');
    await page.reload();
    await expect(page.locator('#status-toast')).toContainText('Loaded 2 references');
    expect((await details(page))[idA].comments).toBe('Second edit after restore');
    await peer.close();

    // Only the second download is available in this third browser profile.
    const recovered = await anotherWindow(page, pageErrors, browser);
    await openBackup(recovered);
    await recovered.locator('#svm-restore-file').setInputFiles(file(second));
    await restore(recovered);
    await expect(recovered.locator('#status-toast')).toContainText('Loaded 2 references');
    expect((await records(recovered)).map((d) => d.title).sort()).toEqual([alpha, beta].sort());
    const notes = await details(recovered);
    expect(notes[idA].comments).toBe(noteA);
    expect(notes[idB].comments).toBe(noteB);
    await recovered.close();
    expect(pageErrors).toEqual([]);
  });
}

test('a suspended empty tab exports new metadata and rejects writes that race the checksum', async ({ page, pageErrors }) => {
  await noNotifications(page);
  await boot(page);
  const peer = await anotherWindow(page, pageErrors);
  const id = await addPaper(peer);
  await updateStoredRow(peer, id, { tags: ['added elsewhere'], title: 'Updated Alpha' });
  await openBackup(page);
  let downloads = 0;
  page.on('download', () => { downloads++; });
  const resume = await pauseExport(page);
  await updateStoredRow(peer, id, { browserStoredPdf: true, content_blake3: 'changed-attachment' });
  await resume();
  await expect(page.locator('#studio-vault-modal')).toContainText('library changed during export');
  expect(downloads).toBe(0);
  const retry = await pauseExport(page);
  await put(peer, extras, { [id]: { comments: 'Latest comment' } });
  await retry();
  await expect(page.locator('#studio-vault-modal')).toContainText('Saved work changed during export');
  expect(downloads).toBe(0);
  const saved = await exportBackup(page);
  expect(downloads).toBe(1);
  const snapshot = JSON.parse(saved);
  expect(snapshot.library.docs).toHaveLength(1);
  expect(snapshot.library.docs[0]).toMatchObject({ id, title: 'Updated Alpha', tags: ['added elsewhere'] });
  expect(snapshot.library.docExtras[id].comments).toBe('Latest comment');
  expect(JSON.parse(snapshot.studio.entries[extras])[id].comments).toBe('Latest comment');
  expect(saved).not.toContain('changed-attachment');
  expect(saved).not.toContain('browserStoredPdf');
  await expect(page.locator('#studio-vault-modal')).not.toContainText('Backup stopped');
  await updateStoredRow(peer, id, { trashed_at_ms: 123 });
  expect(JSON.parse(await exportBackup(page)).library.docs).toEqual([]);
  await updateStoredRow(peer, id, { tags: null });
  await page.locator('#svm-export').click();
  await expect(page.locator('#studio-vault-modal')).toContainText('unreadable paper');
  expect(downloads).toBe(2);
  await peer.close();
  expect(pageErrors).toEqual([]);
});

test('a local reading note waiting for its writer blocks the download until saved', async ({ page, pageErrors }) => {
  await boot(page);
  const id = await addPaper(page);
  await page.evaluate(() => new Promise<void>((held) => {
    void navigator.locks.request('folio-document-details', () => new Promise<void>((release) => {
      window.addEventListener('release-writer', () => release(), { once: true });
      held();
    }));
  }));
  const note = page.getByLabel('Personal review comments');
  await note.fill('Queued local change');
  await note.press('Tab');
  await openBackup(page);
  let downloads = 0;
  page.on('download', () => { downloads++; });
  await page.locator('#svm-export').click();
  await expect(page.locator('#studio-vault-modal')).toContainText('Save your open paper edits');
  expect(downloads).toBe(0);
  await page.evaluate(() => window.dispatchEvent(new Event('release-writer')));
  await expect.poll(async () => (await details(page))[id].comments).toBe('Queued local change');
  const saved = JSON.parse(await exportBackup(page));
  expect(saved.library.docExtras[id].comments).toBe('Queued local change');
  expect(downloads).toBe(1);
  expect(pageErrors).toEqual([]);
});

test('a named library backup never changes another catalog, even with colliding paper IDs', async ({ page, pageErrors }) => {
  await boot(page);
  const id = await addPaper(page);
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
  const id = await addPaper(page);
  const backup = await exportBackup(page);
  await put(page, suite, { version: 1, project: 'Keep after preview' });
  await page.locator('#svm-restore-file').setInputFiles(file(backup));
  await expect(page.locator('#svm-restore-confirm')).toBeVisible();
  await updateStoredRow(page, id, { title: 'Another paper after preview' });
  await page.evaluate(({ suite, extras }) => {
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
  }, { suite, extras });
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
  const fresh = await anotherWindow(page, pageErrors, browser);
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
  const id = await addPaper(page);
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

test('desktop vault recovery respects a later edit on failure and publishes receipts on retry', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  await boot(page);
  const peer = await anotherWindow(page, pageErrors);
  const goal = 'folio_focus_goal_v1';
  await put(page, goal, 'Original local goal');
  await put(page, suite, { version: 1, project: 'Original desktop project' });
  await page.evaluate(({ goal, suite }) => {
    const bridge = (window as unknown as { __TAURI_INTERNALS__: {
      invoke: (cmd: string, args: { backUpOverwritten?: boolean }) => Promise<unknown>;
    } }).__TAURI_INTERNALS__;
    const original = bridge.invoke;
    let deny = true;
    bridge.invoke = async (cmd, args) => {
      if (cmd === 'list_suite_backups') return [{
        file_name: 'overwritten-1.json', path: 'overwritten-1.json', kind: 'overwritten',
        saved_at_ms: 1, keys: [goal, suite], error: null,
      }];
      if (cmd === 'read_suite_backup') return { entries: {
        [goal]: JSON.stringify('Recovered goal'), [suite]: JSON.stringify({ version: 1, project: 'Recovered project' }),
      } };
      if (cmd === 'save_studio_suite_snapshot' && args.backUpOverwritten) {
        if (deny) {
          deny = false;
          await new Promise<void>((resume) => {
            window.addEventListener('finish-denied-save', () => resume(), { once: true });
            document.body.dataset.saving = 'paused';
          });
          throw new Error('Fixture refused the desktop save');
        }
        return { written: 2, backups: [] };
      }
      return original(cmd, args);
    };
  }, { goal, suite });
  await openBackup(page);
  const action = page.getByRole('button', { name: 'Restore replaced suites' });
  await action.click();
  await page.locator('[data-svm-confirm]').click();
  await expect(page.locator('body')).toHaveAttribute('data-saving', 'paused');
  await expect.poll(() => stored(peer, suite)).toContain('Recovered project');
  await put(peer, suite, { version: 1, project: 'Saved in the other window' });
  await expect.poll(() => stored(page, suite)).toContain('Saved in the other window');
  await page.evaluate(() => window.dispatchEvent(new Event('finish-denied-save')));
  await expect(action).toBeEnabled();
  await expect.poll(() => stored(page, goal)).toContain('Original local goal');
  expect(await stored(page, suite)).toContain('Saved in the other window');
  expect(await detailReceipt(page, 'folio-focus-sprintIntention')).toBeUndefined();
  await action.click();
  await restore(page, '[data-svm-confirm]');
  expect(await stored(page, goal)).toContain('Recovered goal');
  expect(await stored(page, suite)).toContain('Recovered project');
  expect((await detailReceipt(page, 'folio-focus-sprintIntention')).restore).toBeTruthy();
  await peer.close();
  expect(pageErrors).toEqual([]);
});

test('a failed restore rolls back new catalog rows and suite changes together', async ({ page, pageErrors }) => {
  await boot(page);
  const id = await addPaper(page);
  const backup = JSON.parse(await exportBackup(page));
  delete backup.librarySha256;
  backup.library.docs.push({ id: 'new-row', title: 'New addition', doc_kind: 'vanilla', tags: [] });
  await put(page, suite, { version: 1, project: 'Must survive failure' });
  await put(page, 'folio_related_test_suite', { text: 'Old content' });
  await page.keyboard.press('Escape');
  await editSavedNote(page, id, 'Newer than the backup');
  const previousReceipt = await detailReceipt(page);
  await openBackup(page);
  await page.locator('#svm-restore-file').setInputFiles(file(JSON.stringify(backup)));
  await page.evaluate((key) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, value) {
      if (k === key) {
        Storage.prototype.setItem = original;
        original.call(this, 'folio_related_test_suite', JSON.stringify({ text: 'A concurrent edit' }));
        throw new DOMException('Fixture quota', 'QuotaExceededError');
      }
      original.call(this, k, value);
    };
  }, extras);
  await page.locator('#svm-restore-confirm').click();
  await expect(page.locator('#studio-vault-modal')).toContainText('Current suites are unchanged');
  await expect(page.locator('#studio-vault-modal')).toContainText('storage area is full');
  expect(await detailReceipt(page)).toEqual(previousReceipt);
  expect(await stored(page, suite)).toContain('Must survive failure');
  expect(await stored(page, 'folio_related_test_suite')).toContain('A concurrent edit');
  expect((await details(page))[id].comments).toBe('Newer than the backup');
  expect((await records(page)).map((d) => d.id)).toEqual([id]);
  expect(await stored(page, queue)).toBeNull();
  await page.keyboard.press('Escape');
  await editSavedNote(page, id, 'Later save after a rollback');
  expect(pageErrors).toEqual([]);
});

test('restore stops before writes when the notes writer is busy or the receipt cannot be stored', async ({ page, pageErrors }) => {
  await boot(page);
  const id = await addPaper(page);
  const backup = await exportBackup(page);
  await page.keyboard.press('Escape');
  await editSavedNote(page, id, 'Keep the current review');
  const receipt = await detailReceipt(page);
  await openBackup(page);
  await page.evaluate(() => new Promise<void>((held) => {
    void navigator.locks.request('folio-document-details', () => new Promise<void>((release) => {
      window.addEventListener('finish-peer-edit', () => release(), { once: true });
      held();
    }));
  }));
  await page.locator('#svm-restore-file').setInputFiles(file(backup));
  await page.locator('#svm-restore-confirm').click();
  await expect(page.locator('#studio-vault-modal')).toContainText('Another edit is being saved');
  expect(await detailReceipt(page)).toEqual(receipt);
  expect((await details(page))[id].comments).toBe('Keep the current review');
  // Never accept a stale pre-restore cache just because the Web Lock is now free.
  await page.evaluate(() => {
    window.dispatchEvent(new Event('finish-peer-edit'));
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = function (name) {
      return name === 'folio_qiqqa_doc_extra_v5' ? '{}' : read.call(this, name);
    };
    window.addEventListener('catch-up-cache', () => Storage.prototype.getItem = read, { once: true });
  });
  await page.locator('#svm-restore-file').setInputFiles(file(backup));
  await page.locator('#svm-restore-confirm').click();
  await expect(page.locator('#studio-vault-modal')).toContainText('Another window has newer work');
  await page.evaluate(() => window.dispatchEvent(new Event('catch-up-cache')));
  expect(await detailReceipt(page)).toEqual(receipt);
  expect((await details(page))[id].comments).toBe('Keep the current review');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.transaction.db.name === 'folio-document-details' && key === 'lock' && value?.restore) {
        IDBObjectStore.prototype.put = put;
        throw new DOMException('Receipt could not be saved', 'QuotaExceededError');
      }
      return put.call(this, value, key);
    };
  });
  await page.locator('#svm-restore-file').setInputFiles(file(backup));
  await page.locator('#svm-restore-confirm').click();
  await expect(page.locator('#studio-vault-modal')).toContainText('Receipt could not be saved');
  expect(await detailReceipt(page)).toEqual(receipt);
  expect((await details(page))[id].comments).toBe('Keep the current review');
  await page.locator('#svm-restore-file').setInputFiles(file(backup));
  await restore(page);
  await expect(page.locator('#status-toast')).toContainText('Loaded 1 reference');
  expect((await details(page))[id].comments).toBe(noteA);
  expect(pageErrors).toEqual([]);
});

test('closing a restoring tab releases staged notes without a lease or Web Locks', async ({ page, pageErrors }) => {
  await page.context().addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
  await boot(page);
  const id = await addPaper(page);
  const backup = await exportBackup(page);
  await page.keyboard.press('Escape');
  await editSavedNote(page, id, 'Keep the edit while restoring');
  const receipt = await detailReceipt(page);
  const peer = await anotherWindow(page, pageErrors);
  await put(peer, 'folio_focus_goal_v1', 'Goal added after export');
  await openBackup(peer);
  await peer.locator('#svm-restore-file').setInputFiles(file(backup));
  await peer.evaluate(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, version) => {
      if (name === 'folio-focus-sprintIntention') {
        // Stall the second writer after the first actual IDB transaction
        // has staged a receipt, before any catalog changes.
        document.body.dataset.staged = 'true';
        return {} as IDBOpenDBRequest;
      }
      return open(name, version);
    };
  });
  await peer.locator('#svm-restore-confirm').click();
  await expect(peer.locator('body')).toHaveAttribute('data-staged', 'true');
  await peer.close();
  expect(await detailReceipt(page)).toEqual(receipt);
  expect((await details(page))[id].comments).toBe('Keep the edit while restoring');
  expect(await stored(page, 'folio_focus_goal_v1')).toContain('Goal added after export');
  await editSavedNote(page, id, 'A new edit after closing the peer');
  expect(pageErrors).toEqual([]);
});

test('one restore coordinates private revisions across suites and records deletions without Web Locks', async ({ page, pageErrors }) => {
  await noNotifications(page);
  await boot(page);
  const secret = 'Private text passed as an imported revision';
  const office = 'folio_word_doc_v8:default';
  const goal = 'folio_focus_goal_v1';
  const scratch = 'folio_focus_scratchpad_v1';
  await put(page, office, { revision: secret, text: 'A short draft' });
  await put(page, goal, 'Restored focus goal');
  const backup = await exportBackup(page);
  await put(page, office, { revision: 'newer', text: 'Another draft' });
  await put(page, goal, 'Newer focus goal');
  await put(page, scratch, 'Cleared by restore');
  await page.locator('#svm-restore-file').setInputFiles(file(backup));
  await restore(page);
  const word = await detailReceipt(page, 'folio-writing-' + office);
  const focus = await detailReceipt(page, 'folio-focus-sprintIntention');
  const removed = await detailReceipt(page, 'folio-focus-quickScratchpad');
  expect(word.restore).toBeTruthy();
  expect(focus.restore).toBe(word.restore);
  expect(removed.restore).toBe(word.restore);
  expect(removed.revision).toBeNull();
  expect(JSON.stringify(word)).not.toContain(secret);
  expect(JSON.stringify(focus)).not.toContain('Restored focus goal');
  expect(await stored(page, office)).toContain('A short draft');
  expect(await stored(page, goal)).toContain('Restored focus goal');
  expect(await stored(page, scratch)).toBeNull();
  expect(pageErrors).toEqual([]);
});
