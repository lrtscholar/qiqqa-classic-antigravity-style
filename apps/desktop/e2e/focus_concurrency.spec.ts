import type { Page } from '@playwright/test';
import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';

const knowledge = 'folio_knowledge_suites_v1';
const productivity = 'folio_focus_productivity_v10';
const noteInput = (tab: Page) => tab.locator('#fks-quick-input');
const submit = (tab: Page) => tab.locator('#fks-quick-submit');
const getNotes = (tab: Page) => tab.evaluate((key) => {
  const suite = JSON.parse(localStorage.getItem(key) ?? '{}');
  return (suite.obsidian?.notes ?? []).map((note: { body: string }) => note.body) as string[];
}, knowledge);
const getPoints = (tab: Page) => tab.evaluate((key) => {
  const activity = JSON.parse(localStorage.getItem(key) ?? '{}').dailyActivityByYmd ?? {};
  return (Object.values(activity) as number[]).reduce((sum, points) => sum + points, 0);
}, productivity);

async function tabs(page: Page, errors: string[], withoutLocks = false) {
  if (withoutLocks) await page.context().addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
  await boot(page);
  const other = await page.context().newPage();
  other.on('pageerror', (e) => errors.push(e.message));
  await other.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort('internetdisconnected'));
  await boot(other);
  return [page, other];
}

async function blockWrites(page: Page, key = knowledge) {
  await page.evaluate((denied) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, value) {
      if (k === denied) throw new DOMException('Simulated full storage', 'QuotaExceededError');
      original.call(this, k, value);
    };
    window.addEventListener('allow-write', () => { Storage.prototype.setItem = original; }, { once: true });
  }, key);
}

const allow = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('allow-write')));

async function holdKnowledgeWrite(page: Page) {
  await page.evaluate(() => new Promise<void>((granted) => {
    void navigator.locks.request('folio-home-knowledge-writes', () => new Promise<void>((release) => {
      window.addEventListener('unlock-knowledge', () => release(), { once: true });
      granted();
    }));
  }));
  return () => page.evaluate(() => window.dispatchEvent(new Event('unlock-knowledge')));
}

async function openNotes(page: Page) {
  await runPaletteAction(page, 'Open Markdown Research Notes');
  await expect(noteInput(page)).toBeVisible();
}

async function expectNotes(page: Page, phrases: string[]) {
  await expect.poll(async () => {
    const texts = await getNotes(page);
    return [texts.length, ...phrases.map((phrase) => texts.filter((note) => note.includes(phrase)).length)];
  }).toEqual([phrases.length, ...phrases.map(() => 1)]);
}

for (const fallback of [false, true]) {
  const mode = fallback ? 'IndexedDB alone' : 'Web Locks';

  test(`overlapping Knowledge captures from two windows keep every confirmed note with ${mode}`, async ({ page, pageErrors }) => {
    const pages = await tabs(page, pageErrors, fallback);
    await Promise.all(pages.map(openNotes));
    const saved: string[] = [];
    for (let i = 0; i < 3; i++) {
      const batch = [`First observation ${i}.`, `Second observation ${i}.`];
      await Promise.all(pages.map((p, idx) => noteInput(p).fill(batch[idx])));
      await Promise.all(pages.map((p) => submit(p).evaluate((button: HTMLButtonElement) => button.click())));
      await Promise.all(pages.map((p) => expect(noteInput(p)).toHaveValue('')));
      saved.push(...batch);
      await expectNotes(page, saved);
    }
    await page.reload();
    await expectNotes(page, saved);
    await pages[1].close();
    expect(pageErrors).toEqual([]);
  });

  test(`Alt+N credits both notes and updates open Home charts in both windows with ${mode}`, async ({ page, pageErrors }) => {
    const pages = await tabs(page, pageErrors, fallback);
    const entries = ['Compare long-run measures.', 'Evaluate scope conditions.'];
    // Each editor opens against the latest scratchpad, then keeps its own selection.
    for (const [i, p] of pages.entries()) {
      await p.locator('[data-lib-charts]').first().click();
      await expect(p.locator('[data-library-weekly-activity]')).toBeVisible();
      await p.keyboard.press('Alt+n');
      await p.locator('#qcm-editor').fill(entries[i]);
      await expect(p.locator('#qcm-wc')).toContainText('Saved locally');
    }
    await Promise.all(pages.map((p) => p.locator('#qcm-to-obsidian').evaluate((button: HTMLButtonElement) => button.click())));
    for (const p of pages) {
      await expect(p.locator('#qcm-editor')).toHaveCount(0);
      await expectNotes(p, entries);
      await expect.poll(() => getPoints(p)).toBe(4);
      await expect(p.getByRole('img', { name: '4 activity points in the last 7 days' })).toHaveCount(1);
      await expect(p.getByRole('img', { name: /4 activity points from/ })).toHaveCount(1);
    }
    await pages[1].close();
    expect(pageErrors).toEqual([]);
  });

  test(`two project drafts sent to Notes together both survive reload with ${mode}`, async ({ page, pageErrors }) => {
    const pages = await tabs(page, pageErrors, fallback);
    const drafts = ['Project about measurement.', 'Project about replication.'];
    for (const [i, p] of pages.entries()) {
      await runPaletteAction(p, 'Research Studio · Project draft');
      await p.locator('[data-new-project]').click();
      const form = p.locator('#rs-editor form');
      await form.getByLabel('Project name').fill(`Project ${i + 1}`);
      await form.locator('[type=submit]').click();
      await expect(form).toHaveCount(0);
      await p.locator('[data-section-nav=writing]').click();
      await p.getByLabel('Project draft').fill(drafts[i]);
      await expect(p.locator('[data-rw-save]')).toHaveText('Saved locally');
    }
    await expect(page.getByLabel('Project draft')).toHaveValue(drafts[0]);
    await Promise.all(pages.map((p) => p.locator('[data-rw-note]').evaluate((button: HTMLButtonElement) => button.click())));
    await Promise.all(pages.map((p) => expect(noteInput(p)).toBeVisible()));
    await expectNotes(page, drafts);
    await page.reload();
    await expectNotes(page, drafts);
    await pages[1].close();
    expect(pageErrors).toEqual([]);
  });
}

test('Knowledge redraws keep a failed draft and destination, then preserve edits made during a save', async ({ page, pageErrors }) => {
  const pages = await tabs(page, pageErrors);
  const other = pages[1];
  await Promise.all(pages.map(openNotes));
  const kind = page.locator('#fks-quick-kind');
  const card = 'Stable retrieval :: Expanding intervals';
  await kind.selectOption('anki_card');
  await noteInput(page).fill(card);
  await blockWrites(page);
  await submit(page).click();
  await expect(page.locator('#status-toast')).toContainText('could not save');
  await expect(submit(page)).toBeEnabled();
  await noteInput(other).fill('Unrelated note.');
  await submit(other).click();
  await expect(page.locator('[data-fks-suite=obsidian]')).toContainText('1 notes');
  await expect(noteInput(page)).toHaveValue(card);
  await expect(kind).toHaveValue('anki_card');

  await allow(page);
  const release = await holdKnowledgeWrite(page);
  await submit(page).click();
  await expect(submit(page)).toBeDisabled();
  await noteInput(page).fill('My later note.');
  await kind.selectOption('fleeting_note');
  await release();
  await expect(submit(page)).toBeEnabled();
  await expect(noteInput(page)).toHaveValue('My later note.');
  await expect(kind).toHaveValue('fleeting_note');
  await submit(page).click();
  await expectNotes(page, ['Unrelated note.', 'My later note.']);
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).anki.cards.map((c: { front: string }) => c.front), knowledge))
    .toEqual(['Stable retrieval']);
  await other.close();
  expect(pageErrors).toEqual([]);
});

test('a focused board drawer remains connected after a capture in another window', async ({ page, pageErrors }) => {
  const [board, other] = await tabs(page, pageErrors);
  await runPaletteAction(board, 'Notion');
  await board.locator('#fks-quick-kind').selectOption('kanban_task');
  await noteInput(board).fill('Check the board row');
  await submit(board).click();
  await board.locator('[data-db-peek]').first().click();
  const description = board.locator('#not-peek-md');
  await description.fill('Preserve this board edit.');
  await other.keyboard.press('Alt+n');
  await other.locator('#qcm-editor').fill('Capture from another tab.');
  await other.locator('#qcm-to-obsidian').click();
  await expectNotes(board, ['Capture from another tab.']);
  await expect(description).toHaveValue('Preserve this board edit.');
  await description.blur();
  await expect.poll(() => board.evaluate((key) => {
    const dbs = JSON.parse(localStorage.getItem(key)!).notion.databases;
    return dbs.flatMap((db: { rows: Array<{ notesMd: string }> }) => db.rows.map((row) => row.notesMd));
  }, knowledge)).toContain('Preserve this board edit.');
  await expectNotes(board, ['Capture from another tab.']);
  await other.close();
  expect(pageErrors).toEqual([]);
});

for (const source of ['Markdown import', 'new Zettel'] as const) {
  test(`a focused note keeps a remote ${source} through body autosave, Split and reload`, async ({ page, pageErrors }) => {
    const [mine, other] = await tabs(page, pageErrors);
    await mine.keyboard.press('Alt+n');
    await mine.locator('#qcm-editor').fill('First draft for review.');
    await mine.locator('#qcm-to-obsidian').click();
    await expect(mine.locator('#qcm-editor')).toHaveCount(0);
    await Promise.all([openNotes(mine), openNotes(other)]);
    const editor = mine.locator('#obs-md-textarea');
    await expect(editor).toHaveValue(/First draft for review/);
    await editor.focus();
    if (source === 'Markdown import') {
      const choosing = other.waitForEvent('filechooser');
      await other.locator('#obs-import-bundle').click();
      await (await choosing).setFiles({
        name: 'Field-notes.md', mimeType: 'text/markdown', buffer: Buffer.from('# Separate finding\n\nPreserve this field observation.'),
      });
      await expect(other.locator('#status-toast')).toContainText('Imported 1 Markdown note');
      await expectNotes(mine, ['First draft for review.', 'Preserve this field observation.']);
    } else {
      await other.locator('#obs-new-zettel').click();
      await expect.poll(() => getNotes(mine)).toHaveLength(2);
    }
    const remote = (await getNotes(mine))[0];
    await expect(editor).toHaveValue(/First draft for review/);
    await editor.fill('Revised local draft.');
    await expect.poll(() => getNotes(mine)).toEqual([remote, 'Revised local draft.']);
    await mine.locator('[data-obs-mode=split]').click();
    const selection = () => mine.evaluate((key) => {
      const vault = JSON.parse(localStorage.getItem(key)!).obsidian;
      return [vault.workspaceMode, vault.notes.findIndex((n: { id: string }) => n.id === vault.activeNoteId)];
    }, knowledge);
    await expect.poll(selection).toEqual(['split', 1]);
    await expect(editor).toHaveValue('Revised local draft.');
    await mine.reload();
    expect(await getNotes(mine)).toEqual([remote, 'Revised local draft.']);
    await other.close();
    expect(pageErrors).toEqual([]);
  });
}

test('a rejected Markdown import or board deletion stays out of unrelated saves', async ({ page, pageErrors }) => {
  await boot(page);
  await openNotes(page);
  await noteInput(page).fill('An earlier finding.');
  await submit(page).click();
  await expectNotes(page, ['An earlier finding.']);
  const status = page.locator('#status-toast');
  const importFile = async () => {
    const choosing = page.waitForEvent('filechooser');
    await page.locator('#obs-import-bundle').click();
    await (await choosing).setFiles({
      name: 'Trial.md', mimeType: 'text/markdown', buffer: Buffer.from('An independent observation.'),
    });
  };
  await blockWrites(page);
  await importFile();
  await expect(status).toContainText('Note not saved');
  await allow(page);
  await page.locator('[data-obs-mode=split]').click();
  await expectNotes(page, ['An earlier finding.']);
  await importFile();
  await expect(status).toContainText('Imported 1 Markdown note');
  await page.locator('[data-fks-suite=notion]').click();
  await page.locator('#fks-quick-kind').selectOption('kanban_task');
  await noteInput(page).fill('Check this coding category.');
  await submit(page).click();
  const remove = page.locator('[data-db-del-row]').first();
  await expect(remove).toBeVisible();
  await blockWrites(page);
  await remove.click();
  await expect(status).toContainText('Row not deleted');
  await allow(page);
  await page.locator('[data-not-select-db]').nth(1).click();
  await page.reload();
  await expectNotes(page, ['An earlier finding.', 'An independent observation.']);
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).notion.databases[0].rows[0].cells.title, knowledge))
    .toEqual('Check this coding category.');
  expect(pageErrors).toEqual([]);
});

test('typing in an open Markdown note survives a competing capture, failed edit and retry', async ({ page, pageErrors }) => {
  const [mine, other] = await tabs(page, pageErrors);
  await Promise.all([openNotes(mine), openNotes(other)]);
  await noteInput(mine).fill('Initial text.');
  await submit(mine).click();
  const text = mine.locator('#obs-md-textarea');
  await expect(text).toHaveValue(/Initial text/);
  await noteInput(other).fill('Inserted elsewhere.');
  await text.focus();
  const release = await holdKnowledgeWrite(mine);
  await submit(other).click();
  await expect(submit(other)).toBeDisabled();
  await text.fill('First edit.');
  await text.fill('Latest edit.');
  await release();
  await expectNotes(mine, ['Latest edit.', 'Inserted elsewhere.']);
  await expect(text).toHaveValue('Latest edit.');
  await blockWrites(mine);
  await text.fill('Revision to retry.');
  const recovery = mine.locator('#fks-note-recovery');
  await expect(recovery).toContainText('Note not saved');
  await noteInput(other).fill('A third note.');
  await submit(other).click();
  await expectNotes(mine, ['Latest edit.', 'Inserted elsewhere.', 'A third note.']);
  await text.blur();
  await recovery.locator('summary').click();
  await expect(recovery.locator('textarea')).toHaveValue('Revision to retry.');
  await allow(mine);
  await recovery.getByRole('button', { name: 'Retry save' }).click();
  await expect(recovery).toBeHidden();
  await expectNotes(other, ['Revision to retry.', 'Inserted elsewhere.', 'A third note.']);
  await other.close();
  expect(pageErrors).toEqual([]);
});

test('competing edits to the same Markdown note offer to recover a separate copy', async ({ page, pageErrors }) => {
  const pages = await tabs(page, pageErrors);
  await Promise.all(pages.map(openNotes));
  await noteInput(page).fill('Initial text.');
  await submit(page).click();
  const drafts = ['First perspective.', 'Other perspective.'];
  const editors = pages.map((p) => p.locator('#obs-md-textarea'));
  await Promise.all(editors.map((editor) => expect(editor).toHaveValue(/Initial text/)));
  const release = await holdKnowledgeWrite(page);
  await Promise.all(editors.map((editor, i) => editor.fill(drafts[i])));
  await release();
  const recovery = pages.map((p) => p.locator('#fks-note-recovery'));
  await expect.poll(async () => (await Promise.all(recovery.map((panel) => panel.isVisible()))).filter(Boolean).length).toBe(1);
  const losing = await recovery[0].isVisible() ? 0 : 1;
  await expect(recovery[losing]).toContainText('This note changed elsewhere');
  await expectNotes(page, [drafts[1 - losing]]);
  await recovery[losing].getByRole('button', { name: 'Save as a new note' }).click();
  await expectNotes(page, drafts);
  await pages[1].close();
  expect(pageErrors).toEqual([]);
});

test('evidence flashcards and notes share the same writer as the quick capture bar', async ({ page, pageErrors }) => {
  const [studio, notes] = await tabs(page, pageErrors);
  await openNotes(notes);
  await clickToolbarButton(studio, '#sp-btn-research');
  await studio.locator('[data-section-nav=evidence]').click();
  await studio.locator('[data-add-evidence]').click();
  const form = studio.locator('#rs-editor form');
  await form.locator('[type=search]').fill('smart notes');
  await form.locator('[name=paper]').selectOption({ index: 1 });
  await form.locator('[name=text]').fill('Connect sources across cases.');
  await form.locator('[name=stance]').selectOption('method');
  await form.locator('[type=submit]').click();
  await expect(form).toHaveCount(0);
  await noteInput(notes).fill('While making the card.');
  await Promise.all([studio.locator('[data-act=card]').click(), submit(notes).click()]);
  await expect(studio.locator('#status-toast')).toContainText('Created a flashcard');
  await expectNotes(notes, ['While making the card.']);
  await noteInput(notes).fill('While sending evidence.');
  await Promise.all([studio.locator('[data-to-note]').click(), submit(notes).click()]);
  await expectNotes(notes, ['While making the card.', 'While sending evidence.', 'Connect sources across cases.']);
  expect(await studio.evaluate((key) => JSON.parse(localStorage.getItem(key)!).anki.cards.length, knowledge)).toBe(1);
  await notes.close();
  expect(pageErrors).toEqual([]);
});

for (const change of ['delete', 'edit', 'retain', 'retry insert'] as const) {
  test(`Quick Capture checks the original database after ${change} and a switch of boards`, async ({ page, pageErrors }) => {
    const [mine, board] = await tabs(page, pageErrors);
    await runPaletteAction(board, 'Notion');
    await board.locator('[data-not-view=table]').click();
    const line = 'Check the institutional sample';
    const home = 'folio_home_hub_v10';
    // Opening the board earns its own point. Measure the task separately.
    await expect.poll(() => getPoints(mine)).toBe(1);
    const baseline = await getPoints(mine);
    const activity = async () => await getPoints(mine) - baseline;
    const snapshot = () => mine.evaluate(({ home, knowledge }) => {
      const todos = JSON.parse(localStorage.getItem(home) ?? '{}').todos ?? [];
      const notion = JSON.parse(localStorage.getItem(knowledge)!).notion;
      return {
        tasks: todos.map((t: { id: string; quickCaptureBoardPending?: boolean }) => ({ id: t.id, pending: !!t.quickCaptureBoardPending })),
        rows: notion.databases.flatMap((db: { id: string; rows: Array<{ id: string; cells: { title: string } }> }) =>
          db.rows.map((row) => ({ id: row.id, title: row.cells.title, db: db.id }))),
        active: notion.activeDbId,
      };
    }, { home, knowledge });
    const original = (await snapshot()).active;
    await mine.keyboard.press('Alt+n');
    await mine.locator('#qcm-editor').fill(line);
    await expect(mine.locator('#qcm-wc')).toContainText('Saved locally');
    if (change === 'retry insert') {
      await blockWrites(mine);
    } else {
      await mine.evaluate((key) => {
        const original = Storage.prototype.setItem;
        let writes = 0;
        Storage.prototype.setItem = function (k, v) {
          if (k === key && ++writes === 2) {
            Storage.prototype.setItem = original;
            throw new DOMException('Home acknowledgement rejected', 'QuotaExceededError');
          }
          original.call(this, k, v);
        };
      }, home);
    }
    const send = mine.locator('#qcm-to-todo');
    await send.click();
    await expect(send).toHaveText(change === 'retry insert' ? 'Retry board copy' : 'Retry confirmation');
    const pending = await snapshot();
    expect(pending.tasks).toEqual([{ id: expect.any(String), pending: true }]);
    const id = pending.tasks[0].id;
    const row = { id, title: line, db: original };
    expect(pending.rows).toEqual(change === 'retry insert' ? [] : [row]);
    expect(await activity()).toBe(0);
    if (change === 'delete') {
      await board.locator('[data-db-del-row]').first().click();
      await expect.poll(async () => (await snapshot()).rows).toHaveLength(0);
    } else if (change === 'edit') {
      const title = board.locator('input[data-db-cell$="::title"]').first();
      await title.fill('An edited row');
      await title.blur();
      await expect.poll(async () => (await snapshot()).rows).toEqual([{ ...row, title: 'An edited row' }]);
    } else if (change === 'retry insert') {
      await allow(mine);
    }
    await board.locator('[data-not-select-db]').nth(1).click();
    await expect.poll(async () => (await snapshot()).active).not.toBe(original);
    await send.click();
    const conflict = change === 'delete' || change === 'edit';
    await expect(mine.locator('#qcm-result')).toContainText(conflict ? 'changed or was removed' : 'Added to Home and the board');
    await mine.reload();
    if (conflict) {
      // The durable receipt must still disallow recreation after the dialog and
      // its in-memory retry action have both been lost.
      await expect(mine.locator('.qiqqa-statusbar')).toBeVisible();
      await mine.keyboard.press('Alt+n');
      await expect(mine.locator('#qcm-editor')).toHaveValue(line);
      await send.click();
      await expect(mine.locator('#qcm-result')).toContainText('changed or was removed');
    }
    const after = await snapshot();
    expect(after.tasks).toEqual([{ id, pending: conflict }]);
    expect(after.rows).toEqual(change === 'delete' ? [] : [{ ...row, title: change === 'edit' ? 'An edited row' : line }]);
    expect(await activity()).toBe(conflict ? 0 : 1);
    await board.close();
    expect(pageErrors).toEqual([]);
  });
}

const syncedTitles = (page: Page) => page.evaluate((key) => {
  const dbs = JSON.parse(localStorage.getItem(key)!).notion.databases;
  return dbs.find((db: { id: string }) => db.id === 'db-research-todos')
    .rows.map((row: { cells: { title: string } }) => row.cells.title);
}, knowledge);

test('Home retries a missing transfer by task id after Quick Capture closes, crediting it just once', async ({ page, pageErrors }) => {
  await boot(page);
  const line = 'Revisit the coding decision';
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-editor').fill(line);
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  await blockWrites(page);
  await page.locator('#qcm-to-todo').click();
  await expect(page.locator('#qcm-to-todo')).toHaveText('Retry board copy');
  await page.locator('#qcm-done').click();
  await allow(page);
  await page.reload();
  const retry = page.locator('[data-transfer-action=retry]');
  await expect(retry).toBeVisible();
  expectAccessible(await audit(page), 'A pending Home task');
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect.poll(() => getPoints(page)).toEqual(1);
  await page.reload();
  await expect(page.locator('[data-hub-card=todos]')).toContainText(line);
  const ids = await page.evaluate((key) => {
    const rows = JSON.parse(localStorage.getItem(key)!).notion.databases.flatMap((db: { rows: unknown[] }) => db.rows);
    const todos = JSON.parse(localStorage.getItem('folio_home_hub_v10')!).todos;
    return [rows.map((r: { id: string }) => r.id), todos.map((t: { id: string }) => t.id)];
  }, knowledge);
  expect(ids[0]).toHaveLength(1);
  expect(ids[0]).toEqual(ids[1]);
  expect(pageErrors).toEqual([]);
});

test('Home only prevents automatic creation, then explicitly resumes a missing Research To-Dos row', async ({ page, pageErrors }) => {
  await boot(page);
  const line = 'Assess study quality';
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-editor').fill(line);
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  await blockWrites(page);
  await page.locator('#qcm-to-todo').click();
  await expect(page.locator('#qcm-to-todo')).toHaveText('Retry board copy');
  await page.locator('#qcm-keep-home').click();
  await expect(page.locator('#qcm-result')).toContainText('Kept on Home only');
  await page.locator('#qcm-done').click();
  await allow(page);
  const resume = page.locator('[data-transfer-action=resume]');
  await expect(resume).toBeVisible();
  await resume.click();
  await expect(page.locator('#status-toast')).toContainText('Turn on Research To-Dos sync');
  await page.locator('#sp-todo-sync-on').click();
  await expect(page.locator('#sp-todo-sync-now')).toBeVisible();
  await page.locator('#sp-todo-sync-now').click();
  expect(await syncedTitles(page)).toEqual([]);
  await resume.click();
  const dialog = page.locator('#home-resume-task');
  await expect(dialog).toContainText('Create board row and resume');
  expectAccessible(await audit(page), 'Initial Home-only task sync');
  await dialog.locator('[data-stay-local]').click();
  await page.reload();
  await expect(resume).toBeVisible();
  expect(await syncedTitles(page)).toEqual([]);
  await resume.click();
  await dialog.locator('[data-accept-sync]').click();
  await expect(resume).toHaveCount(0);
  await expect.poll(() => syncedTitles(page)).toEqual([line]);
  await page.reload();
  await expect(page.locator('[data-hub-card=todos]')).toContainText(line);
  expect(await syncedTitles(page)).toEqual([line]);
  expect(pageErrors).toEqual([]);
});

test('resuming Home sync checks an edited row again and only uses values explicitly reviewed', async ({ page, pageErrors }) => {
  const [mine, board] = await tabs(page, pageErrors);
  await board.locator('#sp-todo-sync-on').click();
  await board.locator('#sp-todo-board').click();
  await board.locator('[data-not-view=table]').click();
  await mine.keyboard.press('Alt+n');
  const original = 'Specify the causal mechanism';
  await mine.locator('#qcm-editor').fill(original);
  await expect(mine.locator('#qcm-wc')).toContainText('Saved locally');
  await mine.evaluate((text) => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'folio_home_hub_v10' && JSON.parse(value).todos.some(
        (t: { text: string; quickCaptureBoardPending?: true }) => t.text === text && !t.quickCaptureBoardPending)) {
        Storage.prototype.setItem = write;
        throw new DOMException('Confirmation rejected', 'QuotaExceededError');
      }
      write.call(this, key, value);
    };
  }, original);
  await mine.locator('#qcm-to-todo').click();
  await expect(mine.locator('#qcm-to-todo')).toHaveText('Retry confirmation');
  await mine.locator('#qcm-done').click();
  const edit = async (title: string) => {
    const field = board.locator('input[data-db-cell$="::title"]').first();
    await field.fill(title);
    await field.blur();
    await expect.poll(() => syncedTitles(mine)).toEqual([title]);
  };
  await edit('First edit on the board');
  await mine.locator('[data-transfer-action=keep]').click();
  const resume = mine.locator('[data-transfer-action=resume]');
  await expect(resume).toBeVisible();
  await mine.locator('#sp-todo-sync-now').click();
  await resume.click();
  const dialog = mine.locator('#home-resume-task');
  await expect(dialog).toContainText(original);
  await expect(dialog).toContainText('First edit on the board');
  expectAccessible(await audit(mine), 'Resuming an edited Research To-Dos row');
  await edit('Last edit on the board');
  await dialog.locator('[data-accept-sync]').click();
  await expect(mine.locator('#status-toast')).toContainText('Review the latest values');
  await expect(resume).toBeVisible();
  expect(await syncedTitles(mine)).toEqual(['Last edit on the board']);
  await resume.click();
  await expect(dialog).toContainText('Last edit on the board');
  await dialog.locator('[data-accept-sync]').click();
  await expect(resume).toHaveCount(0);
  await mine.reload();
  await expect(mine.locator('[data-hub-card=todos]')).toContainText('Last edit on the board');
  expect(await syncedTitles(mine)).toEqual(['Last edit on the board']);
  await board.close();
  expect(pageErrors).toEqual([]);
});

test('retry a denied activity credit without duplicating the saved note', async ({ page, pageErrors }) => {
  await boot(page);
  const entry = 'Check the comparison group.';
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-editor').fill(entry);
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  await blockWrites(page, productivity);
  const send = page.locator('#qcm-to-obsidian');
  const retry = page.locator('[data-retry-credit=note]');
  for (let i = 0; i < 2; i++) {
    await (i ? retry : send).click();
    await expect(page.locator('#qcm-result')).toContainText('Note saved. Activity could not be recorded.');
    await expect(retry).toHaveText('Retry activity only');
    await expect(send).toBeDisabled();
    await expectNotes(page, [entry]);
    expect(await getPoints(page)).toBe(0);
  }
  await page.locator('#qcm-insert-cite').selectOption({ index: 1 });
  await expect(send).toHaveText('Send to Obsidian vault');
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  expectAccessible(await audit(page), 'Quick Capture credit retry');
  const draft = await page.locator('#qcm-editor').inputValue();
  await page.locator('#qcm-done').click();
  await page.keyboard.press('Alt+n');
  await allow(page);
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(page.locator('#qcm-editor')).toHaveValue(draft);
  await expect(page.locator('#qcm-result')).toHaveText('Activity recorded for the saved note.');
  await page.locator('#qcm-done').click();
  await expectNotes(page, [entry]);
  expect(await getPoints(page)).toBe(2);
  await expect(page.getByRole('img', { name: /2 activity points from/ })).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

for (const denied of [false, true]) {
  test(`Pin and redraw preserve a ${denied ? 'failed' : 'pending'} Markdown body and its next keystroke`, async ({ page, pageErrors }) => {
    await boot(page);
    await openNotes(page);
    await noteInput(page).fill('Original body');
    await submit(page).click();
    const body = page.locator('#obs-md-textarea');
    const recovery = page.locator('#fks-note-recovery');
    await expect(body).toHaveValue(/Original body/);
    const release = denied ? undefined : await holdKnowledgeWrite(page);
    if (denied) await blockWrites(page);
    await body.fill('Replacement body');
    if (denied) await expect(recovery).toContainText('Note not saved');
    await page.locator('#obs-note-pin').click();
    if (denied) await expect(page.locator('#status-toast')).toContainText('Pin change not saved');
    // Force another complete render before either destination can save.
    await page.locator('[data-obs-mode=split]').click();
    await expect(body).toHaveValue('Replacement body');
    await expect(page.locator('#obs-live-preview')).toContainText('Replacement body');
    if (denied) {
      await expect(recovery.locator('textarea')).toHaveValue('Replacement body');
      await allow(page);
    } else {
      await release!();
      await expect(page.locator('#obs-note-pin')).toContainText('Pinned');
      await expect.poll(() => getNotes(page)).toEqual(['Replacement body']);
    }
    await body.press('Control+End');
    await body.press('!');
    await expect.poll(() => getNotes(page)).toEqual(['Replacement body!']);
    await expect(recovery).toBeHidden();
    await page.reload();
    await expect.poll(() => getNotes(page)).toEqual(['Replacement body!']);
    expect(pageErrors).toEqual([]);
  });
}

for (const field of ['memo', 'title'] as const) {
  test(`competing board ${field} edits compare the displayed value and review a third version before resolving`, async ({ page, pageErrors }) => {
    const [first, second] = await tabs(page, pageErrors);
    await runPaletteAction(first, 'Notion');
    await first.locator('#fks-quick-kind').selectOption('kanban_task');
    await noteInput(first).fill('An opening task');
    await submit(first).click();
    await first.locator('[data-db-peek]').first().click();
    await runPaletteAction(second, 'Notion');
    const selector = field === 'title' ? '#not-peek-title' : '#not-peek-md';
    const a = first.locator(selector);
    const b = second.locator(selector);
    const reading = (tab: Page) => tab.evaluate(({ key, field }) => {
      const row = JSON.parse(localStorage.getItem(key)!).notion.databases.flatMap((d: { rows: unknown[] }) => d.rows)[0];
      return field === 'title' ? row.cells.title : row.notesMd;
    }, { key: knowledge, field });
    await expect(a).toBeVisible();
    await expect(b).toBeVisible();
    await a.fill('My original draft');
    await b.fill('Their version');
    await b.blur();
    await expect.poll(() => reading(first)).toBe('Their version');
    await a.blur();
    const panel = first.locator('#fks-field-recovery');
    await expect(panel).toContainText('This field changed elsewhere');
    await expect(panel.locator('[data-field-draft]')).toHaveValue('My original draft');
    await expect(panel.locator('[data-field-saved]')).toHaveValue('Their version');
    expectAccessible(await audit(first), 'Comparing two versions of a board field');
    expect(await reading(second)).toBe('Their version');
    await b.fill('Third version');
    await b.blur();
    await expect.poll(() => reading(first)).toBe('Third version');
    await panel.locator('[data-field-choice=mine]').click();
    await expect(panel.locator('[data-field-saved]')).toHaveValue('Third version');
    expect(await reading(second)).toBe('Third version');
    await panel.locator('[data-field-choice=both]').click();
    const combined = field === 'title' ? 'Third version · My original draft' : 'Third version\n\nMy original draft';
    await expect.poll(() => reading(second)).toBe(combined);
    await expect(panel).toBeHidden();
    await first.reload();
    expect(await reading(first)).toBe(combined);
    await second.close();
    expect(pageErrors).toEqual([]);
  });
}

test('a note title compares the displayed value and preserves the other editor’s body', async ({ page, pageErrors }) => {
  const [first, second] = await tabs(page, pageErrors);
  await Promise.all([openNotes(first), openNotes(second)]);
  await noteInput(first).fill('A shared note');
  await submit(first).click();
  const mine = first.locator('#obs-note-title');
  const other = second.locator('#obs-note-title');
  const savedTitle = () => first.evaluate((key) => JSON.parse(localStorage.getItem(key)!).obsidian.notes[0].title, knowledge);
  await mine.fill('My proposed title');
  await second.locator('#obs-md-textarea').fill('A new version of the body');
  await expect.poll(() => getNotes(first)).toEqual(['A new version of the body']);
  await other.fill('Their title');
  await other.blur();
  await expect.poll(savedTitle).toBe('Their title');
  await mine.blur();
  const panel = first.locator('#fks-field-recovery');
  await expect(panel).toContainText('Note title');
  await expect(panel.locator('[data-field-draft]')).toHaveValue('My proposed title');
  await expect(panel.locator('[data-field-saved]')).toHaveValue('Their title');
  await panel.locator('[data-field-choice=mine]').click();
  await expect.poll(savedTitle).toBe('My proposed title');
  await expect.poll(() => getNotes(second)).toEqual(['A new version of the body']);
  await second.close();
  expect(pageErrors).toEqual([]);
});

test('board memo quota failure preserves the draft through redraw and retry', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Notion');
  await page.locator('#fks-quick-kind').selectOption('kanban_task');
  await noteInput(page).fill('Keep my memo');
  await submit(page).click();
  await page.locator('[data-db-peek]').first().click();
  const memo = page.locator('#not-peek-md');
  const recovery = page.locator('#fks-field-recovery');
  // Open the drawer successfully before simulating a failed edit.
  await expect(memo).toBeVisible();
  await blockWrites(page);
  await memo.fill('An unsaved memo');
  await memo.blur();
  await expect(recovery).toContainText('Edit not saved');
  await allow(page);
  await page.locator('[data-fks-suite=notion]').click();
  await expect(memo).toHaveValue('An unsaved memo');
  await expect(recovery.locator('[data-field-draft]')).toHaveValue('An unsaved memo');
  const stored = () => page.evaluate((key) => localStorage.getItem(key), knowledge);
  expect(await stored()).not.toContain('An unsaved memo');
  await recovery.locator('[data-field-choice=retry]').click();
  await expect.poll(stored).toContain('An unsaved memo');
  await expect(recovery).toBeHidden();
  expect(pageErrors).toEqual([]);
});

test('a drawer checklist retains rejected additions and never leaks a failed toggle or deletion', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Notion');
  await page.locator('#fks-quick-kind').selectOption('kanban_task');
  await noteInput(page).fill('Prepare a revision');
  await submit(page).click();
  await page.locator('[data-db-peek]').first().click();
  const steps = () => page.evaluate((key) => {
    const dbs = JSON.parse(localStorage.getItem(key)!).notion.databases;
    return dbs.flatMap((db: { rows: unknown[] }) => db.rows)[0].checklist;
  }, knowledge);
  const input = page.locator('#not-peek-new-chk');
  const add = page.locator('#not-peek-add-chk');
  const status = page.locator('#status-toast');
  const checkbox = page.locator('[data-peek-chk]');
  const remove = page.locator('[data-peek-del-chk]');
  const step = 'Review inclusion criteria';
  await expect(input).toBeVisible();
  await blockWrites(page);
  await input.fill(step);
  await add.click();
  await expect(status).toContainText('Checklist not saved');
  await expect(input).toHaveValue(step);
  await allow(page);
  await page.locator('[data-fks-suite=notion]').click();
  await expect(input).toHaveValue(step);
  expect(await steps()).toHaveLength(0);
  await add.click();
  await expect(checkbox).toHaveCount(1);
  await expect(input).toHaveValue('');
  expectAccessible(await audit(page), 'A populated drawer checklist');
  await blockWrites(page);
  await checkbox.click();
  await expect(checkbox).not.toBeChecked();
  await remove.click();
  await expect(remove).toBeEnabled();
  await expect(status).toContainText('Checklist not saved');
  await allow(page);
  await page.locator('[data-fks-suite=notion]').click();
  expect(await steps()).toEqual([expect.objectContaining({ text: step, done: false })]);
  await checkbox.click();
  await expect.poll(steps).toEqual([expect.objectContaining({ text: step, done: true })]);
  await remove.click();
  await expect(checkbox).toHaveCount(0);
  await page.reload();
  expect(await steps()).toHaveLength(0);
  expect(pageErrors).toEqual([]);
});

test('live callout promotion reaches Anki immediately and only publishes a confirmed card', async ({ page, pageErrors }) => {
  await boot(page);
  await openNotes(page);
  await noteInput(page).fill('Original');
  await submit(page).click();
  const text = '> [!claim] New interpretation\n> Repeated retrieval improves recall across intervals.';
  await page.locator('#obs-md-textarea').fill(text);
  const promote = page.locator('#obs-live-preview [data-fks-promote-anki]');
  const cards = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).anki.cards.length, knowledge);
  await expect.poll(() => getNotes(page)).toEqual([text]);
  await blockWrites(page);
  await promote.click();
  await expect(page.locator('#status-toast')).toContainText('Flashcard not saved');
  expect(await cards()).toBe(0);
  await allow(page);
  await promote.click();
  await expect(page.locator('#status-toast')).toContainText('Promoted callout to Anki');
  expect(await cards()).toBe(1);
  await page.reload();
  expect(await cards()).toBe(1);
  expect(pageErrors).toEqual([]);
});

test('Home Clip to Note preserves the displayed quote when saving fails', async ({ page, pageErrors }) => {
  await boot(page);
  await blockWrites(page);
  await page.locator('#sp-q-clip').click();
  await expect(page.locator('#status-toast')).toContainText('Quote not saved');
  expect(await getNotes(page)).toHaveLength(0);
  await allow(page);
  await page.locator('#sp-q-clip').click();
  await expect(page.locator('#status-toast')).toContainText('Added the quote');
  const notes = await getNotes(page);
  expect(notes).toHaveLength(1);
  expect(notes[0].match(/> — /g)).toHaveLength(1);
  await page.reload();
  expect(await getNotes(page)).toEqual(notes);
  expect(pageErrors).toEqual([]);
});

for (const target of ['vault', 'notion', 'anki'] as const) {
  test(`Clipboard Stack keeps ${target} transfers retryable until the destination saves`, async ({ page, pageErrors }) => {
    await boot(page);
    const clip = 'Compare the intervention and control samples.';
    const accepted = await page.evaluate((text) => {
      const event = new CustomEvent('folio:clip', { cancelable: true,
        detail: { text, contentType: 'quote', sourceDocId: 'doc-fsrs', page: 3 } });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }, clip);
    expect(accepted).toBe(true);
    await page.keyboard.press('Control+Alt+v');
    await page.locator('#cs-sel-all').click();
    const button = page.locator(`.cs-pane [data-target=${target}]`);
    const status = page.locator('#status-toast');
    const counts = () => page.evaluate((key) => {
      const suite = JSON.parse(localStorage.getItem(key) ?? '{}');
      const rows = suite.notion?.databases.flatMap((d: { rows: unknown[] }) => d.rows) ?? [];
      return [suite.obsidian?.notes.length ?? 0, rows.length, suite.anki?.cards.length ?? 0];
    }, knowledge);
    await blockWrites(page);
    await button.click();
    if (target === 'notion') {
      await page.locator('#cs-n-title').fill('Research clips');
      await page.locator('#cs-n-go').click();
      await expect(page.locator('#cs-n-result')).toContainText('Memo not saved');
      await expect(page.locator('#cs-n-title')).toHaveValue('Research clips');
      expectAccessible(await audit(page), 'Retrying a Clipboard Stack memo');
    }
    await expect(status).toContainText(/(Memo|Note|Flashcards) not saved/);
    expect(await counts()).toEqual([0, 0, 0]);
    await expect(page.locator('.cs-pane .cs-card')).toHaveCount(1);
    await allow(page);
    if (target === 'notion') await page.locator('#cs-n-go').click();
    else await button.click();
    const expected = ['vault', 'notion', 'anki'].map((kind) => Number(kind === target));
    await expect.poll(counts).toEqual(expected);
    await page.reload();
    expect(await counts()).toEqual(expected);
    expect(pageErrors).toEqual([]);
  });
}

test('a failed or pending equation clip leaves the latest LaTeX editable', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-open]').first().click();
  await expect(page.locator('[data-pdf-text-layer="1"] span').first()).toBeVisible({ timeout: 15000 });
  await clickToolbarButton(page, '#pr-tool-cam');
  const sheet = (await page.locator('#pr-stage [data-page-sheet="1"]').boundingBox())!;
  await page.mouse.move(sheet.x + sheet.width * 0.1, sheet.y + sheet.height * 0.12);
  await page.mouse.down();
  await page.mouse.move(sheet.x + sheet.width * 0.6, sheet.y + sheet.height * 0.2, { steps: 6 });
  await page.mouse.up();
  await page.locator('#cam-equation').click();
  const editor = page.locator('#eq-latex');
  const send = page.locator('#eq-clip-note');
  const source = page.locator('#eq-source');
  await editor.fill('x^2 + 12');
  await blockWrites(page);
  await send.click();
  await expect(source).toContainText('Equation not saved');
  await expect(editor).toHaveValue('x^2 + 12');
  expect(await getNotes(page)).toHaveLength(0);

  await allow(page);
  const release = await holdKnowledgeWrite(page);
  await send.click();
  await expect(send).toBeDisabled();
  await editor.fill('x^3 + 13');
  await release();
  await expect(source).toContainText('Earlier equation saved');
  await expect(editor).toHaveValue('x^3 + 13');
  await expectNotes(page, ['x^2 + 12']);
  await send.click();
  await expect(editor).toHaveCount(0);
  await expectNotes(page, ['x^2 + 12', 'x^3 + 13']);
  expect(pageErrors).toEqual([]);
});

test('Copilot exports wait for confirmation before announcing saved notes', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'CPU Semantic');
  const status = page.locator('#status-toast');
  const messages: string[] = [];
  await page.exposeFunction('captureStatusMessage', (message: string) => messages.push(message));
  await page.evaluate(() => {
    const status = document.getElementById('status-toast')!;
    const send = (window as unknown as { captureStatusMessage(text: string): void }).captureStatusMessage;
    new MutationObserver(() => send(status.textContent ?? '')).observe(status, { childList: true, subtree: true });
  });
  for (const [tool, target] of [['qa', '#cai-btn-qa-export'], ['related_work', '#cai-btn-rw-notes']]) {
    await page.locator(`[data-tool-tab="${tool}"]`).click();
    await blockWrites(page);
    const release = await holdKnowledgeWrite(page);
    const before = await status.textContent();
    messages.length = 0;
    await page.locator(target).click();
    await expect.poll(() => page.evaluate(async () =>
      (await navigator.locks.query()).pending?.some((l) => l.name === 'folio-home-knowledge-writes'))).toBe(true);
    expect(await status.textContent()).toBe(before);
    await release();
    await expect(status).toContainText('Quick Capture could not save');
    expect(messages.filter((m) => /Added .* to your notes|Exported Grounded|Sent Thematic/.test(m))).toEqual([]);
    await allow(page);
    await page.locator(target).click();
    await expect(status).toContainText('to your notes.');
  }
  await expectNotes(page, ['Grounded Q&A:', 'Thematic Related-Work Draft']);
  expect(pageErrors).toEqual([]);
});
