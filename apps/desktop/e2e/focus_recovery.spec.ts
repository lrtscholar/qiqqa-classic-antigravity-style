import type { Page } from '@playwright/test';
import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';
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

const home = (page: Page) => page.evaluate(() => {
  const state = JSON.parse(localStorage.getItem('folio_home_hub_v10') ?? '{}');
  return {
    todos: (state.todos ?? []).map((task: { text: string; done: boolean }) => [task.text, task.done]),
    pending: (state.taskActivity?.pending ?? []).map((credit: { kind: string }) => credit.kind),
  };
});

for (const surface of ['Home', 'Studio'] as const) {
  test(`${surface} add and complete preserve missing task activity across reload and simultaneous retries`, async ({ page, pageErrors }) => {
    await boot(page);
    const before = (await snapshot(page)).points;
    const text = `Audit measurement assumptions · ${surface}`;
    await denyStorage(page, ['folio_focus_productivity_v10']);
    if (surface === 'Studio') {
      await clickToolbarButton(page, '#sp-btn-research');
      await page.locator('[data-add-task]').click();
      await page.locator('#rs-editor [name=task]').fill(text);
      await page.locator('#rs-editor [type=submit]').click();
      await expect(page.locator('#rs-editor')).toHaveCount(0);
    } else {
      await page.locator('#sp-todo-in').fill(text);
      await page.locator('#sp-todo-add').click();
      await expect(page.locator('#sp-todo-in')).toHaveValue('');
    }
    await expect.poll(() => home(page)).toEqual({ todos: [[text, false]], pending: ['added'] });
    await expect(page.locator('#status-toast')).toContainText('Quick Capture');
    await page.locator(surface === 'Home' ? '[data-todo-chk]' : '[data-task]').check();
    await expect.poll(() => home(page)).toEqual({ todos: [[text, true]], pending: ['added', 'completed'] });
    await expect(page.locator('#status-toast')).toContainText('Quick Capture');
    expect((await snapshot(page)).points).toBe(before);
    await page.reload();
    await expect(page.locator('#sp-todo-in')).toBeAttached();
    const other = await secondWindow(page, pageErrors);
    await Promise.all([page, other].map((p) => p.keyboard.press('Alt+n')));
    const retry = (p: Page) => p.getByRole('button', { name: 'Retry completion activity only' });
    await expect(retry(page)).toBeVisible();
    await expect(retry(other)).toBeVisible();
    // Hold the activity writer until both retries have been requested.
    await page.evaluate(() => new Promise<void>((ready) => {
      void navigator.locks.request('folio-focus-activity', () => new Promise<void>((release) => {
        window.addEventListener('resume-credit', () => release(), { once: true });
        ready();
      }));
    }));
    await Promise.all([page, other].map((p) => retry(p).click()));
    await page.evaluate(() => window.dispatchEvent(new Event('resume-credit')));
    for (const tab of [page, other]) {
      await expect(retry(tab)).toHaveCount(0);
      await expect.poll(async () => (await snapshot(tab)).points).toBe(before + 2);
    }
    await page.getByRole('button', { name: 'Retry task activity only' }).click();
    await expect(page.locator('[data-retry-credit=task]')).toHaveCount(0);
    await expect(other.locator('[data-retry-credit=task]')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('#sp-todo-in')).toBeAttached();
    expect(await home(page)).toEqual({ todos: [[text, true]], pending: [] });
    expect((await snapshot(page)).points).toBe(before + 3);
    await other.close();
    expect(pageErrors).toEqual([]);
  });
}

test('a failed receipt cleanup retries the activity acknowledgement without re-adding points', async ({ page, pageErrors }) => {
  await boot(page);
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    let homeWrites = 0;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'folio_home_hub_v10' && ++homeWrites === 2) throw new DOMException('Test quota', 'QuotaExceededError');
      save.call(this, key, value);
    };
  });
  await page.locator('#sp-todo-in').fill('Compare competing explanations');
  await page.locator('#sp-todo-add').click();
  await expect(page.locator('#sp-todo-in')).toHaveValue('');
  expect((await snapshot(page)).points).toBe(1);
  expect((await home(page)).pending).toEqual(['added']);
  await page.keyboard.press('Alt+n');
  await page.getByRole('button', { name: 'Retry task activity only' }).click();
  await expect(page.locator('[data-retry-credit=task]')).toHaveCount(0);
  expect((await snapshot(page)).points).toBe(1);
  expect(await home(page)).toEqual({ todos: [['Compare competing explanations', false]], pending: [] });
  expect(pageErrors).toEqual([]);
});

async function splitNote(page: Page) {
  await runPaletteAction(page, 'Open Split Studio');
  const slot = page.locator('[data-pkind]').first();
  await expect(slot).toBeVisible();
  if (await slot.inputValue() !== 'note') await slot.selectOption('note');
  await expect(page.locator('[data-nbody]').first()).toBeVisible();
}

async function holdSuite(page: Page) {
  await page.evaluate(() => new Promise<void>((ready) => {
    void navigator.locks.request('folio-home-knowledge-writes', () => new Promise<void>((release) => {
      window.addEventListener('release-suite', () => release(), { once: true });
      ready();
    }));
  }));
  return () => page.evaluate(() => window.dispatchEvent(new Event('release-suite')));
}

test('a split note keeps newer equal-length typing during an in-flight save and Classic route change', async ({ page, pageErrors }) => {
  await boot(page);
  await splitNote(page);
  const title = page.locator('[data-ntitle]').first();
  const body = page.locator('[data-nbody]').first();
  await title.fill('Method design');
  await body.fill('Decision A');
  const release = await holdSuite(page);
  await page.locator('[data-nsave]').first().click();
  await expect(page.locator('[data-nstatus]').first()).toHaveText('Saving…');
  await body.fill('Decision B');
  await page.keyboard.press('F1');
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  await release();
  await expect.poll(async () => (await snapshot(page)).notes).toEqual(['Decision A']);
  expect(await canLeave(page)).toBe(false);
  await splitNote(page);
  await expect(body).toHaveValue('Decision B');
  await expect(title).toHaveValue('Method design');
  await page.locator('[data-nsave]').first().click();
  await expect.poll(async () => (await snapshot(page)).notes).toEqual(['Decision B']);
  await expect.poll(() => canLeave(page)).toBe(true);
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  expect((await snapshot(page)).notes).toEqual(['Decision B']);
  expect(pageErrors).toEqual([]);
});

test('simultaneous equal-length split edits retain the other draft for an explicit copy', async ({ page, pageErrors }) => {
  await boot(page);
  await splitNote(page);
  await page.locator('[data-nbody]').first().fill('Draft X');
  await page.locator('[data-nsave]').first().click();
  await expect.poll(async () => (await snapshot(page)).notes).toEqual(['Draft X']);
  const other = await secondWindow(page, pageErrors);
  await splitNote(other);
  await expect(other.locator('[data-nbody]').first()).toHaveValue('Draft X');
  const windows = [page, other];
  const alternatives = ['Draft A', 'Draft B'];
  await Promise.all(windows.map((p, i) => p.locator('[data-nbody]').first().fill(alternatives[i])));
  await Promise.all(windows.map((p) => p.locator('[data-nsave]').first().click()));
  await expect.poll(async () => {
    const errors = await Promise.all(windows.map((p) => p.locator('[data-ncopy]').first().isVisible()));
    return errors.filter(Boolean).length;
  }).toBe(1);
  const loser = await page.locator('[data-ncopy]').first().isVisible() ? 0 : 1;
  const draftWindow = windows[loser];
  expect((await snapshot(page)).notes).toEqual([alternatives[1 - loser]]);
  await expect(draftWindow.locator('[data-nbody]').first()).toHaveValue(alternatives[loser]);
  await draftWindow.locator('[data-ncopy]').first().click();
  await expect.poll(async () => (await snapshot(page)).notes.sort()).toEqual(alternatives);
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  expect((await snapshot(page)).notes.sort()).toEqual(alternatives);
  await other.close();
  expect(pageErrors).toEqual([]);
});

const nodes = (page: Page) => page.evaluate(() => {
  const vault = JSON.parse(localStorage.getItem('folio_knowledge_suites_v1') ?? '{}');
  const board = vault.obsidian?.canvases?.find((canvas: { id: string }) => canvas.id === 'canvas-brainstorm');
  return (board?.nodes ?? []) as Array<{ id: string; x: number; y: number }>;
});

test('concurrent classic Brainstorm additions and moves survive toolbar navigation and reload', async ({ page, pageErrors }) => {
  await boot(page);
  const other = await secondWindow(page, pageErrors);
  const windows = [page, other];
  async function open(tab: Page) {
    await runPaletteAction(tab, 'Open Infinite Brainstorm Canvas');
    await expect(tab.locator('#bs-add-node')).toBeVisible();
  }
  await Promise.all(windows.map(open));
  const release = await holdSuite(page);
  await Promise.all(windows.map(async (tab, i) => {
    await tab.locator('#bs-add-node').click();
    await tab.locator('#bs-canvas-viewport').click({ position: { x: 100 + i * 70, y: 80 + i * 110 } });
    await expect(tab.locator('[data-bs-node]')).toHaveCount(1);
    await tab.keyboard.press('F1');
  }));
  await release();
  await expect.poll(async () => (await nodes(page)).length).toBe(2);
  const initial = await nodes(page);
  expect(new Set(initial.map((n) => n.id)).size).toBe(2);
  await Promise.all(windows.map(async (tab) => {
    await tab.reload();
    await expect(tab.locator('#sp-todo-in')).toBeAttached();
    await open(tab);
    await expect(tab.locator('[data-bs-node]')).toHaveCount(2);
  }));
  await Promise.all(windows.map(async (tab, i) => {
    const box = await tab.locator(`[data-bs-node="${initial[i].id}"]`).boundingBox();
    expect(box).not.toBeNull();
    await tab.mouse.move(box!.x + 24, box!.y + 24);
    await tab.mouse.down();
    await tab.mouse.move(box!.x + 54, box!.y + 34, { steps: 4 });
    await tab.mouse.up();
  }));
  await expect.poll(async () => (await nodes(page)).filter((n) =>
    initial.some((old) => old.id === n.id && old.x !== n.x && old.y !== n.y)).length).toBe(2);
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  expect((await nodes(page)).map((n) => n.id).sort()).toEqual(initial.map((n) => n.id).sort());
  await other.close();
  expect(pageErrors).toEqual([]);
});

test('failed Brainstorm save stays recoverable across a toolbar switch without duplicating the node', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Infinite Brainstorm Canvas');
  await page.locator('#bs-add-node').click();
  await denyStorage(page, ['folio_knowledge_suites_v1']);
  await page.locator('#bs-canvas-viewport').click({ position: { x: 120, y: 105 } });
  await expect(page.locator('[data-bs-retry]')).toBeVisible();
  expect(await canLeave(page)).toBe(false);
  expect(await nodes(page)).toHaveLength(0);
  await page.keyboard.press('F1');
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  await page.evaluate(() => window.dispatchEvent(new Event('allow-recovery')));
  await runPaletteAction(page, 'Open Infinite Brainstorm Canvas');
  await expect(page.locator('[data-bs-node]')).toHaveCount(1);
  await page.locator('[data-bs-retry]').click();
  await expect.poll(async () => (await nodes(page)).length).toBe(1);
  await expect(page.locator('[data-bs-retry]')).toHaveCount(0);
  await expect.poll(() => canLeave(page)).toBe(true);
  await page.reload();
  await expect(page.locator('#sp-todo-in')).toBeAttached();
  expect(await nodes(page)).toHaveLength(1);
  expect(pageErrors).toEqual([]);
});
