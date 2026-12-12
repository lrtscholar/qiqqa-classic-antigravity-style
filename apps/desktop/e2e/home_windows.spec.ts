import type { Page } from '@playwright/test';
import { boot, expect, test } from './fixtures';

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
