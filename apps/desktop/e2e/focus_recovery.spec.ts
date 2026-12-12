import type { Page } from '@playwright/test';
import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';
import { mockNativeHydration, observeNativeClose } from './native_library_fixture';

async function secondWindow(page: Page, errors: string[]) {
  const other = await page.context().newPage();
  other.on('pageerror', (error) => errors.push(error.message));
  await other.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(other);
  return other;
}

const snapshot = (page: Page) => page.evaluate(() => {
  const suite = JSON.parse(localStorage.getItem('folio_knowledge_suites_v1') ?? '{}');
  const days = JSON.parse(localStorage.getItem('folio_focus_productivity_v10') ?? '{}').dailyActivityByYmd ?? {};
  return {
    view: suite.notion?.databases[0].activeView,
    notes: suite.obsidian?.notes.map((note: { body: string }) => note.body) as string[] ?? [],
    points: Object.values(days).reduce<number>((total, points) => total + Number(points), 0),
  };
});

async function draft(page: Page, text: string) {
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-editor').fill(text);
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
}

test('alternating board views cannot erase simultaneous Alt+N saves in a second window', async ({ page, pageErrors }) => {
  await boot(page);
  const notes = await secondWindow(page, pageErrors);
  await runPaletteAction(page, 'Notion');
  await expect(page.locator('[data-not-view=table]')).toBeVisible();
  await expect.poll(async () => (await snapshot(page)).view).toBeTruthy();
  const initial = await snapshot(page);
  let view = initial.view;
  const expected: string[] = [];
  // No storage mocks. Schedule the two actual controls a few milliseconds apart.
  for (let i = 0; i < 6; i++) {
    const line = `Window capture ${i} · record the alternative argument`;
    await draft(notes, line);
    view = view === 'table' ? 'kanban' : 'table';
    const at = Date.now() + 140;
    const clickAt = (tab: Page, selector: string, when: number) => tab.evaluate(({ selector, when }) =>
      new Promise<void>((resolve) => setTimeout(() => {
        document.querySelector<HTMLElement>(selector)!.click();
        resolve();
      }, Math.max(when - Date.now(), 0))), { selector, when });
    await Promise.all([clickAt(page, `[data-not-view=${view}]`, at), clickAt(notes, '#qcm-to-obsidian', at - 3)]);
    await expect(notes.locator('#qcm-editor')).toHaveCount(0);
    await expect.poll(async () => (await snapshot(page)).view).toBe(view);
    expected.push(line);
  }
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  const after = await snapshot(page);
  expect(after.view).toBe(view);
  expect(after.points).toBe(initial.points + 2 * expected.length);
  expect(after.notes.length).toBe(initial.notes.length + expected.length);
  for (const text of expected) expect(after.notes.filter((body) => body.includes(text))).toHaveLength(1);
  await notes.close();
  expect(pageErrors).toEqual([]);
});

test('a deliberately slow board write still holds exclusion through setItem', async ({ page, pageErrors }) => {
  await boot(page);
  const notes = await secondWindow(page, pageErrors);
  await runPaletteAction(page, 'Notion');
  await expect.poll(async () => (await snapshot(page)).view).toBeTruthy();
  const initial = await snapshot(page);
  const target = initial.view === 'table' ? 'kanban' : 'table';
  const text = 'Slow board write must preserve the entered note';
  await draft(notes, text);
  let writing!: () => void;
  const inWrite = new Promise<void>((resolve) => { writing = resolve; });
  await page.exposeFunction('insideBoardSave', writing);
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'folio_knowledge_suites_v1') {
        Storage.prototype.setItem = save;
        void (window as Window & { insideBoardSave(): Promise<void> }).insideBoardSave();
        const until = performance.now() + 1600;
        while (performance.now() < until) { /* Simulate a synchronous disk stall. */ }
      }
      save.call(this, key, value);
    };
  });
  const boardSave = page.locator(`[data-not-view=${target}]`).click();
  await inWrite;
  await notes.locator('#qcm-to-obsidian').click();
  await boardSave;
  await expect(notes.locator('#qcm-editor')).toHaveCount(0);
  await expect.poll(async () => (await snapshot(page)).view).toBe(target);
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  const after = await snapshot(page);
  expect(after.view).toEqual(target);
  expect(after.points).toBe(initial.points + 2);
  expect(after.notes.filter((body) => body.includes(text))).toHaveLength(1);
  await notes.close();
  expect(pageErrors).toEqual([]);
});

const canLeave = (page: Page) => page.evaluate(() =>
  window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

async function denyStorage(page: Page, keys: string[]) {
  await page.evaluate((denied) => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (denied.includes(key)) throw new DOMException('Test quota', 'QuotaExceededError');
      save.call(this, key, value);
    };
    window.addEventListener('allow-recovery', () => { Storage.prototype.setItem = save; }, { once: true });
  }, keys);
}

test('a pending scratchpad remains guarded after Done through acknowledgement or conflict', async ({ page, pageErrors }) => {
  await boot(page);
  await page.evaluate(() => new Promise<void>((ready) => {
    void navigator.locks.request('folio-focus-quickScratchpad', () => new Promise<void>((release) => {
      window.addEventListener('release-draft', () => release(), { once: true });
      ready();
    }));
  }));
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-editor').fill('Review all primary studies');
  await expect(page.locator('#qcm-wc')).toContainText('Saving');
  await page.locator('#qcm-done').click();
  expect(await canLeave(page)).toBe(false);
  await page.evaluate(() => {
    localStorage.setItem('folio_focus_scratchpad_v1', JSON.stringify('Newer text'));
    window.dispatchEvent(new Event('release-draft'));
  });
  await page.keyboard.press('Alt+n');
  await expect(page.locator('#qcm-use-saved')).toBeVisible();
  await page.locator('#qcm-done').click();
  expect(await canLeave(page)).toBe(false);
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-append').click();
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  await expect.poll(() => canLeave(page)).toBe(true);
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  await page.keyboard.press('Alt+n');
  await expect(page.locator('#qcm-editor')).toHaveValue('Newer text\n\nReview all primary studies');
  expect(pageErrors).toEqual([]);
});

test('native close reviews goal, scratchpad and Home drafts independently after failed saves', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  await boot(page);
  const { request, listening, destroyed } = await observeNativeClose(page);
  await denyStorage(page, ['folio_focus_goal_v1', 'folio_focus_scratchpad_v1']);
  const goal = page.locator('#sp-sprint-intention');
  await goal.fill('Trace the mechanism');
  await expect(page.locator('[data-ff-goal-error]')).toBeVisible();
  await expect.poll(listening).toBe(true);
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-editor').fill('Compare the robustness checks');
  await expect(page.locator('#qcm-retry')).toBeVisible();
  await page.locator('#qcm-done').click();
  await page.locator('#sp-todo-in').fill('Email the coauthor');
  await request();
  const modal = page.getByRole('dialog', { name: 'Unsaved drafts' });
  await expect(modal.getByLabel('Research task')).toHaveValue('Email the coauthor');
  await expect(modal.getByLabel('Focus sprint goal')).toHaveValue('Trace the mechanism');
  await expect(modal.getByLabel('Quick research scratchpad')).toHaveValue('Compare the robustness checks');
  expectAccessible(await audit(page), 'Review each Focus draft on native close');
  await modal.getByRole('button', { name: 'Discard Research task' }).click();
  await modal.getByRole('button', { name: 'Discard Focus sprint goal' }).click();
  await modal.getByRole('button', { name: 'Keep editing' }).click();
  await expect(goal).toHaveValue('');
  expect(await listening()).toBe(true);
  expect(await canLeave(page)).toBe(false);
  await request();
  await expect(modal.getByLabel('Quick research scratchpad')).toHaveValue('Compare the robustness checks');
  await modal.getByRole('button', { name: 'Keep editing' }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('allow-recovery')));
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-retry').click();
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  await expect.poll(listening).toBe(false);
  expect(await canLeave(page)).toBe(true);
  expect(await destroyed()).toBe(false);
  expect(pageErrors).toEqual([]);
});

test('a remote activity repaint preserves Daily counts focus and both scroll positions', async ({ page, pageErrors }) => {
  await page.addInitScript(() => {
    const days: Record<string, number> = {};
    for (let i = 0; i < 50; i++) {
      const date = new Date();
      date.setDate(date.getDate() - i);
      days[date.toLocaleDateString('sv-SE')] = 1;
    }
    if (!localStorage.getItem('folio_focus_productivity_v10')) {
      localStorage.setItem('folio_focus_productivity_v10', JSON.stringify({ activityRecordedOnly: true, dailyActivityByYmd: days }));
    }
  });
  await boot(page);
  const other = await secondWindow(page, pageErrors);
  await draft(other, 'Capture a remote finding');
  const heat = page.locator('[data-ff-heat]');
  await heat.locator('summary').click();
  const daily = heat.getByRole('region', { name: 'Daily counts' });
  await daily.focus();
  const before = await heat.evaluate((host) => {
    const table = host.querySelector<HTMLElement>('.q-heat-days-scroll')!;
    const grid = host.querySelector<HTMLElement>('[data-heat-scroll]')!;
    table.scrollTop = 120;
    grid.scrollLeft = 35;
    table.setAttribute('data-original', '1');
    return [table.scrollTop, grid.scrollLeft];
  });
  expect(before[0]).toBeGreaterThan(0);
  await other.locator('#qcm-to-obsidian').click();
  await expect(other.locator('#qcm-editor')).toHaveCount(0);
  await expect(heat.locator('[data-original]')).toHaveCount(0);
  await expect(daily).toBeFocused();
  expect(await heat.evaluate((host) => [host.querySelector('.q-heat-days-scroll')!.scrollTop,
    host.querySelector('[data-heat-scroll]')!.scrollLeft])).toEqual(before);
  await other.close();
  expect(pageErrors).toEqual([]);
});
