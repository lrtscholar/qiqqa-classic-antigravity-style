import type { Page } from '@playwright/test';
import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';
import { mockNativeHydration, observeNativeClose } from './native_library_fixture';
import type { PersistedKnowledgeSuitesState } from '../src/knowledge_types';
import type { HomeHubPersistedState } from '../src/qiqqa_start_hub_state';

const suiteKey = 'folio_knowledge_suites_v1';
const homeKey = 'folio_home_hub_v10';
const recoveryKey = 'folio_knowledge_before_restore_v1';
const writer = 'folio-home-knowledge-writes';
const read = (page: Page, key: string) => page.evaluate((key) => localStorage.getItem(key), key);
const suite = async (page: Page): Promise<PersistedKnowledgeSuitesState> => JSON.parse((await read(page, suiteKey))!);
const home = async (page: Page): Promise<HomeHubPersistedState> => JSON.parse((await read(page, homeKey))!);
const canLeave = (page: Page) => page.evaluate(() =>
  window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

async function cancelReload(page: Page) {
  expect(await canLeave(page)).toBe(false);
  const prompt = page.waitForEvent('dialog', { timeout: 5_000 });
  await page.evaluate(() => setTimeout(() => location.reload(), 0));
  const dialog = await prompt;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();
}

async function hold(page: Page, name = writer) {
  await page.evaluate((key) => new Promise<void>((ready) => {
    void navigator.locks.request(key, () => new Promise<void>((release) => {
      window.addEventListener('release-writer', () => release(), { once: true });
      ready();
    }));
  }), name);
  return () => page.evaluate(() => window.dispatchEvent(new Event('release-writer')));
}

async function deny(page: Page, key = suiteKey) {
  await page.evaluate((key) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (key === name) throw new DOMException('Test quota', 'QuotaExceededError');
      original.call(this, name, value);
    };
    window.addEventListener('restore-writes', () => { Storage.prototype.setItem = original; }, { once: true });
  }, key);
  return () => page.evaluate(() => window.dispatchEvent(new Event('restore-writes')));
}

async function peer(page: Page, errors: string[]) {
  const other = await page.context().newPage();
  other.on('pageerror', (error) => errors.push(error.message));
  await other.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => {
    errors.push('External request from peer');
    return route.abort('internetdisconnected');
  });
  await boot(other);
  return other;
}

async function sendNote(page: Page, text: string) {
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-editor').fill(text);
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  await page.locator('#qcm-to-obsidian').click();
  await expect(page.locator('#qcm-editor')).toHaveCount(0);
}

async function file(page: Page, json: string) {
  const picker = page.waitForEvent('filechooser');
  await page.locator('#fks-backup-restore').click();
  await (await picker).setFiles({ name: 'knowledge.json', mimeType: 'application/json', buffer: Buffer.from(json) });
}

async function exportKnowledge(page: Page) {
  const download = page.waitForEvent('download');
  await page.locator('#fks-backup-export').click();
  const stream = await (await download).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString();
}

async function pendingWriters(page: Page) {
  return page.evaluate(async (name) =>
    (await navigator.locks.query()).pending?.filter((job) => job.name === name).length ?? 0, writer);
}

async function putTask(page: Page, text: string) {
  await page.locator('#fks-quick-kind').selectOption('kanban_task');
  const input = page.locator('#fks-quick-input');
  await input.fill(text);
  await input.press('Enter');
  await expect(input).toHaveValue('');
}

test('R9 backup exports a newer peer note while the previous Markdown editor is focused', async ({ page, pageErrors, externalRequests }) => {
  await boot(page);
  await sendNote(page, 'Original note');
  await runPaletteAction(page, 'Open Markdown Research Notes');
  const other = await peer(page, pageErrors);
  const body = page.locator('#obs-md-textarea');
  await body.focus();
  await sendNote(other, 'New note from the peer');
  await expect.poll(async () => (await suite(page)).obsidian.notes.length).toBe(2);
  await expect(body).toHaveValue(/Original note/);
  const backup = await exportKnowledge(page);
  expect(JSON.parse(backup).obsidian.notes).toEqual((await suite(page)).obsidian.notes);
  await file(page, backup);
  await page.getByRole('button', { name: 'Replace saved Knowledge' }).click();
  await expect(page.locator('#fks-backup-recover')).toBeVisible();
  await other.close();
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  expect((await suite(page)).obsidian.notes.map((note) => note.body))
    .toEqual([expect.stringContaining('New note from the peer'), expect.stringContaining('Original note')]);
  expect([...pageErrors, ...externalRequests]).toEqual([]);
});

test('R10 an exported empty board pauses a queued peer sync, keeps Home and resumes only after review', async ({ page, pageErrors, externalRequests }) => {
  await boot(page);
  await page.locator('#sp-todo-sync-on').click();
  await page.locator('#sp-todo-board').click();
  const backup = await exportKnowledge(page);
  const rows = async () => (await suite(page)).notion.databases.find((db) => db.id === 'db-research-todos')!.rows;
  expect(await rows()).toEqual([]);
  const other = await peer(page, pageErrors);
  const input = other.locator('#sp-todo-in');
  await input.fill('A task added after export');
  await input.press('Enter');
  await expect.poll(async () => (await rows()).length).toBe(1);
  const before = (await home(page)).todos;
  await file(page, backup);
  const review = page.getByRole('dialog', { name: 'Review Knowledge restore' });
  await expect(review).toContainText('Home sync will pause');
  await expect(review).toContainText('50 most recent removals');
  const confirm = review.getByRole('button', { name: 'Replace saved Knowledge' });
  // Force the peer's follow-up sync now. Otherwise its last-sync timestamp
  // can invalidate a later decision between the storage failure and retry.
  const revision = (await home(page)).homeRevision;
  await other.locator('#sp-todo-sync-now').click();
  await expect.poll(async () => (await home(page)).homeRevision).not.toBe(revision);
  await confirm.click();
  const alert = review.getByRole('alert');
  await expect(alert).toContainText('changed since your last review');
  expect((await home(page)).todos).toEqual(before);
  expect(await rows()).toHaveLength(1);
  const allow = await deny(page, homeKey);
  await confirm.click();
  await expect(alert).toContainText('Could not pause Home');
  expect((await home(page)).todoSync.enabled).toBe(true);
  expect(await rows()).toHaveLength(1);
  await allow();
  const release = await hold(page);
  await confirm.click();
  await expect.poll(() => pendingWriters(page)).toBeGreaterThanOrEqual(1);
  await other.locator('#sp-todo-sync-now').click();
  await expect.poll(() => pendingWriters(page)).toBeGreaterThanOrEqual(2);
  await release();
  await expect(review).toHaveCount(0);
  const reopen = other.getByRole('button', { name: 'Review and resume sync' });
  await expect(reopen).toBeVisible();
  await other.reload();
  await reopen.click();
  const dialog = other.getByRole('dialog', { name: 'Review restored Research To-Dos' });
  await expect(dialog).toContainText('Research To-Dos · 1 new');
  await expect(dialog).toContainText('A task added after export');
  await dialog.getByRole('button', { name: 'Keep sync paused' }).click();
  expect((await home(page)).todos).toEqual(before);
  expect((await home(page)).todoSync.tombstones).toEqual([]);
  expect(await rows()).toEqual([]);
  await page.keyboard.press('F1');
  await page.getByRole('button', { name: 'Review and resume sync' }).click();
  expectAccessible(await audit(page), 'Review restored board');
  const resume = page.getByRole('button', { name: 'Resume sync', exact: true });
  await input.fill('Newer peer task');
  await input.press('Enter');
  await expect.poll(async () => (await home(page)).todos.length).toBe(2);
  await resume.click();
  await expect(page.locator('#home-restore-sync [role=alert]')).toContainText('changed');
  await page.getByRole('button', { name: 'Keep sync paused' }).click();
  await reopen.click();
  await expect(dialog).toContainText('Research To-Dos · 2 new');
  await dialog.getByRole('button', { name: 'Resume sync', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await rows()).length).toBe(2);
  await other.close();
  await page.reload();
  await expect(page.locator('#sp-todo-sync-off')).toBeVisible();
  expect((await home(page)).todoSync.tombstones).toEqual([]);
  expect((await home(page)).todos.map((task) => task.id)).toEqual((await rows()).map((row) => row.id));
  expect([...pageErrors, ...externalRequests]).toEqual([]);
});

test('Cram continues after a queued deletion, and restore owns its keyboard input', async ({ page, pageErrors, externalRequests }) => {
  await boot(page);
  await runPaletteAction(page, 'Open FSRS-6 flashcards');
  for (const [i, front] of ['What is the setting?', 'What is the sampling unit?'].entries()) {
    await page.locator('[data-ank-view=create]').click();
    await page.getByLabel('Card front').fill(front);
    await page.getByLabel('Card back').fill(i ? 'One trial' : 'An organization');
    await page.locator('#ank-save-card-btn').click();
    await expect.poll(async () => (await suite(page)).anki.cards.length).toBe(i + 1);
  }
  await page.locator('[data-ank-view=study]').click();
  await page.locator('#ank-start-cram').click();
  await expect.poll(async () => (await suite(page)).anki.cramQueueIds.length).toBe(2);
  const [remove, keep] = (await suite(page)).anki.cramQueueIds;
  await page.locator('[data-ank-view=browse]').click();
  await page.locator(`[data-ank-del-card="${remove}"]`).click();
  await expect.poll(async () => (await suite(page)).anki.cramQueueIds).toEqual([keep]);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await runPaletteAction(page, 'Open FSRS-6 flashcards');
  await page.locator('[data-ank-view=study]').click();
  const show = page.locator('#ank-show-answer');
  const good = page.locator('[data-ank-rate="3"]');
  const dialog = page.getByRole('dialog', { name: 'Review Knowledge restore' });
  const cancel = dialog.getByRole('button', { name: 'Cancel' });
  const backup = await exportKnowledge(page);
  const before = (await suite(page)).anki;
  await file(page, backup);
  await cancel.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(show).toBeVisible();
  await show.click();
  await expect(good).toBeVisible();
  await file(page, backup);
  await cancel.focus();
  for (const key of ['3', 'b', 's', 'Control+z']) await page.keyboard.press(key);
  await expect(dialog).toBeVisible();
  await cancel.press('Space');
  await expect(dialog).toHaveCount(0);
  await expect(good).toBeVisible();
  expect((await suite(page)).anki).toEqual(before);
  await good.click();
  await expect.poll(async () => (await suite(page)).anki.cards[0].reps).toBe(1);
  const result = (await suite(page)).anki;
  expect(result.cards[0].id).toBe(keep);
  expect(result.cramActive).toBe(false);
  expect(result.cramQueueIds).toEqual([]);
  expect([...pageErrors, ...externalRequests]).toEqual([]);
});

test('R10 restoring an exported red card clears local undo and rejects an undo queued behind a peer restore', async ({ page, pageErrors, externalRequests }) => {
  await boot(page);
  await runPaletteAction(page, 'Open FSRS-6 flashcards');
  await page.locator('[data-ank-view=create]').click();
  await page.getByLabel('Card front').fill('What was the sampling unit?');
  await page.getByLabel('Card back').fill('A single trial.');
  await page.locator('#ank-save-card-btn').click();
  await expect.poll(async () => (await suite(page)).anki.cards.length).toBe(1);
  await page.locator('[data-ank-view=study]').click();
  const id = (await suite(page)).anki.cards[0].id;
  const flag = page.locator('#ank-flag-select');
  const savedFlag = async () => (await suite(page)).anki.cardMeta[id].flag;
  await flag.selectOption('red');
  await expect.poll(savedFlag).toBe('red');
  const backup = await exportKnowledge(page);
  const original = JSON.parse(backup).anki;
  expect(original.reviewHistoryByDay).toEqual({});
  const rate = async () => {
    await flag.selectOption('blue');
    await expect.poll(savedFlag).toBe('blue');
    await page.locator('#ank-show-answer').click();
    await page.locator('[data-ank-rate="3"]').click();
    await expect(page.locator('#ank-undo-btn')).toBeVisible();
  };
  await rate();
  await file(page, backup);
  await page.getByRole('button', { name: 'Replace saved Knowledge' }).click();
  await expect(flag).toHaveValue('red');
  await expect(page.locator('#ank-undo-btn')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  expect((await suite(page)).anki).toEqual(original);
  await rate();
  const other = await peer(page, pageErrors);
  await runPaletteAction(other, 'Open FSRS-6 flashcards');
  await file(other, backup);
  const replace = other.getByRole('button', { name: 'Replace saved Knowledge' });
  // The review itself needs the writer. Hold it only once the review is open.
  await expect(replace).toBeVisible();
  const release = await hold(page);
  await replace.click();
  await expect.poll(() => pendingWriters(page)).toBeGreaterThanOrEqual(1);
  await page.locator('#ank-undo-btn').click();
  await expect.poll(() => pendingWriters(page)).toBeGreaterThanOrEqual(2);
  await release();
  await expect(other.locator('#fks-restore-review')).toHaveCount(0);
  await expect(page.locator('#ank-undo-btn')).toHaveCount(0);
  await expect(flag).toHaveValue('red');
  await other.close();
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  expect((await suite(page)).anki).toEqual(original);
  expect([...pageErrors, ...externalRequests]).toEqual([]);
});

test('R9 restore rejects malformed backups, reviews a newer revision and protects a reversible copy', async ({ page, pageErrors }) => {
  await boot(page);
  await sendNote(page, 'Saved before restore');
  await runPaletteAction(page, 'Notion Relational Research Databases');
  await expect(page.locator('#fks-backup-restore')).toBeVisible();
  const original = await suite(page);
  await file(page, JSON.stringify({ ...original, obsidian: { ...original.obsidian, notes: null } }));
  await expect(page.locator('#status-toast')).toContainText('Invalid vault');
  await expect(page.locator('#fks-restore-review')).toHaveCount(0);
  await putTask(page, 'Do not erase the vault');
  expect((await suite(page)).obsidian.notes).toEqual(original.obsidian.notes);
  const other = await peer(page, pageErrors);
  await file(page, JSON.stringify(original));
  const review = page.getByRole('dialog', { name: 'Review Knowledge restore' });
  const replace = review.getByRole('button', { name: 'Replace saved Knowledge' });
  await expect(review.getByRole('row', { name: /Rows 1 0/ })).toBeVisible();
  expectAccessible(await audit(page), 'Review Knowledge restore');
  await sendNote(other, 'Confirmed after review');
  await expect.poll(async () => (await suite(page)).obsidian.notes.length).toBe(2);
  await replace.click();
  await expect(review.getByRole('alert')).toContainText('changed');
  await expect(review.getByRole('row', { name: /Notes 2 1/ })).toBeVisible();
  const confirmed = await suite(page);
  const allow = await deny(page, recoveryKey);
  await replace.click();
  await expect(review.getByRole('alert')).toContainText('Could not save a recovery copy');
  expect(await suite(page)).toEqual(confirmed);
  await allow();
  await replace.click();
  await expect(review).toHaveCount(0);
  expect((await suite(page)).obsidian.notes).toEqual(original.obsidian.notes);
  await other.close();
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  await runPaletteAction(page, 'Notion Relational Research Databases');
  await page.locator('#fks-backup-recover').click();
  await expect(review.getByRole('row', { name: /Notes 1 2/ })).toBeVisible();
  await replace.click();
  await expect(review).toHaveCount(0);
  expect((await suite(page)).obsidian.notes).toEqual(confirmed.obsidian.notes);
  expect((await suite(page)).notion.databases[0].rows).toEqual(confirmed.notion.databases[0].rows);
  expect(pageErrors).toEqual([]);
});

test('R9 stopping sync while restoring a deleted task retains the row through a denied board write and reload', async ({ page, pageErrors }) => {
  await boot(page);
  const input = page.locator('#sp-todo-in');
  await input.fill('Recover this task');
  await input.press('Enter');
  await expect(input).toHaveValue('');
  await page.locator('#sp-todo-sync-on').click();
  await page.locator('#sp-todo-board').click();
  const board = async () => (await suite(page)).notion.databases.find((db) => db.id === 'db-research-todos')!;
  const rows = async () => (await board()).rows;
  await page.locator('#not-open-prop-modal').click();
  await page.locator('#modal-prop-name').fill('Replication status');
  await page.locator('#modal-prop-type').selectOption('text');
  await page.locator('#modal-prop-save').click();
  await expect(page.locator('#modal-prop-title')).toHaveCount(0);
  const field = (await board()).properties.find((property) => property.name === 'Replication status')!;
  await page.getByRole('button', { name: 'Peek', exact: true }).first().click();
  const custom = page.getByRole('textbox', { name: 'Replication status' });
  await expect(custom).toBeVisible();
  await custom.fill('Independent sample checked');
  await custom.blur();
  await expect.poll(async () => (await rows())[0].cells[field.id]).toBe('Independent sample checked');
  const memo = page.locator('#not-peek-md');
  await memo.fill('My private board memo');
  await memo.blur();
  await page.locator('#not-peek-new-chk').fill('Review each field');
  await page.locator('#not-peek-add-chk').click();
  await expect(page.locator('[data-peek-chk]')).toHaveCount(1);
  const [saved] = await rows();
  expect(saved.cells[field.id]).toBe('Independent sample checked');
  expect(saved.notesMd).toBe('My private board memo');
  expect(saved.checklist[0].text).toBe('Review each field');
  await page.keyboard.press('F1');
  await page.locator('[data-todo-del]').first().click();
  await expect.poll(rows).toEqual([]);
  const release = await hold(page);
  await page.locator('#sp-todo-sync-now').click();
  await expect.poll(() => page.evaluate(async (name) => (await navigator.locks.query()).pending?.some((job) => job.name === name), writer)).toBe(true);
  await page.locator('#sp-todo-sync-off').click();
  await release();
  await expect(page.locator('#sp-todo-sync-on')).toBeVisible();
  await page.locator('.q-todo-removed summary').click();
  await page.locator('[data-todo-restore]').click();
  await expect(page.locator('[data-hub-card=todos]')).toContainText('Restored on Home');
  await page.reload();
  await expect(page.locator('[data-hub-card=todos]')).toContainText('Restored on Home');
  const allow = await deny(page);
  await page.locator('#sp-todo-sync-on').click();
  await expect(page.locator('#status-toast')).toContainText('a save failed');
  expect((await home(page)).todoSync.tombstones[0].row).toEqual(saved);
  expect(await rows()).toEqual([]);
  await allow();
  await page.locator('#sp-todo-sync-on').click();
  await expect.poll(rows).toEqual([saved]);
  await page.reload();
  await expect(page.locator('#sp-todo-sync-off')).toBeVisible();
  expect(await rows()).toEqual([saved]);
  expect((await board()).properties).toContainEqual(field);
  expect((await home(page)).todoSync.tombstones).toHaveLength(0);
  expect(pageErrors).toEqual([]);
});

test('R9 manual flashcard retains deck, source, page, tags and both sides through rejection, remount and native close', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  await boot(page);
  const close = await observeNativeClose(page);
  await runPaletteAction(page, 'Open FSRS-6 flashcards');
  await page.locator('[data-ank-view=create]').click();
  page.once('dialog', (prompt) => prompt.accept('Methods::Sampling'));
  await page.locator('#ank-new-subdeck').click();
  await expect(page.locator('#ank-new-deck')).toHaveValue('Methods::Sampling');
  await page.locator('#ank-new-doc').selectOption('current-native-paper');
  await page.locator('#ank-new-page').fill('7');
  await page.locator('#ank-new-tags').fill('validity, source');
  await page.locator('#ank-new-typeans').check();
  await page.getByLabel('Card front').fill('What is our sample?');
  await page.getByLabel('Card back').fill('The full cohort.');
  const allow = await deny(page);
  await page.locator('#ank-save-card-btn').click();
  await expect(page.locator('#fks-addition-recovery')).toBeVisible();
  expect((await suite(page)).anki.cards).toHaveLength(0);
  await cancelReload(page);
  await expect.poll(close.listening).toBe(true);
  await close.request();
  const dialog = page.getByRole('dialog', { name: 'Unsaved drafts' });
  await expect(dialog.getByLabel('Flashcard draft')).toHaveValue(/Methods::Sampling.*The full cohort.*current-native-paper/s);
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await allow();
  await page.locator('[data-ank-view=browse]').click();
  await page.locator('[data-ank-view=create]').click();
  for (const [selector, value] of Object.entries({
    deck: 'Methods::Sampling', doc: 'current-native-paper', page: '7', tags: 'validity, source',
    front: 'What is our sample?', back: 'The full cohort.',
  })) await expect(page.locator('#ank-new-' + selector)).toHaveValue(value);
  await expect(page.locator('#ank-new-typeans')).toBeChecked();
  await page.locator('#ank-save-card-btn').click();
  await expect(page.getByLabel('Card front')).toHaveValue('');
  await expect.poll(() => canLeave(page)).toBe(true);
  const saved = (await suite(page)).anki;
  expect(saved.cards).toEqual([expect.objectContaining({
    front: 'What is our sample?', back: 'The full cohort.', deck_id: 'Methods::Sampling', source_anchor_id: 'current-native-paper#p=7',
  })]);
  expect(saved.cardMeta[saved.cards[0].id]).toMatchObject({ tags: ['validity', 'source'], typeAnswer: true, docPage: 7 });
  expect(await close.destroyed()).toBe(false);
  expect(pageErrors).toEqual([]);
});

test('R9 a rejected bidirectional pair never clears a newer card or leaks either version into the next save', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open FSRS-6 flashcards');
  await page.locator('[data-ank-view=create]').click();
  await page.locator('[data-ank-creator=bidirectional]').click();
  const front = page.getByLabel('Card front');
  const back = page.getByLabel('Card back');
  await expect(page.locator('#ank-save-card-btn')).toContainText('Forward');
  await front.fill('First term');
  await back.fill('First definition');
  const release = await hold(page);
  const allow = await deny(page);
  await page.locator('#ank-save-card-btn').click();
  await front.fill('New term');
  await back.fill('New definition');
  await release();
  const review = page.locator('#fks-addition-recovery');
  await expect(review.locator('textarea')).toHaveValue(/First term\nFirst definition/);
  await allow();
  await page.locator('#ank-save-card-btn').click();
  await expect(front).toHaveValue('');
  expect((await suite(page)).anki.cards.map((card) => card.front)).toEqual(['New definition', 'New term']);
  expect(await canLeave(page)).toBe(false);
  await review.getByRole('button', { name: 'Retry save' }).click();
  await expect.poll(() => canLeave(page)).toBe(true);
  expect((await suite(page)).anki.cards.map((card) => card.front)).toEqual(['First definition', 'First term', 'New definition', 'New term']);
  expect(pageErrors).toEqual([]);
});

for (const kind of ['todo', 'park'] as const) {
  test(`R9 the rejected ${kind} submission remains independent of the next input, options and close warning`, async ({ page, pageErrors }) => {
    await mockNativeHydration(page);
    await boot(page);
    const close = await observeNativeClose(page);
    const task = kind === 'todo';
    const key = task ? homeKey : 'folio_focus_productivity_v10';
    const input = page.locator(`#sp-${kind}-in`);
    const review = page.locator(`#sp-${kind}-recovery`);
    const release = await hold(page, task ? writer : 'folio-focus-activity');
    const allow = await deny(page, key);
    await input.fill('Earlier submission');
    if (task) {
      await page.locator('#sp-todo-prio').selectOption('high');
      await page.locator('#sp-todo-ms').selectOption('Experiments');
    }
    await input.press('Enter');
    await input.fill('Newer submission');
    if (task) {
      await page.locator('#sp-todo-prio').selectOption('low');
      await page.locator('#sp-todo-ms').selectOption('Submission');
    }
    await release();
    await expect(review).toContainText('Earlier submission');
    if (task) await expect(review).toContainText('high priority · Experiments');
    await allow();
    await input.press('Enter');
    await expect(input).toHaveValue('');
    await cancelReload(page);
    await expect.poll(close.count).toBe(1);
    await close.request();
    const modal = page.getByRole('dialog', { name: 'Unsaved text on Home' });
    await expect(modal.locator('textarea')).toHaveValue(/Earlier submission/);
    await modal.getByRole('button', { name: 'Keep editing' }).click();
    await page.locator('#sp-q-shuffle').click();
    await review.getByRole('button', { name: 'Retry save' }).click();
    await expect.poll(() => canLeave(page)).toBe(true);
    const saved = JSON.parse((await read(page, key))!);
    const list = task ? saved.todos : saved.distractionPark;
    expect(list.map((entry: { text: string }) => entry.text).sort()).toEqual(['Earlier submission', 'Newer submission']);
    if (task) expect(list).toEqual([
      expect.objectContaining({ text: 'Earlier submission', priority: 'high', milestone: 'Experiments' }),
      expect.objectContaining({ text: 'Newer submission', priority: 'low', milestone: 'Submission' }),
    ]);
    expect(await close.destroyed()).toBe(false);
    expect(pageErrors).toEqual([]);
  });
}

test('R9 checklist drafts guard pending and failed additions by board and row, even outside the drawer', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  await boot(page);
  const close = await observeNativeClose(page);
  await runPaletteAction(page, 'Notion Relational Research Databases');
  await putTask(page, 'First row');
  await putTask(page, 'Second row');
  const open = page.locator('button[data-db-peek]');
  await expect(open).toHaveCount(2);
  await expect(page.locator('#fks-quick-input')).toBeFocused();
  await open.first().click();
  const title = await page.locator('#not-peek-title').inputValue();
  const input = page.locator('#not-peek-new-chk');
  const release = await hold(page);
  const allow = await deny(page);
  await input.fill('Check the exclusion rule');
  expect(await canLeave(page)).toBe(false);
  await input.press('Enter');
  await input.fill('Another check');
  expect(await canLeave(page)).toBe(false);
  await release();
  const review = page.locator('#fks-addition-recovery');
  await expect(review.locator('textarea')).toHaveValue(/Check the exclusion rule/);
  await expect(input).toHaveValue('Another check');
  await cancelReload(page);
  await allow();
  await page.locator('#not-peek-close').click();
  await open.last().click();
  await expect(input).toHaveValue('');
  await input.fill('Separate checklist');
  await input.press('Enter');
  await expect(input).toHaveValue('');
  await expect(input).toBeFocused();
  await expect(page.locator('[data-peek-chk]')).toHaveCount(1);
  await input.blur();
  await page.keyboard.press('F1');
  await expect.poll(close.listening).toBe(true);
  await close.request();
  const dialog = page.getByRole('dialog', { name: 'Unsaved drafts' });
  await expect(dialog.getByLabel('Checklist step')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  expect(await canLeave(page)).toBe(false);
  await runPaletteAction(page, 'Notion Relational Research Databases');
  await review.getByRole('button', { name: 'Retry save' }).click();
  await expect(review).toBeHidden();
  await page.locator('#not-peek-close').click();
  await open.first().click();
  await expect(input).toHaveValue('Another check');
  await page.getByRole('button', { name: 'Discard checklist draft' }).click();
  await expect(input).toHaveValue('');
  await expect.poll(() => canLeave(page)).toBe(true);
  const rows = (await suite(page)).notion.databases[0].rows;
  for (const row of rows) {
    expect(row.checklist.map((item) => item.text)).toEqual([row.cells.title === title ? 'Check the exclusion rule' : 'Separate checklist']);
  }
  expect(await close.destroyed()).toBe(false);
  expect(pageErrors).toEqual([]);
});

test('R9 an expired hum disconnects before a stalled and denied timer writer and retries exactly once', async ({ page, pageErrors, externalRequests }) => {
  await page.clock.install({ time: new Date(2026, 11, 12, 9, 0) });
  await boot(page);
  const panel = page.locator('[data-hub-card=quotes]');
  await panel.getByRole('combobox', { name: 'Background sound' }).selectOption('gamma_40hz');
  await panel.getByRole('button', { name: '10m', exact: true }).click();
  await expect(panel.getByRole('timer')).toHaveText('10:00');
  await page.evaluate(() => {
    const create = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      Object.assign(window, { __humContext: this });
      return create.call(this);
    };
  });
  const contextState = () => page.evaluate(() =>
    (window as Window & { __humContext?: AudioContext }).__humContext?.state);
  await panel.locator('[data-ff-play]').click();
  await expect.poll(contextState).toBe('running');
  const toggle = panel.locator('[data-ff-toggle]');
  await toggle.click();
  await expect(toggle).toHaveText('Pause');
  const release = await hold(page, 'folio-focus-timer');
  await page.evaluate(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, version) => {
      if (name === 'folio-focus-timer') throw new DOMException('Denied', 'SecurityError');
      return open(name, version);
    };
    window.addEventListener('permit-timer', () => { indexedDB.open = open; }, { once: true });
  });
  await page.clock.fastForward(10 * 60_000 + 100);
  await expect.poll(contextState).toBe('closed');
  await expect(panel.locator('[data-ff-play]')).toHaveText('Play');
  await release();
  await expect(toggle).toHaveText('Retry save');
  const status = page.locator('#sb-focus button');
  await expect(status).toBeVisible();
  await expect(status).toContainText('Retry save');
  await page.clock.fastForward(2 * 60_000);
  expect(await contextState()).toBe('closed');
  await expect(panel.locator('.ff-today')).toContainText('0 sessions');
  await page.evaluate(() => window.dispatchEvent(new Event('permit-timer')));
  await toggle.click();
  await expect(panel.locator('.ff-today')).toContainText('10 / 60 min');
  await page.reload();
  await expect(panel.locator('.ff-today')).toContainText('1 session');
  expect([...pageErrors, ...externalRequests]).toEqual([]);
});

test('R9 both captures respect full columns and retry their own submissions after the limit changes', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Notion Relational Research Databases');
  await putTask(page, 'Existing card');
  await page.locator('[data-not-view=kanban]').click();
  const limit = async (max: number) => {
    page.once('dialog', (prompt) => prompt.accept(String(max)));
    await page.locator('[data-kanban-wip=Idea]').click();
    await expect(page.locator('[data-kanban-wip-count=Idea]')).toHaveText('1 / ' + max);
  };
  await limit(1);
  const input = page.locator('#fks-quick-input');
  await input.fill('Toolbar task');
  await input.press('Enter');
  await expect(page.locator('#fks-quick-recovery')).toContainText(/Idea.+limit of 1/);
  await expect(input).toHaveValue('Toolbar task');
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-editor').fill('Scratchpad task');
  const send = page.locator('#qcm-to-todo');
  await send.click();
  await expect(page.locator('#qcm-result')).toContainText(/Idea.+limit of 1/);
  await expect(send).toHaveText('Retry board copy');
  expect((await suite(page)).notion.databases[0].rows).toHaveLength(1);
  expect((await home(page)).todos.filter((task) => task.quickCaptureBoardPending)).toHaveLength(1);
  await page.locator('#qcm-done').click();
  await limit(3);
  await expect(input).toHaveValue('Toolbar task');
  await input.press('Enter');
  await expect(input).toHaveValue('');
  await page.keyboard.press('Alt+n');
  await send.click();
  await expect(page.locator('#qcm-result')).toContainText('Added to Home and the board');
  await page.locator('#qcm-done').click();
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  expect((await suite(page)).notion.databases[0].rows.map((r) => r.cells.title).sort())
    .toEqual(['Existing card', 'Scratchpad task', 'Toolbar task']);
  expect((await home(page)).todos.map((task) => task.text)).toEqual(['Scratchpad task']);
  expect(pageErrors).toEqual([]);
});

test('R9 a new custom database persists an empty table with its schema and no sample records', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Notion Relational Research Databases');
  page.once('dialog', (prompt) => prompt.accept('Local evidence register'));
  await page.locator('#not-new-db').click();
  await expect(page.locator('.fks-note-item.is-active')).toContainText('Local evidence register');
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  const state = (await suite(page)).notion;
  const custom = state.databases.find((db) => db.name === 'Local evidence register')!;
  expect(custom.id).toBe(state.activeDbId);
  expect(custom.properties.some((p) => p.type === 'title')).toBe(true);
  expect(custom.rows).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('R9 stars expose native radio semantics, keyboard navigation and visible 24px targets in table and drawer', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Notion Relational Research Databases');
  await page.locator('[data-not-select-db=db-reading]').click();
  await expect(page.locator('.fks-note-item.is-active')).toContainText('Reading');
  await page.locator('[data-not-view=table]').click();
  await expect(page.locator('[data-not-view=table]')).toHaveClass(/fks-btn-primary/);
  await putTask(page, 'Review design');
  const groups = page.getByRole('radiogroup', { name: 'Rating for Review design' });
  const star = (n: number, index = 0) => groups.nth(index).getByRole('radio', { name: n + (n === 1 ? ' star' : ' stars') });
  await expect(groups).toHaveCount(1);
  const five = star(5);
  await five.scrollIntoViewIfNeeded();
  const rect = await five.boundingBox();
  expect(rect!.width).toBeGreaterThanOrEqual(24);
  expect(rect!.height).toBeGreaterThanOrEqual(24);
  const rating = async () => (await suite(page)).notion.databases.find((d) => d.id === 'db-reading')!.rows[0].cells.rating;
  await star(2).focus();
  await page.keyboard.press('Space');
  await expect.poll(rating).toBe(2);
  await page.keyboard.press('ArrowRight');
  await expect(star(3)).toBeFocused();
  await expect.poll(rating).toBe(3);
  await page.locator('button[data-db-peek]').first().click();
  await expect(groups).toHaveCount(2);
  await star(3, 1).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(star(2, 1)).toBeFocused();
  await expect(star(2)).toBeChecked();
  await expect.poll(rating).toBe(2);
  expectAccessible(await audit(page), 'Reading queue rating controls');
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  expect(await rating()).toBe(2);
  expect(pageErrors).toEqual([]);
});

test('R9 Alt+N shows the chosen board before first submit and keeps it through another window switching boards', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Notion Relational Research Databases');
  const other = await peer(page, pageErrors);
  await runPaletteAction(other, 'Notion Relational Research Databases');
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-editor').fill('Preserve selected board');
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  const picker = page.getByRole('combobox', { name: 'Task board' });
  const add = page.locator('#qcm-to-todo');
  await expect(picker).toHaveValue('db-publications');
  await expect(add).toContainText('Publication');
  await other.locator('[data-not-select-db=db-experiments]').click();
  await expect.poll(async () => (await suite(page)).notion.activeDbId).toBe('db-experiments');
  await expect(picker).toHaveValue('db-publications');
  await page.locator('#qcm-done').click();
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  await page.keyboard.press('Alt+n');
  await expect(picker).toHaveValue('db-publications');
  await add.click();
  await expect(page.locator('#qcm-result')).toContainText(/Added to Home and the board.+Publication/);
  await page.locator('#qcm-editor').fill('Choose a different board');
  await picker.selectOption('db-experiments');
  await add.click();
  await expect(page.locator('#qcm-result')).toContainText(/Added to Home and the board.+Experiments/);
  const dbs = (await suite(page)).notion.databases;
  expect(dbs[0].rows.map((row) => row.cells.title)).toEqual(['Preserve selected board']);
  expect(dbs[1].rows.map((row) => row.cells.title)).toEqual(['Choose a different board']);
  expectAccessible(await audit(page), 'Named task board in the scratchpad');
  await other.close();
  expect(pageErrors).toEqual([]);
});

test('R9 an occlusion draft survives edits and denied storage with its mask labels and options', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open FSRS-6 flashcards');
  await page.locator('[data-ank-view=create]').click();
  await page.locator('[data-ank-creator=occlusion]').click();
  const prompt = page.getByLabel('Occlusion prompt');
  const mask = page.getByLabel('Mask 1 label');
  const hideAll = page.locator('#ank-occ-hideall');
  await prompt.fill('Which sample contributed to the result?');
  await mask.fill('Matched pair');
  await hideAll.uncheck();
  await page.locator('#ank-occ-add-box').click();
  await expect(page.locator('[data-occ-mask-label]')).toHaveCount(3);
  await expect(prompt).toHaveValue('Which sample contributed to the result?');
  const allow = await deny(page);
  await page.locator('#ank-occ-save').click();
  const recovery = page.locator('#fks-addition-recovery');
  await expect(recovery.locator('textarea')).toHaveValue(/Matched pair/);
  await expect(mask).toHaveValue('Matched pair');
  await expect(hideAll).not.toBeChecked();
  expect(await canLeave(page)).toBe(false);
  expect((await suite(page)).anki.cards).toHaveLength(0);
  await allow();
  await recovery.getByRole('button', { name: 'Retry save' }).click();
  await expect.poll(() => canLeave(page)).toBe(true);
  const saved = (await suite(page)).anki;
  expect(saved.cards).toHaveLength(3);
  for (const card of saved.cards) {
    expect(card.front).toBe('Which sample contributed to the result?');
    const meta = saved.cardMeta[card.id];
    expect(meta.occlusionRects?.[0].label).toBe('Matched pair');
    expect(meta.hideAllGuessOne).toBe(false);
  }
  expect(pageErrors).toEqual([]);
});

test('R9 wrapped cloze text and hint survive a denied write until explicit discard', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open FSRS-6 flashcards');
  await page.locator('[data-ank-view=create]').click();
  await page.locator('[data-ank-creator=cloze]').click();
  const front = page.getByLabel('Card front');
  const hint = page.getByLabel('Cloze hint');
  await hint.fill('Data');
  await front.fill('Original observations');
  await front.selectText();
  await page.locator('#ank-wrap-cloze-btn').click();
  const allow = await deny(page);
  await page.locator('#ank-save-card-btn').click();
  await expect(page.locator('#fks-addition-recovery')).toBeVisible();
  await expect(front).toHaveValue('{{c1::Original observations::Data}}');
  await expect(hint).toHaveValue('Data');
  expect(await canLeave(page)).toBe(false);
  await allow();
  await page.locator('#ank-discard-card').click();
  await expect(front).toHaveValue('');
  await expect(hint).toHaveValue('');
  await expect.poll(() => canLeave(page)).toBe(true);
  expect((await suite(page)).anki.cards).toHaveLength(0);
  expect(pageErrors).toEqual([]);
});

test('R9 a denied board choice keeps local text and retries without making a task', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Notion Relational Research Databases');
  await page.keyboard.press('Alt+n');
  const picker = page.getByRole('combobox', { name: 'Task board' });
  const text = 'New project direction';
  await expect(page.locator('#qcm-board-retry')).toBeHidden();
  await page.locator('#qcm-editor').fill(text);
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  const allow = await deny(page, 'folio_focus_scratchpad_board_v1');
  await picker.selectOption('db-experiments');
  await expect(page.locator('#qcm-board-note')).toContainText('this window only');
  await expect(picker).toHaveValue('db-experiments');
  expect(JSON.parse((await read(page, 'folio_focus_scratchpad_v1'))!)).toBe(text);
  await allow();
  await page.locator('#qcm-board-retry').click();
  await expect(page.locator('#qcm-board-retry')).toBeHidden();
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  await page.keyboard.press('Alt+n');
  await expect(page.locator('#qcm-editor')).toHaveValue(text);
  await expect(picker).toHaveValue('db-experiments');
  expect((await suite(page)).notion.databases.every((db) => !db.rows.length)).toBe(true);
  expect(pageErrors).toEqual([]);
});

test('R9 a board removed during Alt+N requires explicit retargeting before a Home task can be created', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Notion Relational Research Databases');
  const other = await peer(page, pageErrors);
  await runPaletteAction(other, 'Notion Relational Research Databases');
  const text = 'Check the next destination';
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-editor').fill(text);
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  const replacement = await suite(other);
  replacement.notion.databases.shift();
  replacement.notion.activeDbId = replacement.notion.databases[0].id;
  await file(other, JSON.stringify(replacement));
  await other.getByRole('button', { name: 'Replace saved Knowledge' }).click();
  const picker = page.getByRole('combobox', { name: 'Task board' });
  const send = page.locator('#qcm-to-todo');
  await expect(picker).toHaveValue('');
  await expect(send).toBeDisabled();
  await expect(page.locator('#qcm-board-note')).toContainText('Choose another board');
  await other.close();
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  await page.keyboard.press('Alt+n');
  await expect(picker).toHaveValue('');
  await expect(send).toBeDisabled();
  await expect(page.locator('#qcm-editor')).toHaveValue(text);
  await picker.selectOption(replacement.notion.activeDbId);
  await send.click();
  await expect(page.locator('#qcm-result')).toContainText('Experiments');
  expect((await home(page)).todos.map((task) => task.text)).toEqual([text]);
  const notion = (await suite(page)).notion;
  expect(notion.databases.flatMap((db) => db.rows.map((row) => [db.id, row.cells.title]))).toEqual([[replacement.notion.activeDbId, text]]);
  expect(pageErrors).toEqual([]);
});

test('R9 reopening a pending Alt+N transfer offers Keep Home only without retrying the board', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Notion Relational Research Databases');
  await page.keyboard.press('Alt+n');
  const text = 'Retain this action locally';
  await page.locator('#qcm-editor').fill(text);
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  await deny(page);
  await page.locator('#qcm-to-todo').click();
  await expect(page.locator('#qcm-to-todo')).toHaveText('Retry board copy');
  const [pending] = (await home(page)).todos;
  expect(pending.quickCaptureBoardPending).toBe(true);
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  await page.keyboard.press('Alt+n');
  const keep = page.locator('#folio-quick-capture-modal').getByRole('button', { name: 'Keep Home only' });
  await expect(keep).toBeVisible();
  await expect(page.locator('#qcm-board-note')).toContainText('Publication');
  await expect(page.locator('#qcm-to-todo')).toHaveText('Retry board transfer');
  await keep.click();
  await expect(page.locator('#qcm-result')).toContainText('Kept on Home only');
  await expect(keep).toBeHidden();
  await expect(page.locator('#qcm-board')).toBeEnabled();
  const tasks = (await home(page)).todos;
  expect(tasks).toEqual([expect.objectContaining({ id: pending.id, text, quickCaptureHomeOnly: true })]);
  expect(tasks[0].quickCaptureBoardPending).toBeUndefined();
  expect((await suite(page)).notion.databases.flatMap((db) => db.rows)).toEqual([]);
  expect(pageErrors).toEqual([]);
});
