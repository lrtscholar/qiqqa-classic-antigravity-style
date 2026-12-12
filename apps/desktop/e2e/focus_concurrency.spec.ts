import type { Page } from '@playwright/test';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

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

test('retry a denied activity credit without duplicating the saved note', async ({ page, pageErrors }) => {
  await boot(page);
  const entry = 'Check the comparison group.';
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-editor').fill(entry);
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  await blockWrites(page, productivity);
  const send = page.locator('#qcm-to-obsidian');
  for (let i = 0; i < 2; i++) {
    await send.click();
    await expect(page.locator('#qcm-result')).toContainText('Note saved. Activity could not be recorded.');
    await expect(send).toHaveText('Retry activity only');
    await expectNotes(page, [entry]);
    expect(await getPoints(page)).toBe(0);
  }
  await allow(page);
  await send.click();
  await expect(page.locator('#qcm-editor')).toHaveCount(0);
  await expectNotes(page, [entry]);
  expect(await getPoints(page)).toBe(2);
  await expect(page.getByRole('img', { name: /2 activity points from/ })).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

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
