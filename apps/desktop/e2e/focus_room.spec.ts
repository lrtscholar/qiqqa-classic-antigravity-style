import type { Page } from '@playwright/test';
import { audit, boot, clickToolbarButton, expect, expectAccessible, test } from './fixtures';

const room = (page: Page) => page.locator('dialog.ff-room[open]');
async function enter(page: Page) {
  const button = page.locator('[data-ff-room]').first();
  await button.click();
  await expect(room(page)).toBeVisible();
  await expect(room(page).locator('[data-ff-toggle]')).toBeFocused();
  return button;
}

// PCM fixtures are generated in memory. No network, microphone, media
// library, user files or permissions are needed to exercise a real decoder.
function track(name: string, seconds: number) {
  const rate = 16000, samples = Math.round(rate * seconds);
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) buffer.writeInt16LE(Math.round(1400 * Math.sin(i * Math.PI * 440 / rate)), 44 + i * 2);
  return { name, mimeType: 'audio/wav', buffer };
}

test('one room and Home clock, keyboard exit, panel toggle, settings and layout changes', async ({ page, pageErrors, externalRequests }) => {
  await boot(page);
  const trigger = await enter(page);
  const ui = room(page);
  await expect(ui.getByRole('timer')).toHaveText('25:00');
  expectAccessible(await audit(page), 'Focus room');
  await ui.locator('[data-ff-goal]').fill('Reconcile the competing explanations');
  await expect(page.locator('#sp-sprint-intention')).toHaveValue('Reconcile the competing explanations');
  const reminder = ui.locator('[data-ff-goal-display]');
  await expect(reminder).toBeHidden();
  await ui.getByLabel('Show goal beside the timer').check();
  await expect(reminder).toHaveText('Reconcile the competing explanations');
  await ui.locator('summary').click();
  await ui.getByLabel('Focus (min)').fill('180');
  await ui.getByLabel('Daily goal (min)').fill('0');
  await ui.getByRole('button', { name: 'Save settings' }).click();
  await expect(ui.getByRole('timer')).toHaveText('180:00');
  await expect(ui.locator('[data-fr-progress]')).toBeHidden();
  await ui.locator('[data-ff-toggle]').click();
  await expect(ui.locator('[data-ff-toggle]')).toHaveText('Pause');
  await expect(page.locator('#sp-pomo-toggle')).toHaveText('Pause');
  await expect.poll(() => ui.locator('[data-ff-ring]').getAttribute('stroke-dashoffset').then(Number)).toBeGreaterThan(0);
  await ui.getByRole('button', { name: 'Hide panel' }).click();
  await expect(ui.locator('#fr-tools')).toBeHidden();
  await page.keyboard.press('Control+k');
  await expect(page.locator('#qcp-input')).toHaveCount(0);
  await ui.getByRole('combobox', { name: 'Scenery' }).selectOption('night');
  expectAccessible(await audit(page), 'Quiet clock');
  await page.keyboard.press('Escape');
  await expect(ui).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.locator('#sp-pomo-toggle')).toHaveText('Pause');
  await page.locator('#sp-pomo-toggle').click();
  await expect(page.locator('#sp-pomo-toggle')).toHaveText('Resume');
  await enter(page);
  await expect(ui.locator('[data-ff-toggle]')).toHaveText('Resume');
  await expect(ui.getByRole('combobox', { name: 'Scenery' })).toHaveValue('night');
  await expect(reminder).toBeVisible();
  await reminder.click();
  await expect(ui.locator('[data-ff-goal]')).toBeFocused();
  await ui.getByLabel('Show goal beside the timer').uncheck();
  await expect(reminder).toBeHidden();
  await ui.locator('[data-ff-reset]').click();
  await ui.getByRole('button', { name: 'Break', exact: true }).click();
  await expect(ui.getByRole('timer')).toHaveText('05:00');
  await ui.getByRole('combobox', { name: 'Scenery' }).selectOption('plain');
  await expect(ui.locator('.fr-scene')).toBeHidden();
  await page.setViewportSize({ width: 360, height: 630 });
  await ui.locator('[data-fr-days="28"]').click();
  await expect(ui.locator('[data-fr-day]')).toHaveCount(28);
  expectAccessible(await audit(page), 'Narrow calendar');
  await expect.poll(() => ui.locator('.fr-layout').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await ui.getByRole('button', { name: 'Close focus room' }).click();
  await expect(trigger).toBeFocused();
  expect(externalRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('history distinguishes completed minutes from undated sessions, with keyboard day and week inspection', async ({ page, pageErrors }) => {
  await page.clock.install({ time: new Date(2026, 2, 10, 12, 0) });
  await page.addInitScript(() => localStorage.setItem('folio_focus_sessions_v1', JSON.stringify({
    focusMinutes: 25, breakMinutes: 5, dailyTarget: 55, volume: 0.25, sound: 'quiet_keys', stopAtEnd: true,
    days: {
      '2026-02-10': { count: 3, minutes: 85 }, '2026-03-03': { count: 2, minutes: 55 },
      '2026-03-04': { count: 1, minutes: 15 }, '2026-03-09': { count: 1, minutes: 40 },
      '2026-03-10': { count: 2, minutes: 60 },
    },
    undated: { count: 5, minutes: 105 },
  })));
  await boot(page);
  await enter(page);
  const ui = room(page);
  await expect(ui.locator('[data-fr-progress]')).toHaveAttribute('aria-valuetext', '60 of 55 minutes');
  await expect(ui.locator('[data-fr-summary]')).toContainText('1h 55m');
  await expect(ui.locator('[data-fr-compare]')).toContainText('1h more');
  await expect(ui.locator('[data-fr-undated]')).toContainText('1h 45m');
  const today = ui.locator('[data-fr-day="2026-03-10"]');
  await expect(today).toHaveAttribute('aria-pressed', 'true');
  await today.press('ArrowLeft');
  await expect(ui.locator('[data-fr-details]')).toContainText('40 min');
  await ui.locator('[data-fr-days="28"]').click();
  await expect(ui.locator('[data-fr-summary]')).toContainText('2h 50m');
  await expect(ui.locator('[data-fr-compare]')).toContainText('1h 25m more');
  await expect(ui.locator('[data-fr-day="2026-03-09"]')).toHaveAttribute('aria-pressed', 'true');
  await today.press('End');
  await page.keyboard.press('ArrowUp');
  await expect(ui.locator('[data-fr-day="2026-03-03"]')).toBeFocused();
  await expect(ui.locator('[data-fr-details]')).toContainText('55 min');
  await page.keyboard.press('Home');
  await expect(ui.locator('[data-fr-day="2026-02-11"]')).toBeFocused();
  await page.keyboard.press('End');
  await expect(today).toBeFocused();
  expectAccessible(await audit(page), 'Focus calendar');
  expect(pageErrors).toEqual([]);
});

test('local queue plays only on request, meters real audio, seeks and forgets all file handles on clear', async ({ page, externalRequests, pageErrors }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    const urls = new Set<string>();
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      const result = create(blob);
      if (blob instanceof File && blob.type.startsWith('audio/')) urls.add(result);
      return result;
    };
    URL.revokeObjectURL = (url) => { urls.delete(url); revoke(url); };
    Object.defineProperty(window, 'openMusicURLs', { get: () => urls.size });
  });
  const count = () => page.evaluate(() => (window as unknown as { openMusicURLs: number }).openMusicURLs);
  await boot(page);
  await enter(page);
  const ui = room(page);
  const play = ui.locator('[data-ff-play]');
  const seek = ui.locator('[data-fr-seek]');
  const name = 'Unpublished draft <img src=x>.wav';
  await ui.locator('[data-fr-files]').setInputFiles([track(name, 45), track('Second.wav', 45)]);
  await expect(ui.locator('[data-fr-queue] option')).toHaveCount(2);
  await expect(ui.locator('[data-fr-queue] option').first()).toHaveText('1 · ' + name);
  await expect(ui.locator('img')).toHaveCount(0);
  await expect(ui.locator('[data-ff-track]')).toHaveValue('local_file');
  await expect(play).toHaveText('Play');
  await expect(seek).toBeDisabled();
  expect(await count()).toBe(0);
  await play.click();
  await expect(play).toHaveText('Pause');
  await expect(ui.locator('[data-fr-total]')).toHaveText('0:45');
  await expect.poll(count).toBe(1);
  await expect.poll(() => ui.locator('[data-fr-meter] rect').evaluateAll((marks) =>
    marks.some((m) => Number(m.getAttribute('height')) > 0))).toBe(true);
  await ui.getByLabel('Show levels').uncheck();
  await expect(ui.locator('[data-fr-meter]')).toBeHidden();
  await expect(play).toHaveText('Pause');
  await seek.evaluate((input: HTMLInputElement) => {
    input.value = '21';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await play.click();
  await expect(play).toHaveText('Resume');
  await expect.poll(count).toBe(0);
  expect(await seek.evaluate((input: HTMLInputElement) => input.valueAsNumber)).toBeGreaterThanOrEqual(20.9);
  await play.click();
  await expect.poll(count).toBe(1);
  await expect(ui.locator('[data-fr-total]')).toHaveText('0:45');
  await expect.poll(() => seek.evaluate((input: HTMLInputElement) => input.valueAsNumber)).toBeGreaterThan(21.1);
  await ui.locator('[data-fr-next]').click();
  await expect(ui.locator('[data-fr-queue]')).toHaveValue('1');
  await expect(ui.locator('[data-fr-total]')).toHaveText('0:45');
  expect(await count()).toBe(1);
  await ui.locator('[data-fr-loop]').check();
  await ui.locator('[data-fr-next]').click();
  await expect(ui.locator('[data-fr-queue]')).toHaveValue('0');
  await expect(play).toHaveText('Pause');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(ui.getByLabel('Show levels')).toBeDisabled();
  expectAccessible(await audit(page), 'Local playback');
  await page.keyboard.press('Escape');
  await expect(ui).toHaveCount(0);
  await expect(page.locator('[data-ff-play]')).toHaveText('Pause');
  await page.locator('[data-ff-play]').click();
  await expect.poll(count).toBe(0);
  await enter(page);
  await expect(ui.locator('[data-fr-queue] option')).toHaveCount(2);
  await play.click();
  await ui.locator('[data-fr-clear]').click();
  await expect(ui.locator('[data-fr-local]')).toBeHidden();
  await expect(ui.locator('[data-fr-add]')).toBeFocused();
  await expect.poll(count).toBe(0);
  await expect(play).toHaveText('Play');
  await expect(ui.locator('[data-ff-track]')).toHaveValue('quiet_keys');
  const persisted = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  expect(persisted).not.toContain('Unpublished draft');
  expect(persisted).not.toContain('Second.wav');
  expect(persisted).not.toContain('local_file');
  await ui.locator('[data-fr-files]').setInputFiles(track('Another.wav', 1));
  await page.reload();
  await enter(page);
  await expect(ui.locator('[data-fr-local]')).toBeHidden();
  await expect(play).toHaveText('Play');
  expect(externalRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('a bad track cannot skip into autoplay, a good track advances and the last one stops', async ({ page, pageErrors, externalRequests }) => {
  await boot(page);
  await enter(page);
  const ui = room(page);
  const play = ui.locator('[data-ff-play]');
  const queue = ui.locator('[data-fr-queue]');
  await ui.locator('[data-fr-files]').setInputFiles([
    { name: 'blocked.m3u8', mimeType: 'audio/x-mpegurl', buffer: Buffer.from('#EXTM3U\nhttps://example.invalid/song') },
    { name: 'broken.wav', mimeType: 'audio/wav', buffer: Buffer.from('unreadable data') },
    track('First.wav', 0.6), track('Next.wav', 1.9),
  ]);
  await expect(queue.locator('option')).toHaveCount(3);
  await expect(ui.locator('[data-ff-message]')).toContainText('3 of 4');
  await play.click();
  await expect(ui.locator('[data-ff-message]')).toContainText('could not play');
  await expect(play).toHaveText('Play');
  await expect(queue).toHaveValue('0');
  await ui.locator('[data-fr-remove]').click();
  await expect(queue.locator('option')).toHaveCount(2);
  await play.click();
  await expect(queue).toHaveValue('1');
  await expect(play).toHaveText('Play');
  await expect(ui.locator('[data-fr-elapsed]')).toHaveText('0:00');
  expect(pageErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('a Home task can become a Studio goal without silently using a stale or completed task', async ({ page, pageErrors, externalRequests }) => {
  await boot(page);
  const entry = page.locator('#sp-todo-in');
  const first = 'Compare the evidence from two studies';
  const revised = 'Recheck the sampling methods';
  await entry.fill(first);
  await entry.press('Enter');
  await expect(page.locator('[data-hub-card="todos"]')).toContainText(first);
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('.rs-root [data-ff-room]').click();
  const ui = room(page);
  const list = ui.getByRole('combobox', { name: 'Open Home task' });
  await list.selectOption({ label: first });
  await page.evaluate(({ first, revised }) => {
    // Simulate a peer's write before its notification reaches this window.
    const key = 'folio_home_hub_v10';
    const hub = JSON.parse(localStorage.getItem(key)!);
    hub.todos.find((task: { text: string }) => task.text === first).text = revised;
    localStorage.setItem(key, JSON.stringify(hub));
  }, { first, revised });
  await ui.locator('[data-fr-task]').click();
  await expect(ui.locator('[data-ff-message]')).toContainText('Home tasks changed');
  await expect(ui.locator('[data-ff-goal]')).toHaveValue('');
  await list.selectOption({ label: revised });
  await ui.locator('[data-fr-task]').click();
  await expect(ui.locator('[data-ff-goal]')).toHaveValue(revised);
  await expect(ui.locator('[data-ff-message]')).toContainText('Home task stays open');
  await page.keyboard.press('Escape');
  await expect(ui).toHaveCount(0);
  await expect(page.locator('.rs-root [data-ff-goal]')).toHaveValue(revised);
  // F1 selects the current Home view. Switch explicitly to the Classic dashboard.
  await page.locator('[data-classic]').click();
  await expect(page.locator('#sp-sprint-intention')).toHaveValue(revised);
  const tasks = await page.evaluate(() => JSON.parse(localStorage.getItem('folio_home_hub_v10')!).todos);
  const goal = tasks.filter((task: { text: string }) => task.text === revised);
  expect(goal).toHaveLength(1);
  expect(goal[0].done).toBeFalsy();
  expect(externalRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('the music queue keeps working when audio levels are unavailable and stops with the clock', async ({ page, pageErrors }) => {
  await page.clock.install({ time: new Date(2026, 11, 10, 12, 0) });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await boot(page);
  await page.evaluate(() => {
    Object.defineProperty(AudioContext.prototype, 'createAnalyser', { value: undefined });
  });
  await enter(page);
  const ui = room(page);
  const play = ui.locator('[data-ff-play]');
  await ui.locator('[data-fr-files]').setInputFiles([track('Local.wav', 17), track('Next.wav', 1.9)]);
  await play.click();
  await expect(play).toHaveText('Pause');
  await expect(ui.locator('[data-fr-audio-state]')).toHaveText('Levels unavailable');
  await expect(ui.locator('[data-fr-total]')).toHaveText('0:17');
  await expect(ui.locator('[data-fr-elapsed]')).not.toHaveText('0:00');
  await ui.locator('[data-ff-toggle]').click();
  await expect(ui.locator('[data-ff-toggle]')).toHaveText('Pause');
  await ui.locator('[data-fr-quiet]').click();
  await expect(ui.locator('[data-fr-stop]')).toBeVisible();
  await page.clock.fastForward(26 * 60_000);
  await expect(ui.locator('[data-fr-stop]')).toBeHidden();
  await ui.locator('[data-fr-quiet]').click();
  await expect(ui.locator('[data-fr-summary]')).toContainText('25 min');
  await expect(play).toHaveText('Resume');
  await expect(ui.locator('[data-fr-queue]')).toHaveValue('0');
  expect(pageErrors).toEqual([]);
});

test('resizing Home around the room keeps the library legible and the unsent task intact', async ({ page, pageErrors }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await boot(page);
  const draft = page.locator('#sp-todo-in');
  const sidebar = page.locator('#sp-adaptive-stage [data-sidebar-id="start_right"]');
  const rail = sidebar.locator('.q-collapsed-sidebar-rail');
  const wasOpen = await sidebar.locator('.q-resizable-sidebar-box').isVisible();
  await draft.fill('Decide which assumptions need sources');
  await enter(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(rail).toBeVisible();
  const available = () => page.locator('#sp-adaptive-stage .q-adaptive-center-host').evaluate((el) => el.clientWidth);
  await expect.poll(available).toBeGreaterThan(270);
  await page.keyboard.press('Escape');
  await expect(room(page)).toHaveCount(0);
  const library = page.locator('.weblib-banner').first();
  await library.scrollIntoViewIfNeeded();
  await expect(library.locator('.weblib-header-title')).toBeVisible();
  await expect.poll(() => library.locator('.weblib-header-title').evaluate((el) => el.clientWidth)).toBeGreaterThan(120);
  await expect.poll(() => library.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect(draft).toHaveValue('Decide which assumptions need sources');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect.poll(() => sidebar.locator('.q-resizable-sidebar-box').isVisible()).toBe(wasOpen);
  await expect(draft).toHaveValue('Decide which assumptions need sources');
  expect(pageErrors).toEqual([]);
});
