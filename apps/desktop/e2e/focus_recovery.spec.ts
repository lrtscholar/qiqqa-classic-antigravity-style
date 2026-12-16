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

test('R8 board venue compares both displayed drafts and requests fresh review for a third edit', async ({ page, pageErrors }) => {
  await boot(page);
  const other = await secondWindow(page, pageErrors);
  await runPaletteAction(page, 'Notion');
  await expect(page.locator('[data-not-select-db].is-active')).toContainText('Publication');
  await draft(other, 'Compare constraints on market entry');
  await other.locator('#qcm-to-todo').click();
  await expect(other.locator('#qcm-result')).toContainText('Added to Home and the board');
  await other.locator('#qcm-done').click();
  await page.locator('[data-not-view=table]').click();
  await runPaletteAction(other, 'Notion Relational Research Databases');
  const venue = (tab: Page) => tab.locator('input[data-db-cell$="::venue"]').first();
  const savedVenue = (tab: Page) => tab.evaluate(() =>
    JSON.parse(localStorage.getItem('folio_knowledge_suites_v1')!).notion.databases[0].rows[0].cells.venue);
  await expect(venue(page)).toBeVisible();
  await expect(venue(other)).toBeVisible();
  await venue(page).fill('Local venue');
  await venue(other).fill('Remote venue');
  await venue(other).blur();
  await expect.poll(() => savedVenue(page)).toBe('Remote venue');
  await expect(venue(page)).toHaveValue('Local venue');
  await venue(page).blur();
  const review = page.locator('#fks-field-recovery');
  await expect(review).toContainText('Target Venue');
  await expect(review.locator('[data-field-draft]')).toHaveValue('Local venue');
  await expect(review.locator('[data-field-saved]')).toHaveValue('Remote venue');
  expect(await canLeave(page)).toBe(false);
  expectAccessible(await audit(page), 'Board cell conflict with the actual displayed values');
  await venue(other).fill('Latest venue');
  await venue(other).blur();
  await expect.poll(() => savedVenue(page)).toBe('Latest venue');
  await review.locator('[data-field-choice=mine]').click();
  await expect(review.locator('[data-field-saved]')).toHaveValue('Latest venue');
  await review.locator('[data-field-choice=both]').click();
  await expect.poll(() => savedVenue(other)).toBe('Latest venue · Local venue');
  await expect.poll(() => canLeave(page)).toBe(true);
  await page.reload();
  expect(await savedVenue(page)).toBe('Latest venue · Local venue');
  await other.close();
  expect(pageErrors).toEqual([]);
});

test('R8 native close reaches every veto when a pristine Studio form covers failed Focus text', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  await boot(page);
  const close = await observeNativeClose(page);
  await denyStorage(page, ['folio_focus_scratchpad_v1']);
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-editor').fill('Compare the mechanisms by industry');
  await expect(page.locator('#qcm-retry')).toBeVisible();
  await page.locator('#qcm-done').click();
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-add-task]').click();
  const form = page.locator('#rs-editor form');
  await expect(form).toBeVisible();
  await expect.poll(close.count).toBe(1);
  await close.request();
  await expect(page.locator('#status-toast')).toContainText('Close the open dialog');
  expect(await close.destroyed()).toBe(false);
  await form.locator('[name=task]').fill('Review the interview coding');
  await close.request();
  await expect(form.locator('[data-rs-error]')).toContainText('Save or discard');
  await form.locator('[data-cancel]').click();
  await expect(form).toHaveCount(0);
  expect(await close.count()).toBe(1);
  await close.request();
  const modal = page.getByRole('dialog', { name: 'Unsaved drafts' });
  await expect(modal.getByLabel('Quick research scratchpad')).toHaveValue('Compare the mechanisms by industry');
  await modal.getByRole('button', { name: 'Discard reviewed drafts' }).click();
  await expect.poll(close.listening).toBe(false);
  expect(await close.destroyed()).toBe(false);
  expect(pageErrors).toEqual([]);
});

test('R8 a toolbar draft retains the visible database through switching, quota failure and retry', async ({ page, pageErrors }) => {
  await boot(page);
  const other = await secondWindow(page, pageErrors);
  await runPaletteAction(page, 'Notion');
  await runPaletteAction(other, 'Notion');
  const input = page.locator('#fks-quick-input');
  const active = (tab: Page) => tab.locator('[data-not-select-db].is-active');
  const saved = () => page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('folio_knowledge_suites_v1')!).notion;
    return {
      active: s.activeDbId as string,
      rows: s.databases.flatMap((db: {id: string; rows: Array<{cells: {title: string}}>}) =>
        db.rows.map((row) => ({ board: db.id, title: row.cells.title }))),
    };
  });
  const original = await active(page).getAttribute('data-not-select-db');
  const title = 'Identify the next publication';
  await page.locator('#fks-quick-kind').selectOption('kanban_task');
  await input.fill(title);
  await expect(page.locator('[data-quick-board]')).toHaveValue(original!);
  await other.locator('[data-not-select-db]').nth(1).click();
  await expect.poll(async () => (await saved()).active).not.toBe(original);
  await expect(active(page)).toHaveAttribute('data-not-select-db', original!);
  await denyStorage(page, ['folio_knowledge_suites_v1']);
  await input.press('Enter');
  await expect(page.locator('#fks-quick-recovery')).toContainText('Capture not saved');
  expect((await saved()).rows).toEqual([]);
  await page.keyboard.press('F1');
  await runPaletteAction(page, 'Notion');
  await expect(input).toHaveValue(title);
  await expect(page.locator('[data-quick-board]')).toHaveValue(original!);
  await expect(active(page)).not.toHaveAttribute('data-not-select-db', original!);
  await page.evaluate(() => window.dispatchEvent(new Event('allow-recovery')));
  await input.press('Enter');
  await expect(input).toHaveValue('');
  await page.reload();
  expect((await saved()).rows).toEqual([{ board: original, title }]);
  await other.close();
  expect(pageErrors).toEqual([]);
});

test('R8 failed toolbar captures keep both exact versions through native and browser close', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  await boot(page);
  const close = await observeNativeClose(page);
  await runPaletteAction(page, 'Notion');
  await expect.poll(async () => (await snapshot(page)).view).toBeTruthy();
  const release = await holdSuite(page);
  await denyStorage(page, ['folio_knowledge_suites_v1']);
  const input = page.locator('#fks-quick-input');
  await input.fill('Model A');
  await input.press('Enter');
  await expect(page.locator('#fks-quick-submit')).toBeDisabled();
  await input.fill('Model B');
  expect(await canLeave(page)).toBe(false);
  await expect.poll(close.count).toBe(1);
  await release();
  const review = page.locator('#fks-quick-recovery');
  await expect(review.getByRole('textbox', { name: 'Earlier capture' })).toHaveValue('Model A');
  await expect(input).toHaveValue('Model B');
  expectAccessible(await audit(page), 'Protected toolbar draft and failed submission');
  await close.request();
  const modal = page.getByRole('dialog', { name: 'Unsaved drafts' });
  await expect(modal.getByLabel('Knowledge Quick Capture')).toHaveValue('Model B\n\nModel A');
  await modal.getByRole('button', { name: 'Keep editing' }).click();
  await review.locator('[data-quick-restore]').click();
  await expect(input).toHaveValue('Model A');
  await expect(page.locator('#fks-quick-submit')).toBeEnabled();
  await input.press('Enter');
  await expect(review).toContainText('Capture not saved');
  await page.keyboard.press('F1');
  expect(await canLeave(page)).toBe(false);
  await close.request();
  await expect(modal.getByLabel('Knowledge Quick Capture')).toHaveValue('Model A\n\nModel B');
  await modal.getByRole('button', { name: 'Keep editing' }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('allow-recovery')));
  await page.getByText('Notion Research DBs', { exact: true }).first().click();
  await expect(input).toHaveValue('Model A');
  await input.press('Enter');
  await expect(input).toHaveValue('');
  expect(await canLeave(page)).toBe(false);
  await expect(review.getByRole('textbox', { name: 'Earlier capture' })).toHaveValue('Model B');
  await review.locator('[data-quick-restore]').click();
  await expect(input).toHaveValue('Model B');
  await input.press('Enter');
  await expect(input).toHaveValue('');
  await expect.poll(close.listening).toBe(false);
  expect(await canLeave(page)).toBe(true);
  expect((await snapshot(page)).notes).toEqual([expect.stringContaining('Model B'), expect.stringContaining('Model A')]);
  expect(await close.destroyed()).toBe(false);
  expect(pageErrors).toEqual([]);
});

/** Gate a real synchronous write after reading the old timer or preferences.
 * Signal from inside setItem so a second window gets a genuine overlap. */
async function stallTimerWrite(tab: Page, setting: 'run' | 'preferences') {
  let signal!: () => void;
  const stalled = new Promise<void>((resolve) => { signal = resolve; });
  await tab.exposeFunction('insideTimerWrite', signal);
  await tab.evaluate((setting) => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === `folio_focus_${setting}_v1` && (setting === 'preferences' || JSON.parse(value).session === null)) {
        Storage.prototype.setItem = write;
        void (window as Window & { insideTimerWrite(): Promise<void> }).insideTimerWrite();
        const until = performance.now() + 1800;
        while (performance.now() < until) { /* Simulate a synchronous disk stall. */ }
      }
      write.call(this, key, value);
    };
  }, setting);
  return { stalled };
}

for (const withLocks of [true, false]) {
  test(`R8 simultaneous goal and volume writes preserve mute ${withLocks ? 'with' : 'without'} Web Locks`, async ({ page, context, pageErrors }) => {
    if (!withLocks) await context.addInitScript(() => {
      Object.defineProperty(navigator, 'locks', { value: undefined });
    });
    await boot(page);
    const other = await secondWindow(page, pageErrors);
    const preferences = (p: Page) => p.evaluate(() =>
      JSON.parse(localStorage.getItem('folio_focus_preferences_v1') ?? '{}') as { dailyTarget?: number; volume?: number });
    const apply = (p: Page, target: number, at: number) => p.evaluate(({ target, at }) =>
      new Promise<void>((resolve) => setTimeout(() => {
        const form = document.querySelector<HTMLFormElement>('[data-ff-settings]')!;
        const goal = form.querySelector<HTMLInputElement>('[name=dailyTarget]')!;
        goal.value = String(target);
        goal.dispatchEvent(new Event('input', { bubbles: true }));
        form.requestSubmit();
        resolve();
      }, Math.max(0, at - Date.now()))), { target, at });
    const volume = (p: Page, value: number, at: number) => p.evaluate(({ value, at }) =>
      new Promise<void>((resolve) => setTimeout(() => {
        const input = document.querySelector<HTMLInputElement>('[data-ff-vol]')!;
        input.value = String(value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        resolve();
      }, Math.max(0, at - Date.now()))), { value, at });
    // Exercise independent inputs repeatedly with no storage delays.
    for (let i = 0; i < 8; i++) {
      const at = Date.now() + 70;
      const level = i % 2 ? 20 : 0;
      await Promise.all([apply(page, 80 + i, at), volume(other, level, at)]);
      for (const p of [page, other]) {
        await expect.poll(() => preferences(p)).toMatchObject({ dailyTarget: 80 + i, volume: level / 100 });
      }
    }
    await other.evaluate(() => {
      const create = AudioContext.prototype.createGain;
      AudioContext.prototype.createGain = function () {
        const gain = create.call(this);
        Object.assign(window, { __testGain: gain.gain });
        return gain;
      };
    });
    const gain = () => other.evaluate(() => (window as Window & { __testGain?: AudioParam }).__testGain?.value);
    await other.locator('[data-ff-play]').click();
    await expect.poll(gain).toBeGreaterThan(0);
    const { stalled } = await stallTimerWrite(page, 'preferences');
    const slow = apply(page, 123, Date.now());
    await stalled;
    await volume(other, 0, Date.now());
    expect(await gain()).toBe(0);
    await slow;
    await expect.poll(() => preferences(other)).toMatchObject({ dailyTarget: 123, volume: 0 });
    await expect(other.locator('[data-ff-volume-error]')).toBeHidden();
    expect(await gain()).toBe(0);
    await other.locator('[data-ff-play]').click();
    await other.close();
    await page.reload();
    await expect(page.locator('[data-ff-vol]')).toHaveValue('0');
    await expect(page.locator('[name=dailyTarget]')).toHaveValue('123');
    expect(pageErrors).toEqual([]);
  });
}

test('R8 a late cleanup cannot erase a new break without Web Locks', async ({ page, context, pageErrors }) => {
  await context.addInitScript(() => { Object.defineProperty(navigator, 'locks', { value: undefined }); });
  await boot(page);
  const other = await secondWindow(page, pageErrors);
  // Keep the suspended tab on its last observed run until we wake it.
  // A deferred first Home paint can call refresh even with storage events
  // suppressed and otherwise finish the session before the stalled writer.
  await other.evaluate(() => {
    const read = Storage.prototype.getItem;
    const key = 'folio_focus_run_v1';
    const previous = read.call(localStorage, key);
    Storage.prototype.getItem = function (name) {
      return this === localStorage && name === key ? previous : read.call(this, name);
    };
    window.addEventListener('wake-test-tab', () => { Storage.prototype.getItem = read; }, { once: true });
    window.addEventListener('storage', (event) => {
      if (event.key?.startsWith('folio_focus_')) event.stopImmediatePropagation();
    }, { capture: true });
  });
  const { stalled } = await stallTimerWrite(page, 'run');
  await page.evaluate(() => {
    localStorage.setItem('folio_focus_run_v1', JSON.stringify({
      phase: 'focus',
      session: { id: 'expiring-during-resume', minutes: 1, remainingMs: 60000, endsAt: Date.now() - 50 },
    }));
    window.dispatchEvent(new Event('pageshow'));
  });
  await stalled;
  await other.evaluate(() => {
    window.dispatchEvent(new Event('wake-test-tab'));
    window.dispatchEvent(new Event('pageshow'));
  });
  await expect(other.locator('[data-ff-phase=break]')).toHaveAttribute('aria-pressed', 'true');
  await other.locator('[data-ff-toggle]').click();
  await expect(other.locator('[data-ff-toggle]')).toHaveText('Pause');
  const read = (tab: Page) => tab.evaluate(() => JSON.parse(localStorage.getItem('folio_focus_run_v1')!));
  const started = await read(other);
  expect(started).toMatchObject({ phase: 'break', session: { minutes: 5, endsAt: expect.any(Number) } });
  await expect.poll(() => read(page)).toEqual(started);
  await other.close();
  await page.reload();
  await expect(page.locator('[data-ff-toggle]')).toHaveText('Pause');
  expect(await read(page)).toEqual(started);
  const days = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('folio_focus_sessions_v1')!).days));
  expect(days).toEqual([expect.objectContaining({ minutes: 1, count: 1 })]);
  expect(pageErrors).toEqual([]);
});

test('R8 a removed toolbar destination requires an explicit choice after a backup restore', async ({ page, pageErrors }) => {
  await boot(page);
  const other = await secondWindow(page, pageErrors);
  await runPaletteAction(page, 'Notion Relational Research Databases');
  await runPaletteAction(other, 'Notion Relational Research Databases');
  const input = page.locator('#fks-quick-input');
  await page.locator('#fks-quick-kind').selectOption('kanban_task');
  await input.fill('Check the empirical assumptions');
  const replacement = await other.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('folio_knowledge_suites_v1')!);
    state.notion.databases.shift();
    state.notion.activeDbId = state.notion.databases[0].id;
    return { id: state.notion.activeDbId, text: JSON.stringify(state) };
  });
  const file = other.waitForEvent('filechooser');
  await other.locator('#fks-backup-restore').click();
  await (await file).setFiles({
    name: 'changed-boards.json', mimeType: 'application/json', buffer: Buffer.from(replacement.text),
  });
  await other.getByRole('button', { name: 'Replace saved Knowledge' }).click();
  const boards = () => page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('folio_knowledge_suites_v1')!);
    return {
      active: state.notion.activeDbId as string,
      rows: state.notion.databases.flatMap((db: {id: string; rows: Array<{cells: {title: string}}>}) =>
        db.rows.map((row) => ({ board: db.id, title: row.cells.title }))),
    };
  });
  await expect.poll(async () => (await boards()).active).toBe(replacement.id);
  await input.press('Enter');
  const review = page.locator('#fks-quick-recovery');
  await expect(review).toContainText('is unavailable. Choose another board');
  await expect(input).toHaveValue('Check the empirical assumptions');
  await expect(page.locator('#fks-quick-submit')).toBeDisabled();
  expect((await boards()).rows).toEqual([]);
  expect(await canLeave(page)).toBe(false);
  await review.locator('[data-quick-board]').selectOption(replacement.id);
  await expect(page.locator('#fks-quick-submit')).toBeEnabled();
  await input.press('Enter');
  await expect(input).toHaveValue('');
  expect((await boards()).rows).toEqual([{ board: replacement.id, title: 'Check the empirical assumptions' }]);
  await other.close();
  expect(pageErrors).toEqual([]);
});
