import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';
import type { Page } from '@playwright/test';

async function denyWrites(page: Page, ...blocked: string[]) {
  await page.evaluate((keys) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (keys.includes(key)) throw new DOMException('Full', 'QuotaExceededError');
      original.call(this, key, value);
    };
    window.addEventListener('storage-freed', () => { Storage.prototype.setItem = original; }, { once: true });
  }, blocked);
}

async function allowWrites(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('storage-freed')));
}

for (const withoutLocks of [false, true]) {
  test(`focused and failed goal drafts compare with remote edits using ${withoutLocks ? 'IndexedDB alone' : 'Web Locks'}`, async ({ page, context, pageErrors }) => {
    if (withoutLocks) await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
    await boot(page);
    const other = await context.newPage();
    other.on('pageerror', (error) => pageErrors.push(error.message));
    await other.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
    await other.goto('/');
    const stored = (tab: Page) => tab.evaluate(() => JSON.parse(localStorage.getItem('folio_focus_goal_v1') ?? 'null'));
    const mine = page.locator('#sp-sprint-intention');
    const theirs = other.locator('#sp-sprint-intention');
    const reviewed = page.locator('[data-ff-goal-other]');
    const conflict = page.locator('[data-ff-goal-conflict]');
    const canClose = () => page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
    await expect(theirs).toBeVisible();
    await mine.fill('My goal');
    await expect(theirs).toHaveValue('My goal');
    await theirs.fill('Their goal');
    await expect.poll(() => stored(page)).toBe('Their goal');
    await expect(mine).toHaveValue('My goal');
    await mine.press('End');
    await mine.press('!');
    await expect(reviewed).toHaveText('Their goal');
    await expect(mine).toHaveValue('My goal!');
    expect(await canClose()).toBe(false);
    expect(await stored(page)).toBe('Their goal');
    await conflict.scrollIntoViewIfNeeded();
    expectAccessible(await audit(page), 'Conflicting focus goals');

    // A further save during review must be compared before either version can be discarded.
    await theirs.fill('Third goal');
    await expect.poll(() => stored(page)).toBe('Third goal');
    await page.locator('[data-ff-goal-both]').click();
    await expect(reviewed).toHaveText('Third goal');
    expect(await stored(page)).toBe('Third goal');
    await page.locator('[data-ff-goal-both]').click();
    await expect.poll(() => stored(other)).toBe('Third goal · My goal!');
    await theirs.blur();
    await expect(theirs).toHaveValue('Third goal · My goal!');
    expect(await canClose()).toBe(true);

    // The failed edit retains its base across blur, two Home redraws and explicit retry.
    await denyWrites(page, 'folio_focus_goal_v1');
    await mine.fill('Pending goal');
    await expect(page.locator('[data-ff-goal-error]')).toBeVisible();
    await page.locator('#sp-q-shuffle').click();
    await expect(mine).toHaveValue('Pending goal');
    await theirs.fill('Fresh remote goal');
    await expect.poll(() => stored(page)).toBe('Fresh remote goal');
    await allowWrites(page);
    if (withoutLocks) await page.locator('[data-ff-goal-retry]').click();
    else await mine.fill('Pending goal!');
    await expect(reviewed).toHaveText('Fresh remote goal');
    await page.locator('#sp-q-shuffle').click();
    await expect(mine).toHaveValue(withoutLocks ? 'Pending goal' : 'Pending goal!');
    await expect(reviewed).toHaveText('Fresh remote goal');
    expect(await stored(page)).toBe('Fresh remote goal');
    await page.locator('[data-ff-goal-saved]').click();
    await expect(mine).toHaveValue('Fresh remote goal');
    await expect(conflict).toBeHidden();
    expect(await canClose()).toBe(true);

    // Both writers start with exactly the same displayed text. One must see a conflict.
    await Promise.all([mine.focus(), theirs.focus()]);
    await Promise.all([mine.fill('First contender'), theirs.fill('Second contender')]);
    const rival = other.locator('[data-ff-goal-conflict]');
    await expect.poll(async () => Number(await conflict.isVisible()) + Number(await rival.isVisible())).toBe(1);
    const loser = await conflict.isVisible() ? page : other;
    const winner = loser === page ? 'Second contender' : 'First contender';
    await expect(loser.locator('[data-ff-goal-other]')).toHaveText(winner);
    expect(await stored(loser)).toBe(winner);
    await loser.locator('[data-ff-goal-mine]').click();
    await expect.poll(() => stored(loser)).toBe(loser === page ? 'First contender' : 'Second contender');
    await other.close();
    expect(pageErrors).toEqual([]);
  });
}

test('a paper can set a durable goal after a pending Home edit has been resolved', async ({ page, pageErrors }) => {
  await boot(page);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('folio_focus_goal_v1') ?? 'null'));
  await denyWrites(page, 'folio_focus_goal_v1');
  await page.locator('#sp-sprint-intention').fill('Unsent Home goal');
  await expect(page.locator('[data-ff-goal-error]')).toBeVisible();
  await allowWrites(page);
  await clickToolbarButton(page, '#sp-btn-research');
  const paper = async () => {
    await page.locator('[data-section-nav="papers"]').click();
    await page.locator('[data-rp-view="doc-fsrs"]').first().click();
    await page.locator('[data-rp-focus="doc-fsrs"]').click();
  };
  await paper();
  await expect(page.locator('[data-rp-focus="doc-fsrs"]')).toBeVisible();
  expect(await saved()).toBeNull();
  await page.locator('[data-section-nav="overview"]').click();
  const goal = page.locator('.rs-root [data-ff-goal]');
  await expect(goal).toHaveValue('Unsent Home goal');
  await page.locator('.rs-root [data-ff-goal-retry]').click();
  await expect.poll(saved).toBe('Unsent Home goal');
  await paper();
  await expect(goal).toBeFocused();
  await expect(goal).toHaveValue(/^Read .+/);
  expect(await saved()).toBe(await goal.inputValue());
  expect(pageErrors).toEqual([]);
});

test('Quick Capture confirms Home, board and note writes before success or points', async ({ page, pageErrors }) => {
  await boot(page);
  const line = 'Verify @methods before the review';
  const editor = page.locator('#qcm-editor');
  const task = page.locator('#qcm-to-todo');
  const note = page.locator('#qcm-to-obsidian');
  const result = page.locator('#qcm-result');
  const capture = () => page.evaluate((text) => {
    const get = (key: string) => JSON.parse(localStorage.getItem(key) ?? '{}');
    const home = get('folio_home_hub_v10');
    const suite = get('folio_knowledge_suites_v1');
    const days = get('folio_focus_productivity_v10').dailyActivityByYmd ?? {};
    const tasks = home.todos?.filter((t: { text: string }) => t.text === text) ?? [];
    const dbs = suite.notion?.databases ?? [];
    const rows = dbs.flatMap((db: { rows: unknown[] }) => db.rows).filter((row: { cells: { title: string } }) => row.cells.title === text);
    const notes = suite.obsidian?.notes?.filter((n: { body: string }) => n.body.includes(text)) ?? [];
    return {
      tasks: tasks.length, rows: rows.length, notes: notes.length,
      points: (Object.values(days) as number[]).reduce((a, b) => a + b, 0),
    };
  }, line);
  await page.keyboard.press('Alt+n');
  await editor.fill(line);
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  await denyWrites(page, 'folio_home_hub_v10');
  await task.click();
  await expect(result).toContainText('Task not saved on Home');
  await expect(editor).toHaveValue(line);
  expect(await capture()).toEqual({ tasks: 0, rows: 0, notes: 0, points: 0 });
  await allowWrites(page);

  await denyWrites(page, 'folio_knowledge_suites_v1');
  await task.click();
  await expect(result).toContainText('The board copy failed');
  await expect(task).toHaveText('Retry board copy');
  expect(await capture()).toEqual({ tasks: 1, rows: 0, notes: 0, points: 0 });
  await note.click();
  await expect(result).toContainText('Note not saved');
  await expect(editor).toHaveValue(line);
  expect(await capture()).toEqual({ tasks: 1, rows: 0, notes: 0, points: 0 });
  expectAccessible(await audit(page), 'Quick Capture failure');
  await allowWrites(page);
  await task.click();
  await expect(result).toContainText('Added to Home and the board');
  await expect.poll(capture).toEqual({ tasks: 1, rows: 1, notes: 0, points: 1 });
  await note.click();
  await expect(editor).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  expect(await capture()).toEqual({ tasks: 1, rows: 1, notes: 1, points: 3 });
  expect(pageErrors).toEqual([]);
});

test('Quick Capture distinguishes lock denial from a lost receipt after durable storage', async ({ page, pageErrors }) => {
  await boot(page);
  const editor = page.locator('#qcm-editor');
  const note = page.locator('#qcm-to-obsidian');
  const count = () => page.evaluate(() => {
    const suite = JSON.parse(localStorage.getItem('folio_knowledge_suites_v1') ?? '{}');
    return suite.obsidian?.notes?.length ?? 0;
  });
  await page.keyboard.press('Alt+n');
  await editor.fill('Preserve this exact note');
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  await page.evaluate(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, version) => {
      if (name === 'folio-home-knowledge-writes') throw new DOMException('IndexedDB unavailable', 'SecurityError');
      return open(name, version);
    };
    window.addEventListener('permit-but-drop-receipt', () => {
      indexedDB.open = open;
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        if (key === 'lock' && ['folio-home-knowledge-writes', 'folio-focus-activity'].includes(this.transaction.db.name)) {
          throw new DOMException('Receipt quota', 'QuotaExceededError');
        }
        return put.call(this, value, key);
      };
    }, { once: true });
  });
  await note.click();
  await expect(page.locator('#qcm-result')).toContainText('Note not saved');
  await expect(editor).toHaveValue('Preserve this exact note');
  expect(await count()).toBe(0);
  await page.evaluate(() => window.dispatchEvent(new Event('permit-but-drop-receipt')));
  await note.click();
  await expect(editor).toHaveCount(0);
  expect(await count()).toBe(1);
  await expect(page.getByRole('img', { name: /2 activity points from/ })).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

test('Quick Capture retries only the failed task point, never either destination', async ({ page, pageErrors }) => {
  await boot(page);
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-editor').fill('Read the appendix');
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  const send = page.locator('#qcm-to-todo');
  const saved = () => page.evaluate(() => {
    const get = (key: string) => JSON.parse(localStorage.getItem(key) ?? '{}');
    const rows = get('folio_knowledge_suites_v1').notion.databases.flatMap((d: { rows: unknown[] }) => d.rows);
    const tasks = get('folio_home_hub_v10').todos;
    const days = get('folio_focus_productivity_v10').dailyActivityByYmd ?? {};
    return [tasks.length, rows.length, (Object.values(days) as number[]).reduce((a, b) => a + b, 0)];
  });
  await denyWrites(page, 'folio_focus_productivity_v10');
  const retry = page.locator('[data-retry-credit=task]');
  for (let i = 0; i < 2; i++) {
    await (i ? retry : send).click();
    await expect(page.locator('#qcm-result')).toContainText('Task saved on Home and on the board. Retry activity only');
    await expect(retry).toHaveText('Retry task activity only');
    await expect(send).toBeDisabled();
    expect(await saved()).toEqual([1, 1, 0]);
  }
  await allowWrites(page);
  await page.locator('#qcm-insert-cite').selectOption({ index: 1 });
  await expect(send).toHaveText('Add to Home and Publication & R&R Pipeline');
  await retry.click();
  await expect(page.locator('#qcm-result')).toHaveText('Activity recorded for the saved task.');
  expect(await saved()).toEqual([1, 1, 1]);
  await expect(page.getByRole('img', { name: /1 activity point from/ })).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

test('one focus clock survives reload, pauses, and credits exactly once across windows', async ({ page, pageErrors, context }) => {
  await page.clock.install({ time: new Date(2026, 11, 10, 12, 0) });
  await boot(page);
  const panel = page.locator('[data-hub-card="quotes"]');
  const toggle = panel.locator('#sp-pomo-toggle');
  const timer = panel.getByRole('timer');
  await panel.getByRole('textbox', { name: 'Focus sprint goal' }).fill('Check the evidence for the first claim');
  await panel.getByRole('button', { name: '10m' }).click();
  await expect(timer).toHaveText('10:00');
  await panel.locator('.ff-settings summary').click();
  await panel.getByLabel('Focus (min)').fill('1');
  await panel.getByLabel('Break (min)').fill('2');
  await panel.getByLabel('Daily goal (min)').fill('70');
  await panel.getByRole('button', { name: 'Save settings' }).click();
  await expect(timer).toHaveText('01:00');
  await page.clock.pauseAt(new Date(2026, 11, 10, 12, 2));
  await toggle.click();
  await expect(toggle).toHaveText('Pause');
  await page.keyboard.press('Shift+F1');
  await expect(page.locator('.dtl-tab.active').first()).toContainText('Configuration');
  await page.clock.fastForward(17_000);
  await page.keyboard.press('F1');
  await expect(page.locator('.dtl-tab.active').first()).toContainText('Home');
  await expect(timer).toHaveText('00:43');
  await toggle.click();
  await expect(toggle).toHaveText('Resume');
  await page.clock.fastForward(3 * 60_000);
  await page.reload();
  await expect(toggle).toHaveText('Resume');
  await expect(timer).toHaveText('00:43');
  await expect(panel.getByRole('textbox', { name: 'Focus sprint goal' })).toHaveValue('Check the evidence for the first claim');
  const viewer = await context.newPage();
  const viewerErrors: string[] = [];
  viewer.on('pageerror', (error) => viewerErrors.push(error.message));
  await viewer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await viewer.goto('/');
  await expect(viewer.locator('#sp-pomo-toggle')).toHaveText('Resume');
  await toggle.click();
  await expect(viewer.locator('#sp-pomo-toggle')).toHaveText('Pause');
  await page.keyboard.press('Alt+n');
  const scratchpad = page.locator('#qcm-editor');
  await expect(scratchpad).toBeVisible();
  await viewer.getByRole('textbox', { name: 'Focus sprint goal' }).fill('Write the alternative explanation');
  await page.clock.fastForward(4 * 60_000);
  for (const tab of [page, viewer]) {
    const area = tab.locator('[data-hub-card="quotes"]');
    await expect(area.getByRole('timer')).toHaveText('02:00');
    await expect(area.locator('.ff-today')).toContainText('1 / 70 min');
    await expect(area.locator('.ff-today')).toContainText('1 session');
    await expect(area.locator('.ff-week li')).toHaveCount(7);
    await expect(area.locator('.ff-week li').last()).toHaveAttribute('aria-label', /, 1 minute$/);
    await expect(tab.getByRole('img', { name: /3 activity points from/ })).toHaveCount(1);
  }
  // Saving a previously opened scratchpad must preserve the other window's goal and the timer pulse.
  await scratchpad.fill('Does the same mechanism hold in smaller firms?');
  await page.locator('#qcm-done').click();
  await expect(viewer.getByRole('textbox', { name: 'Focus sprint goal' })).toHaveValue('Write the alternative explanation');
  await viewer.close();
  await toggle.click();
  await expect(toggle).toHaveText('Pause');
  await page.clock.fastForward(2 * 60_000);
  await expect(timer).toHaveText('01:00');
  await expect(panel.locator('.ff-today')).toContainText('1 / 70 min');
  await page.reload();
  await expect(timer).toHaveText('01:00');
  await expect(panel.locator('#sp-sprint-intention')).toHaveValue('Write the alternative explanation');
  await expect(page.getByRole('img', { name: /3 activity points from/ })).toHaveCount(1);
  await page.keyboard.press('Alt+n');
  await expect(scratchpad).toHaveValue('Does the same mechanism hold in smaller firms?');
  await expect(panel.locator('.ff-week figcaption')).toContainText('1 min');
  expect(viewerErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('two windows without Web Locks credit once while goal, volume and scratchpad change', async ({ page, context, pageErrors }) => {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined });
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'folio_focus_productivity_v10') throw new DOMException('Full', 'QuotaExceededError');
      write.call(this, key, value);
    };
  });
  await page.clock.install({ time: new Date(2026, 11, 10, 11, 0) });
  await boot(page);
  await page.locator('[data-lib-charts]').first().click();
  const weekly = page.locator('[data-library-weekly-activity]');
  await expect(weekly.locator('[data-weekly-activity-empty]')).toHaveCount(1);
  // Detect an unintended whole-Home redraw as well as stale chart data.
  await weekly.evaluate((element) => element.setAttribute('data-chart-before', 'yes'));
  await page.locator('#sp-pomo-toggle').click();
  await expect(page.locator('#sp-pomo-toggle')).toHaveText('Pause');
  const other = await context.newPage();
  const errors: string[] = [];
  other.on('pageerror', (error) => errors.push(error.message));
  await other.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await other.goto('/');
  await expect(other.locator('#sp-pomo-toggle')).toHaveText('Pause');
  await page.keyboard.press('Alt+n');
  await Promise.all([
    page.locator('#qcm-editor').fill('Draft from window A'),
    other.locator('#sp-sprint-intention').fill('Goal from window B'),
    other.locator('[data-ff-vol]').evaluate((element: HTMLInputElement) => {
      element.value = '0';
      element.dispatchEvent(new Event('change', { bubbles: true }));
    }),
    page.clock.fastForward(26 * 60_000),
  ]);
  for (const tab of [page, other]) {
    await expect(tab.locator('[data-ff-vol]')).toHaveValue('0');
    await expect(tab.locator('[data-hub-card="quotes"] .ff-today')).toContainText('25 / 60 min');
    await expect(tab.getByRole('img', { name: /3 activity points from/ })).toHaveCount(1);
  }
  await expect(weekly.getByRole('img', { name: '3 activity points in the last 7 days' })).toHaveCount(1);
  await expect(weekly.locator('[data-weekly-activity-empty]')).toHaveCount(0);
  await expect(weekly).toHaveAttribute('data-chart-before', 'yes');
  await other.close();
  await page.reload();
  await expect(page.locator('[data-ff-vol]')).toHaveValue('0');
  await expect(page.locator('#sp-sprint-intention')).toHaveValue('Goal from window B');
  await page.keyboard.press('Alt+n');
  await expect(page.locator('#qcm-editor')).toHaveValue('Draft from window A');
  expect([...errors, ...pageErrors]).toEqual([]);
});

test('focus music is opt-in, can be silenced and stops at completion', async ({ page, pageErrors, externalRequests }) => {
  await page.clock.install({ time: new Date(2026, 11, 10, 9, 0) });
  await boot(page);
  const panel = page.locator('[data-hub-card="quotes"]');
  const play = panel.locator('[data-ff-play]');
  const volume = panel.getByRole('slider', { name: 'Sound volume' });
  await panel.locator('.ff-settings summary').click();
  await panel.getByLabel('Focus (min)').fill('1');
  await expect(panel.getByLabel('Stop sound when the timer finishes')).toBeChecked();
  await panel.getByRole('button', { name: 'Save settings' }).scrollIntoViewIfNeeded();
  expectAccessible(await audit(page), 'Timer settings');
  await panel.getByRole('button', { name: 'Save settings' }).click();
  await volume.press('Home');
  await expect(volume).toHaveValue('0');
  await expect(play).toHaveText('Play');
  await play.click();
  await expect(play).toHaveText('Stop');
  await panel.getByRole('combobox', { name: 'Background sound' }).selectOption('low_tide');
  await expect(play).toHaveText('Play');
  await play.click();
  await expect(play).toHaveText('Stop');
  await page.reload();
  await expect(play).toHaveText('Play');
  await expect(volume).toHaveValue('0');
  await expect(panel.getByRole('combobox', { name: 'Background sound' })).toHaveValue('low_tide');
  await play.click();
  await expect(play).toHaveText('Stop');
  await panel.locator('#sp-pomo-toggle').click();
  await expect(panel.locator('#sp-pomo-toggle')).toHaveText('Pause');
  await page.clock.fastForward(61_000);
  await expect(play).toHaveText('Play');
  await expect(panel.getByRole('timer')).toHaveText('05:00');
  await panel.getByRole('group', { name: 'Break duration' }).getByRole('button', { name: '15m' }).click();
  await expect(panel.getByRole('timer')).toHaveText('15:00');
  await panel.locator('.ff-week').scrollIntoViewIfNeeded();
  expectAccessible(await audit(page), 'Focus timer and weekly minutes');
  await panel.locator('.ff-settings summary').click();
  await panel.getByLabel('Stop sound when the timer finishes').uncheck();
  await panel.getByRole('button', { name: 'Save settings' }).click();
  await play.click();
  await expect(play).toHaveText('Stop');
  await panel.locator('#sp-pomo-toggle').click();
  await expect(panel.locator('#sp-pomo-toggle')).toHaveText('Pause');
  await page.clock.fastForward(16 * 60_000);
  await expect(panel.getByRole('timer')).toHaveText('01:00');
  await expect(play).toHaveText('Stop');
  await play.click();
  await expect(play).toHaveText('Play');
  expect(externalRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('a failed save keeps drafts and a retryable completion through Home redraws', async ({ page, pageErrors }) => {
  await page.clock.install({ time: new Date(2026, 11, 10, 10, 0) });
  await boot(page);
  const panel = page.locator('[data-hub-card="quotes"]');
  const goal = panel.locator('#sp-sprint-intention');
  const toggle = panel.locator('#sp-pomo-toggle');
  await panel.getByRole('button', { name: '10m' }).click();
  await toggle.click();
  await expect(toggle).toHaveText('Pause');
  await denyWrites(page, 'folio_focus_goal_v1', 'folio_focus_sessions_v1');
  await goal.fill('Review the exclusions');
  await expect(panel.locator('[data-ff-goal-error]')).toBeVisible();
  await panel.locator('#sp-q-shuffle').click();
  await expect(goal).toHaveValue('Review the exclusions');
  await page.clock.fastForward(12 * 60_000);
  await expect(toggle).toHaveText('Retry save');
  await expect(panel.locator('.ff-today')).toContainText('0 sessions');
  await allowWrites(page);
  await goal.fill('Review the exclusions again');
  await expect(panel.locator('[data-ff-goal-error]')).toBeHidden();
  await toggle.click();
  await expect(panel.locator('.ff-today')).toContainText('10 / 60 min');
  await page.reload();
  await expect(panel.locator('.ff-today')).toContainText('1 session');
  await expect(goal).toHaveValue('Review the exclusions again');
  expect(pageErrors).toEqual([]);
});

test('a failed volume save never unmutes a playing audio graph, even after a redraw', async ({ page, pageErrors }) => {
  await boot(page);
  const panel = page.locator('[data-hub-card="quotes"]');
  const volume = panel.getByRole('slider', { name: 'Sound volume' });
  await page.evaluate(() => {
    const create = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function () {
      const gain = create.call(this);
      Object.assign(window, { __focusTestGain: gain.gain });
      return gain;
    };
  });
  const gain = () => page.evaluate(() => (window as Window & { __focusTestGain?: AudioParam }).__focusTestGain?.value);
  await panel.locator('[data-ff-play]').click();
  await expect(panel.locator('[data-ff-play]')).toHaveText('Stop');
  expect(await gain()).toBeGreaterThan(0);
  await denyWrites(page, 'folio_focus_preferences_v1');
  await volume.press('Home');
  const retry = panel.getByRole('button', { name: 'Retry saving volume' });
  await expect(retry).toBeVisible();
  expect(await gain()).toBe(0);
  await panel.locator('#sp-q-shuffle').click();
  await expect(retry).toBeVisible();
  await expect(volume).toHaveValue('0');
  expect(await gain()).toBe(0);
  await allowWrites(page);
  await retry.click();
  await expect(retry).toBeHidden();
  expect(await gain()).toBe(0);
  await page.reload();
  await expect(volume).toHaveValue('0');
  await expect(panel.locator('[data-ff-play]')).toHaveText('Play');
  expect(pageErrors).toEqual([]);
});

test('scratchpad retains a failed draft through every close path and retries the same text', async ({ page, pageErrors }) => {
  await boot(page);
  await denyWrites(page, 'folio_focus_scratchpad_v1');
  const editor = page.locator('#qcm-editor');
  const draft = 'Compare measurement windows.\nKeep the paragraph below.\n';
  const retry = page.locator('#qcm-retry');
  await page.keyboard.press('Alt+n');
  await editor.fill(draft);
  await expect(retry).toBeVisible();
  for (const dismiss of [
    () => page.locator('#qcm-done').click(),
    () => page.locator('#qcm-close').click(),
    () => page.keyboard.press('Escape'),
    () => page.locator('#folio-quick-capture-modal').click({ position: { x: 2, y: 2 } }),
    // The global keyboard handler blocks background shortcuts during a modal. Reinvoke
    // the shell's Quick Capture action directly to exercise its toggle-closed path.
    () => page.locator('#sb-quicknote-btn').dispatchEvent('click'),
  ]) {
    await dismiss();
    await expect(editor).toHaveCount(0);
    await page.keyboard.press('Alt+n');
    await expect(editor).toHaveValue(draft);
    await expect(retry).toBeVisible();
  }
  await allowWrites(page);
  await retry.click();
  await expect(retry).toBeHidden();
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await page.keyboard.press('Alt+n');
  await expect(editor).toHaveValue(draft);
  expect(pageErrors).toEqual([]);
});

test('scratchpad protects both versions in a stale editor, on retry, and after dismissing a draft', async ({ page, context, pageErrors }) => {
  await boot(page);
  const other = await context.newPage();
  const errors: string[] = [];
  other.on('pageerror', (error) => errors.push(error.message));
  await other.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await other.goto('/');
  await expect(other.locator('.qiqqa-statusbar')).toBeVisible();
  const editor = page.locator('#qcm-editor');
  const saved = page.getByRole('textbox', { name: 'Saved version' });
  const retry = page.locator('#qcm-retry');
  const stored = (tab = page) => tab.evaluate(() => JSON.parse(localStorage.getItem('folio_focus_scratchpad_v1')!));
  const writeOther = async (text: string) => {
    await other.locator('#qcm-editor').fill(text);
    await expect.poll(() => stored()).toBe(text);
  };
  await page.keyboard.press('Alt+n');
  await editor.fill('Initial notes');
  await expect.poll(() => stored(other)).toBe('Initial notes');
  await other.keyboard.press('Alt+n');
  await expect(other.locator('#qcm-editor')).toHaveValue('Initial notes');
  await writeOther('A new reference');
  await editor.fill('A new idea');
  await expect(saved).toHaveValue('A new reference');
  await expect(editor).toHaveValue('A new idea');
  expect(await stored()).toBe('A new reference');
  expectAccessible(await audit(page), 'Scratchpad conflict');
  // Even explicit resolution cannot clobber a third version that has not yet been reviewed.
  await writeOther('Two references');
  await page.locator('#qcm-append').click();
  await expect(saved).toHaveValue('Two references');
  expect(await stored()).toBe('Two references');
  await page.locator('#qcm-append').click();
  await expect(editor).toHaveValue('Two references\n\nA new idea');
  await expect(saved).toBeHidden();
  await other.locator('#qcm-done').click();
  await expect.poll(() => stored(other)).toBe('Two references\n\nA new idea');
  await other.keyboard.press('Alt+n');
  await expect(other.locator('#qcm-editor')).toHaveValue('Two references\n\nA new idea');
  // A storage failure can leave a pending draft in an open editor.
  await denyWrites(page, 'folio_focus_scratchpad_v1');
  await editor.fill('A pending edit');
  await expect(retry).toBeVisible();
  await writeOther('Another reference');
  await allowWrites(page);
  await retry.click();
  await expect(saved).toHaveValue('Another reference');
  await expect(editor).toHaveValue('A pending edit');
  expect(await stored()).toBe('Another reference');
  await page.locator('#qcm-use-saved').click();
  await expect(editor).toHaveValue('Another reference');
  // Closing a failed draft must preserve its original saved base and latest local edit.
  await denyWrites(page, 'folio_focus_scratchpad_v1');
  await editor.fill('A retained edit');
  await expect(retry).toBeVisible();
  await page.locator('#qcm-done').click();
  await writeOther('Updated elsewhere');
  await allowWrites(page);
  await page.keyboard.press('Alt+n');
  await expect(editor).toHaveValue('A retained edit');
  await expect(saved).toHaveValue('Updated elsewhere');
  expect(await stored()).toBe('Updated elsewhere');
  await page.locator('#qcm-use-draft').click();
  await expect.poll(() => stored(other)).toBe('A retained edit');
  await expect(saved).toBeHidden();
  await other.close();
  expect([...errors, ...pageErrors]).toEqual([]);
});

test('Quick Capture never recreates a Home task changed before retrying its board copy', async ({ page, pageErrors }) => {
  await boot(page);
  await page.keyboard.press('Alt+n');
  const editor = page.locator('#qcm-editor');
  const task = page.locator('#qcm-to-todo');
  await editor.fill('Original task');
  await denyWrites(page, 'folio_knowledge_suites_v1');
  await task.click();
  await expect(task).toHaveText('Retry board copy');
  await allowWrites(page);
  await page.evaluate(() => {
    const key = 'folio_home_hub_v10';
    const hub = JSON.parse(localStorage.getItem(key)!);
    hub.todos[0].text = 'Another window edited this task';
    localStorage.setItem(key, JSON.stringify(hub));
  });
  await task.click();
  await expect(page.locator('#qcm-result')).toContainText('The Home task changed');
  await expect(editor).toHaveValue('Original task');
  const tasks = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('folio_home_hub_v10')!).todos.map((t: { text: string }) => t.text));
  expect(tasks).toEqual(['Another window edited this task']);
  expect(pageErrors).toEqual([]);
});

test('Quick Capture in the knowledge suite retains failed notes, board tasks and flashcard input', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Notion');
  const input = page.locator('#fks-quick-input');
  const destination = page.locator('#fks-quick-kind');
  const key = 'folio_knowledge_suites_v1';
  const counts = () => page.evaluate((store) => {
    const suite = JSON.parse(localStorage.getItem(store)!);
    const rows = suite.notion.databases.flatMap((db: { rows: unknown[] }) => db.rows);
    return [suite.obsidian.notes.length, rows.length, suite.anki.cards.length];
  }, key);
  await expect(input).toBeVisible();
  const expected = await counts();
  for (const [index, kind] of ['fleeting_note', 'kanban_task', 'anki_card'].entries()) {
    const text = `Recover this ${kind}`;
    await destination.selectOption(kind);
    await input.fill(text);
    await denyWrites(page, key);
    await input.press('Enter');
    await expect(page.locator('#fks-quick-submit')).toBeEnabled();
    await expect(input).toHaveValue(text);
    expect(await counts()).toEqual(expected);
    await allowWrites(page);
    await input.press('Enter');
    expected[index]++;
    await expect.poll(counts).toEqual(expected);
    await expect(input).toHaveValue('');
  }
  expect(pageErrors).toEqual([]);
});

test('a late settings save leaves the volume slider focused and preserves newer form edits', async ({ page, pageErrors }) => {
  await boot(page);
  const panel = page.locator('[data-hub-card="quotes"]');
  const detail = panel.locator('.ff-settings');
  const volume = panel.getByRole('slider', { name: 'Sound volume' });
  const minutes = panel.getByLabel('Focus (min)');
  const save = panel.getByRole('button', { name: 'Save settings' });
  const hold = () => page.evaluate(() => new Promise<void>((resolve, reject) => {
    void navigator.locks.request('folio-focus-timer', () => new Promise<void>((release) => {
      window.addEventListener('release-focus-save', () => release(), { once: true });
      resolve();
    })).catch(reject);
  }));
  const release = () => page.evaluate(() => window.dispatchEvent(new Event('release-focus-save')));
  const persisted = () => page.evaluate(() => JSON.parse(localStorage.getItem('folio_focus_preferences_v1') ?? '{}'));
  await detail.locator('summary').click();
  await minutes.fill('11');
  await hold();
  await save.click();
  await volume.focus();
  await release();
  await expect(detail).not.toHaveAttribute('open');
  await expect(volume).toBeFocused();
  await page.keyboard.press('Home');
  await expect(volume).toHaveValue('0');
  await expect.poll(persisted).toMatchObject({ volume: 0, focusMinutes: 11 });

  await detail.locator('summary').click();
  await minutes.fill('17');
  await hold();
  await save.click();
  await minutes.fill('19');
  await release();
  await expect.poll(persisted).toMatchObject({ focusMinutes: 17 });
  await expect(minutes).toBeVisible();
  await expect(minutes).toHaveValue('19');
  await save.click();
  await expect.poll(persisted).toMatchObject({ volume: 0, focusMinutes: 19 });
  expect(pageErrors).toEqual([]);
});
