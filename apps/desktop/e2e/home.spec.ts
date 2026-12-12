import { audit, boot, expect, expectAccessible, test } from './fixtures';
import type { Page } from '@playwright/test';

// Home (F1) v2.0: Distraction Parking Lot, 365-day heatmap, drag/resize cards, Notion to-do sync.

const card = (page: Page, id: string) => page.locator(`[data-hub-card="${id}"]`);

test('Distraction Parking Lot parks, clears with undo and turns a thought into a to-do', async ({ page, pageErrors }) => {
  await boot(page);
  const lot = card(page, 'parking');
  await expect(lot).toBeVisible();
  await expect(lot).toContainText('Nothing parked');
  await expect(lot).not.toContainText('staggered adoption');

  await lot.locator('#sp-park-in').fill('Check the Hausman test later');
  await lot.locator('#sp-park-in').press('Enter');
  // This flow exercises two sequential saves. A separate test types while
  // the first save is still blocked on the activity lock.
  await expect(lot.locator('.q-park-item')).toContainText('Check the Hausman test later');
  await page.locator('#sp-park-in').fill('Email the editor');
  await page.locator('#sp-park-add').click();
  await expect(card(page, 'parking').locator('.q-park-item')).toHaveCount(2);

  await card(page, 'parking').getByRole('button', { name: 'Clear: Check the Hausman test later' }).click();
  await expect(card(page, 'parking').locator('.q-park-item')).toHaveCount(1);
  await card(page, 'parking').getByRole('button', { name: 'Undo' }).click();
  await expect(card(page, 'parking').locator('.q-park-item')).toHaveCount(2);

  await card(page, 'parking').locator('[data-park-todo]').first().click();
  await expect(card(page, 'parking').locator('.q-park-item')).toHaveCount(1);
  await expect(card(page, 'todos')).toContainText('Email the editor');

  await page.reload();
  await expect(card(page, 'parking').locator('.q-park-item')).toHaveCount(1);
  expectAccessible(await audit(page), 'Home with parking lot');
  expect(pageErrors).toEqual([]);
});

test('the next thought typed before a parking save finishes stays editable and saves once', async ({ page, pageErrors }) => {
  await boot(page);
  const input = page.locator('#sp-park-in'), add = page.locator('#sp-park-add');
  await page.evaluate(() => new Promise<void>((ready) => {
    void navigator.locks.request('folio-focus-activity', () => new Promise<void>((release) => {
      window.addEventListener('release-park', () => release(), { once: true });
      ready();
    }));
  }));
  await input.fill('Review the selection criteria');
  await input.press('Enter');
  await expect(add).toBeDisabled();
  await input.fill('Ask about nonresponse bias');
  await page.evaluate(() => window.dispatchEvent(new Event('release-park')));
  const items = card(page, 'parking').locator('.q-park-item');
  await expect(items).toHaveCount(1);
  await expect(input).toHaveValue('Ask about nonresponse bias');
  await add.click();
  await expect(items).toHaveCount(2);
  await page.reload();
  await expect(items).toHaveCount(2);
  await expect(items).toContainText(['Ask about nonresponse bias', 'Review the selection criteria']);
  expect(pageErrors).toEqual([]);
});

test('the heatmap shows 365 days in 53 weeks', async ({ page, pageErrors }) => {
  await boot(page);
  const heat = card(page, 'velocity').locator('.q-heat-grid');
  await expect(heat).toBeVisible();
  await expect(heat.locator('.q-heat-cell:not(.q-heat-out)')).toHaveCount(365);
  await expect(heat.locator('.q-heat-cell')).toHaveCount(53 * 7);
  await expect(card(page, 'velocity')).toContainText('365-Day Research Activity');
  // Keyboard and screen-reader access: the scroller takes focus, and the counts exist as a table.
  await expect(card(page, 'velocity').locator('.q-heat-scroll')).toHaveAttribute('tabindex', '0');
  await card(page, 'velocity').locator('.q-heat-days summary').click();
  await expect(card(page, 'velocity').locator('.q-heat-days')).toContainText('No activity points recorded');
  expect(pageErrors).toEqual([]);
});

test('cards cycle through 4/6/8/12 columns, resize from the edge and reorder by drag or keys', async ({ page, pageErrors }) => {
  await boot(page);
  const order = () => page.locator('.q-home-hub-grid > [data-hub-card]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.hubCard));
  const spanOf = (id: string) => card(page, id).evaluate((e) => (e as HTMLElement).style.gridColumn);

  await expect(card(page, 'todos').locator('[data-hub-span]')).toHaveText('6/12');
  await card(page, 'todos').locator('[data-hub-span]').click();
  await expect(card(page, 'todos').locator('[data-hub-span]')).toHaveText('8/12');
  expect(await spanOf('todos')).toContain('span 8');

  // Edge resize: drag the right-edge grip to about a third of the grid.
  await card(page, 'todos').scrollIntoViewIfNeeded();
  const grid = await page.locator('.q-home-hub-grid').boundingBox();
  const box = await card(page, 'todos').boundingBox();
  const wide = (await page.viewportSize())!.width > 980;
  if (grid && box && wide) {
    await page.mouse.move(box.x + box.width - 3, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + grid.width / 3, box.y + 40, { steps: 6 });
    await page.mouse.up();
    await expect(card(page, 'todos').locator('[data-hub-span]')).toHaveText('4/12');
  }

  // Drag the velocity card's handle onto the start of the to-do card.
  const idx = (o: (string | undefined)[], id: string) => o.indexOf(id);
  await card(page, 'velocity').locator('[data-hub-drag]').scrollIntoViewIfNeeded();
  const handle = await card(page, 'velocity').locator('[data-hub-drag]').boundingBox();
  const target = await card(page, 'todos').boundingBox();
  expect(handle && target).toBeTruthy();
  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
  await page.mouse.down();
  const wideTarget = target!.width > (grid?.width ?? 0) * 0.7;
  // Side by side, both cards start on the same row, so the handle's height is inside the target too.
  await page.mouse.move(target!.x + 12, wideTarget ? target!.y + 12 : handle!.y + handle!.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => idx(await order(), 'velocity') - idx(await order(), 'todos')).toBe(-1);

  // Keyboard: the handle moves its card one place per arrow key.
  await card(page, 'velocity').locator('[data-hub-drag]').focus();
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => idx(await order(), 'velocity') - idx(await order(), 'todos')).toBe(1);
  await expect(page.locator('#status-toast')).toContainText('card moved to position');

  await page.reload();
  await expect.poll(async () => idx(await order(), 'velocity') - idx(await order(), 'todos')).toBe(1);
  expect(pageErrors).toEqual([]);
});
test('Home to-dos sync both ways with the Notion "Research To-Dos" board and never lose a deletion', async ({ page, pageErrors }) => {
  await boot(page);
  const todos = card(page, 'todos');
  await todos.locator('#sp-todo-in').fill('Draft theory section');
  await todos.locator('#sp-todo-in').press('Enter');
  await card(page, 'todos').locator('#sp-todo-sync-on').click();
  await expect(card(page, 'todos')).toContainText('Synced with “Research To-Dos”');
  await expect(card(page, 'todos')).toContainText('1 linked');

  const board = () =>
    page.evaluate(() => {
      const st = JSON.parse(localStorage.getItem('folio_knowledge_suites_v1') || '{}');
      const db = (st.notion?.databases ?? []).find((d: { id: string }) => d.id === 'db-research-todos');
      return db ? db.rows.map((r: { cells: Record<string, unknown> }) => `${r.cells.title}|${r.cells.status}`) : null;
    });
  await expect.poll(board).toEqual(['Draft theory section|To Do']);

  // Board → Home: open the board and move the card to the next column.
  await card(page, 'todos').locator('#sp-todo-board').click();
  const kanbanCard = page.locator('.fks-kanban-card', { hasText: 'Draft theory section' });
  await expect(kanbanCard).toBeVisible();
  await kanbanCard.locator('[data-kanban-move]').last().click();
  await expect.poll(board).toEqual(['Draft theory section|In Progress']);
  await page.keyboard.press('F1');
  await expect.poll(() =>
    page.evaluate(() => JSON.parse(localStorage.getItem('folio_home_hub_v10') || '{}').todos?.[0]?.kanbanStatus)
  ).toBe('In Progress');

  // Home deletion removes the board row but keeps a copy that can be restored.
  await card(page, 'todos').locator('[data-todo-del]').first().click();
  await expect.poll(board).toEqual([]);
  await expect(card(page, 'todos')).toContainText('Removed by sync (1)');
  await card(page, 'todos').locator('.q-todo-removed summary').click();
  await card(page, 'todos').locator('[data-todo-restore]').click();
  await expect.poll(board).toEqual(['Draft theory section|In Progress']);
  await expect(card(page, 'todos')).toContainText('Draft theory section');
  expectAccessible(await audit(page), 'Home with to-do sync');
  expect(pageErrors).toEqual([]);
});
