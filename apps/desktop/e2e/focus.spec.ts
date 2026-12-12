import { audit, boot, expect, expectAccessible, test } from './fixtures';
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
