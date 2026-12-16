import type { Page } from '@playwright/test';
import { audit, boot, expect, expectAccessible, test } from './fixtures';
import { mockNativeHydration, observeNativeClose } from './native_library_fixture';

async function otherHome(first: Page, errors: string[]) {
  const second = await first.context().newPage();
  second.on('pageerror', (e) => errors.push(e.message));
  await second.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(second);
  await expect(second.locator('#sp-q-shuffle')).toBeAttached();
  return second;
}

async function tasks(page: Page) {
  return page.evaluate(() => {
    const home = JSON.parse(localStorage.getItem('folio_home_hub_v10') ?? '{}');
    return (home.todos ?? []).map((row: { id: string; text: string; quickCaptureBoardPending?: true }) =>
      ({ id: row.id, text: row.text, pending: !!row.quickCaptureBoardPending })) as { id: string; text: string; pending: boolean }[];
  });
}

async function shuffle(page: Page) {
  const button = page.locator('#sp-q-shuffle');
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('folio_home_hub_v10') ?? '{}').quoteIdx);
  await button.click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('folio_home_hub_v10') ?? '{}').quoteIdx)).not.toBe(before);
}

test('a different window can shuffle a quote without erasing a pending or confirmed board task', async ({ page, pageErrors }) => {
  await boot(page);
  const other = await otherHome(page, pageErrors);
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'folio_knowledge_suites_v1') throw new DOMException('Full', 'QuotaExceededError');
      set.call(this, key, value);
    };
    window.addEventListener('allow-board', () => { Storage.prototype.setItem = set; }, { once: true });
  });
  const line = 'Write a counterexample for the review';
  await page.keyboard.press('Alt+n');
  await page.locator('#qcm-editor').fill(line);
  await expect(page.locator('#qcm-wc')).toContainText('Saved locally');
  const add = page.locator('#qcm-to-todo');
  await add.click();
  await expect(add).toHaveText('Retry board copy');
  const pending = await tasks(page);
  expect(pending).toEqual([{ id: expect.any(String), text: line, pending: true }]);
  await shuffle(other);
  await expect.poll(() => tasks(other)).toEqual(pending);
  await page.evaluate(() => window.dispatchEvent(new Event('allow-board')));
  await add.click();
  await expect(page.locator('#qcm-result')).toContainText('Added to Home and the board');
  await shuffle(other);
  await other.reload();
  await expect(other.locator('#sp-todo-in')).toBeAttached();
  expect(await tasks(other)).toEqual([{ ...pending[0], pending: false }]);
  await expect(other.locator('[data-hub-card=todos]')).toContainText(line);
  expect(pageErrors).toEqual([]);
});

for (const locks of [true, false]) {
  test(`separate Home additions survive simultaneous submits ${locks ? 'with Web Locks' : 'with IndexedDB alone'}`, async ({ page, pageErrors }) => {
    if (!locks) await page.context().addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
    await boot(page);
    const other = await otherHome(page, pageErrors);
    const expected: string[] = [];
    const submit = async (tab: Page, title: string) => {
      const input = tab.locator('#sp-todo-in');
      await input.fill(title);
      await input.press('Enter');
      await expect(input).toHaveValue('');
    };
    for (let i = 0; i < 3; i++) {
      const a = `Inspect source ${i}`;
      const b = `Outline section ${i}`;
      expected.push(a, b);
      await Promise.all([submit(page, a), submit(other, b)]);
      await expect.poll(async () => (await tasks(page)).map((t) => t.text).sort()).toEqual([...expected].sort());
    }
    await other.reload();
    await expect(other.locator('#sp-todo-in')).toBeAttached();
    expect((await tasks(other)).map((t) => t.text).sort()).toEqual(expected.sort());
    expect(pageErrors).toEqual([]);
  });
}

test('a full Home store keeps the entered task for one deliberate retry', async ({ page, pageErrors }) => {
  await boot(page);
  const input = page.locator('#sp-todo-in');
  const title = 'Read the methods supplement';
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'folio_home_hub_v10') {
        Storage.prototype.setItem = set;
        throw new DOMException('Full', 'QuotaExceededError');
      }
      set.call(this, key, value);
    };
  });
  await input.fill(title);
  await input.press('Enter');
  await expect(page.locator('#status-toast')).toContainText(/storage|save|space/i);
  await expect(input).toHaveValue(title);
  expect(await tasks(page)).toEqual([]);
  await input.press('Enter');
  await expect(input).toHaveValue('');
  expect((await tasks(page)).map((row) => row.text)).toEqual([title]);
  expect(pageErrors).toEqual([]);
});

async function addTask(page: Page, text: string) {
  const input = page.locator('#sp-todo-in');
  await input.fill(text);
  await input.press('Enter');
  await expect(input).toHaveValue('');
}

async function denyKey(page: Page, key: string) {
  await page.evaluate((key) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException('Full', 'QuotaExceededError');
      set.call(this, name, value);
    };
    window.addEventListener('allow-save', () => { Storage.prototype.setItem = set; }, { once: true });
  }, key);
}

const allow = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('allow-save')));
const credits = (page: Page) => page.evaluate(() => {
  const daily: Record<string, number> = JSON.parse(localStorage.getItem('folio_focus_productivity_v10') ?? '{}').dailyActivityByYmd ?? {};
  return Object.values(daily).reduce((sum, n) => sum + n, 0);
});

test('a rejected deletion cannot leak into an unrelated Home save', async ({ page, pageErrors }) => {
  await boot(page);
  const line = 'Choose the case boundaries';
  await addTask(page, line);
  await denyKey(page, 'folio_home_hub_v10');
  await page.locator('[data-todo-del]').click();
  await expect(page.locator('#status-toast')).toContainText(/storage|save|space/i);
  expect((await tasks(page)).map((t) => t.text)).toEqual([line]);
  await allow(page);
  await shuffle(page);
  await page.reload();
  await expect(page.locator('[data-todo-del]')).toBeVisible();
  expect((await tasks(page)).map((t) => t.text)).toEqual([line]);
  expect(pageErrors).toEqual([]);
});

test('simultaneous task completion awards activity just once', async ({ page, pageErrors }) => {
  await boot(page);
  await addTask(page, 'Find the unexpected result');
  const other = await otherHome(page, pageErrors);
  const before = await credits(page);
  const boxes = [page, other].map((tab) => tab.locator('[data-todo-chk]'));
  await Promise.all(boxes.map((box) => box.check()));
  for (const box of boxes) {
    await expect(box).toBeChecked();
    await expect(box).toBeEnabled();
  }
  await other.reload();
  await expect(other.locator('[data-todo-chk]')).toBeChecked();
  expect(await credits(other)).toBe(before + 2);
  expect(pageErrors).toEqual([]);
});

test('stale windows and a failed parking removal finish just one move to Home', async ({ page, pageErrors }) => {
  await boot(page);
  const line = 'Review the boundary condition';
  await page.locator('#sp-park-in').fill(line);
  await page.locator('#sp-park-in').press('Enter');
  const move = page.locator('[data-park-todo]');
  await expect(move).toBeVisible();
  const other = await otherHome(page, pageErrors);
  await denyKey(page, 'folio_focus_productivity_v10');
  await move.click();
  await expect(page.locator('#status-toast')).toContainText('Retry the move');
  const added = await tasks(page);
  expect(added.map((t) => t.text)).toEqual([line]);
  await allow(page);
  await other.locator('[data-park-todo]').click();
  await expect(other.locator('[data-park-todo]')).toHaveCount(0);
  // The first window still shows the original parked copy.
  if (await move.isVisible()) await move.click();
  await expect(move).toHaveCount(0);
  await page.reload();
  await expect(page.locator('[data-todo-del]')).toHaveCount(1);
  expect(await tasks(page)).toEqual(added);
  expect(pageErrors).toEqual([]);
});

test('bookmark filtering clips the displayed quote, including after shuffling', async ({ page, pageErrors }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('folio_home_hub_v10')) localStorage.setItem('folio_home_hub_v10', JSON.stringify({ quoteIdx: 2 }));
  });
  await boot(page);
  await shuffle(page);
  const quote = page.locator('.q-wisdom-blockquote');
  const text = await quote.innerText();
  await page.locator('#sp-q-save').click();
  await expect(page.locator('#sp-q-filter-saved')).toContainText('(1)');
  await page.locator('#sp-q-filter-saved').click();
  await expect(page.locator('#sp-q-filter-saved')).toHaveClass(/primary/);
  await expect(quote).toHaveText(text);
  await page.locator('#sp-q-clip').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('folio_knowledge_suites_v1'))).toContain(text);
  expect(pageErrors).toEqual([]);
});

test('the newest journal search wins when Home is queued behind a shared writer', async ({ page, pageErrors }) => {
  await boot(page);
  const term = page.locator('#sp-jw-instant-q');
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    void navigator.locks.request('folio-home-knowledge-writes', () => new Promise<void>((release) => {
      window.addEventListener('release-home', () => release(), { once: true });
      resolve();
    })).catch(reject);
  }));
  await term.fill('strat');
  await term.fill('strategic');
  await term.fill('strategic management');
  await page.evaluate(() => window.dispatchEvent(new Event('release-home')));
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('folio_home_hub_v10') ?? '{}').homeJournalQuery))
    .toBe('strategic management');
  await expect(term).toHaveValue('strategic management');
  expect(pageErrors).toEqual([]);
});

const unloadBlocked = (page: Page) => page.evaluate(() => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
});

test('failed task and parked thought survive shuffle with their choices until each retry succeeds', async ({ page, pageErrors }) => {
  await boot(page);
  const task = page.locator('#sp-todo-in');
  const priority = page.locator('#sp-todo-prio');
  const milestone = page.locator('#sp-todo-ms');
  const park = page.locator('#sp-park-in');
  const taskText = 'Re-read the case selection rationale';
  const thought = 'Collect interview protocols for the next visit';
  await denyKey(page, 'folio_home_hub_v10');
  await task.fill(taskText);
  await priority.selectOption('high');
  await milestone.selectOption('Methodology');
  await task.press('Enter');
  await expect(page.locator('#sp-todo-add')).toBeEnabled();
  await expect(page.locator('#status-toast')).toContainText(/storage|space|save/i);
  await allow(page);
  await denyKey(page, 'folio_focus_productivity_v10');
  await park.fill(thought);
  await park.press('Enter');
  await expect(page.locator('#sp-park-add')).toBeEnabled();
  await allow(page);
  await shuffle(page);
  await expect(task).toHaveValue(taskText);
  await expect(priority).toHaveValue('high');
  await expect(milestone).toHaveValue('Methodology');
  await expect(park).toHaveValue(thought);
  expect(await tasks(page)).toEqual([]);
  expect(await unloadBlocked(page)).toBe(true);
  await task.press('Enter');
  await expect(task).toHaveValue('');
  await expect(park).toHaveValue(thought);
  expect(await unloadBlocked(page)).toBe(true);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('folio_home_hub_v10')!).todos))
    .toEqual([expect.objectContaining({ text: taskText, priority: 'high', milestone: 'Methodology' })]);
  await park.press('Enter');
  await expect(park).toHaveValue('');
  expect(await unloadBlocked(page)).toBe(false);
  await page.reload();
  await expect(page.locator('[data-todo-del]')).toHaveCount(1);
  await expect(page.locator('[data-park-clear]')).toHaveCount(1);
  await expect(task).toHaveValue('');
  await expect(park).toHaveValue('');
  expect(pageErrors).toEqual([]);
});

test('a blocked Home save keeps the next draft and cannot create duplicate tasks', async ({ page, pageErrors }) => {
  await boot(page);
  const task = page.locator('#sp-todo-in');
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    void navigator.locks.request('folio-home-knowledge-writes', () => new Promise<void>((release) => {
      window.addEventListener('release-home', () => release(), { once: true });
      resolve();
    })).catch(reject);
  }));
  await task.fill('Check the sampling frame');
  await task.press('Enter');
  await expect(page.locator('#sp-todo-add')).toBeDisabled();
  await task.press('Enter');
  await task.fill('Check alternative explanations');
  await page.locator('#sp-todo-ms').selectOption('Manuscript Draft');
  await page.evaluate(() => window.dispatchEvent(new Event('release-home')));
  await expect(page.locator('#sp-todo-add')).toBeEnabled();
  await expect(task).toHaveValue('Check alternative explanations');
  await expect(page.locator('#sp-todo-ms')).toHaveValue('Manuscript Draft');
  await expect(page.locator('[data-todo-del]')).toHaveCount(1);
  await task.press('Enter');
  await expect(task).toHaveValue('');
  expect((await tasks(page)).map((row) => row.text).sort()).toEqual(['Check alternative explanations', 'Check the sampling frame']);
  expect(pageErrors).toEqual([]);
});

test('a native close shows unsaved Home text and allows keeping or clearing it explicitly', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  await boot(page);
  const { listening, request, destroyed } = await observeNativeClose(page);
  const task = page.locator('#sp-todo-in');
  const park = page.locator('#sp-park-in');
  await task.fill('Audit method assumptions');
  await park.fill('Who could disagree with this argument?');
  await expect.poll(listening).toBe(true);
  await request();
  const modal = page.getByRole('dialog', { name: 'Unsaved text on Home' });
  await expect(modal).toBeVisible();
  await expect(modal.getByLabel('Research task')).toHaveValue('Audit method assumptions');
  await expect(modal.getByLabel('Parked thought')).toHaveValue('Who could disagree with this argument?');
  expectAccessible(await audit(page), 'Unsaved Home text before closing');
  await modal.getByRole('button', { name: 'Keep editing' }).click();
  expect(await destroyed()).toBe(false);
  await expect(task).toHaveValue('Audit method assumptions');
  await expect(park).toHaveValue('Who could disagree with this argument?');
  await request();
  await modal.getByRole('button', { name: 'Discard unsaved Home text' }).click();
  await expect.poll(listening).toBe(false);
  await expect(task).toHaveValue('');
  await expect(park).toHaveValue('');
  expect(await destroyed()).toBe(false);
  expect(await tasks(page)).toEqual([]);
  expect(pageErrors).toEqual([]);
});
