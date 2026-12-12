import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';

const section = (page: Page, name: string) => page.locator(`[data-section-nav="${name}"]`).click();
const dialog = (page: Page) => page.locator('#rs-editor form');
const project = (page: Page) => page.locator('.rs-root [data-project]');
const submit = async (page: Page) => {
  await dialog(page).locator('[type=submit]').click();
  await expect(dialog(page)).toHaveCount(0);
};

async function start(page: Page) {
  await boot(page);
  await clickToolbarButton(page, '#sp-btn-research');
  await expect(page.locator('[data-section-nav=overview]')).toHaveAttribute('aria-current', 'page');
}

async function create(page: Page, title: string) {
  await page.locator('[data-new-project]').click();
  await dialog(page).getByLabel('Project name').fill(title);
  await dialog(page).locator('[name=question]').fill('When does a review technique transfer to another setting?');
  await submit(page);
  await expect(project(page).locator('option:checked')).toHaveText(title);
}

async function addEntry(page: Page, paper: string, stance: string, claim: string, note: string, checked = false) {
  await page.locator('[data-add-evidence]').click();
  const form = dialog(page);
  await form.locator('[type=search]').fill(paper);
  await form.locator('[name=paper]').selectOption({ index: 1 });
  await form.locator('[name=text]').fill(note);
  await form.locator('[name=stance]').selectOption(stance);
  await form.locator('[name=claim]').fill(claim);
  await form.locator('[name=interpretation]').fill('Consider the study setting.');
  if (checked) await form.locator('[name=checked]').check();
  await submit(page);
}

test('Studio keeps Classic Home, lets a researcher opt in, and restores an archived project after reload', async ({ page, pageErrors, externalRequests }) => {
  await start(page);
  expectAccessible(await audit(page), 'Research overview');
  await create(page, 'A new study');
  const id = await project(page).inputValue();
  await page.locator('[data-project-editor]').first().click();
  await dialog(page).locator('[data-archive]').click();
  await expect(project(page)).toHaveValue('inbox');
  await page.locator('[data-project-editor]').first().click();
  await dialog(page).locator('summary').click();
  await dialog(page).getByRole('button', { name: /Restore/ }).click();
  await expect(project(page)).toHaveValue(id);
  await page.locator('[data-customize]').click();
  const form = dialog(page);
  await form.locator('[name=accent][value=plum]').check();
  await form.locator('[name=layout][value=reading]').check();
  await form.locator('[name=home]').check();
  expectAccessible(await audit(page), 'Studio settings');
  await submit(page);
  await expect(page.locator('.rs-root')).toHaveAttribute('data-accent', 'plum');
  await page.reload();
  await expect(project(page)).toHaveValue(id);
  await expect(page.locator('.rs-root')).toHaveAttribute('data-accent', 'plum');
  await page.locator('[data-classic]').click();
  await expect(page.locator('#sp-btn-research')).toHaveCount(1);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.keyboard.press('F1');
  await expect(page.locator('#sp-btn-research')).toHaveCount(1);
  expect(externalRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('Studio keeps edited project fields until Save or Discard before either archive action', async ({ page, pageErrors }) => {
  await start(page);
  await create(page, 'Current study');
  const form = dialog(page);
  const edit = () => page.locator('[data-project-editor]').first().click();
  await edit();
  await form.locator('[name=title]').fill('Updated study');
  await form.locator('[name=question]').fill('Does the effect transfer?');
  await form.locator('[name=target]').fill('3100');
  await form.locator('[data-archive]').click();
  await expect(form.getByRole('alert')).toContainText('Save your changes');
  await expect(form.locator('[name=target]')).toHaveValue('3100');
  await expect(form.locator('[type=submit]')).toBeFocused();
  await submit(page);
  await edit();
  await form.locator('[data-archive]').click();
  await expect(project(page)).toHaveValue('inbox');
  await edit();
  await form.locator('[name=question]').fill('Unsaved in the other project');
  await form.locator('summary').click();
  await form.locator('[data-restore]').click();
  await expect(form.getByRole('alert')).toContainText('Save your changes');
  await expect(form.locator('[name=question]')).toHaveValue('Unsaved in the other project');
  await form.getByRole('button', { name: 'Discard changes' }).click();
  await edit();
  await form.locator('summary').click();
  await form.locator('[data-restore]').click();
  await expect(project(page).locator('option:checked')).toHaveText('Updated study');
  await edit();
  await expect(form.locator('[name=question]')).toHaveValue('Does the effect transfer?');
  await expect(form.locator('[name=target]')).toHaveValue('3100');
  await form.locator('[data-cancel]').click();
  expect(pageErrors).toEqual([]);
});

test('Read next follows task completion and reopening without leaving Overview', async ({ page, pageErrors }) => {
  await start(page);
  await page.locator('[data-add-task]').click();
  await dialog(page).locator('[name=task]').fill('Recheck retention @ahrens2022smart');
  await submit(page);
  const queue = page.locator('[data-queue]');
  const reason = 'Linked to active To-Do';
  await expect(queue).toContainText(reason);
  const item = page.locator('[data-home-tasks] [data-task]').first();
  await expect(item).not.toBeChecked();
  // Toggling immediately removes the row from its current list.
  await item.click();
  await expect(queue).not.toContainText(reason);
  await page.locator('[data-home-tasks] [data-flip]').click();
  await expect(item).toBeChecked();
  await item.focus();
  await page.keyboard.press('Space');
  await expect(queue).toContainText(reason);
  expect(pageErrors).toEqual([]);
});

async function holdWriter(page: Page, name: string) {
  await page.evaluate((name) => new Promise<void>((ready) => {
    void navigator.locks.request(name, () => new Promise<void>((release) => {
      window.addEventListener('release-studio-writer', () => release(), { once: true });
      ready();
    }));
  }), name);
  return {
    release: () => page.evaluate(() => window.dispatchEvent(new Event('release-studio-writer'))),
    queued: () => expect.poll(() => page.evaluate(async (name) =>
      (await navigator.locks.query()).pending?.some((lock) => lock.name === name), name)).toBe(true),
  };
}

test('Overview follows peer task changes and checks delayed goals against the open list', async ({ page, pageErrors }) => {
  await start(page);
  const taskName = 'Recheck retention @ahrens2022smart';
  const goal = page.locator('.rs-dashboard [data-ff-goal]');
  const clock = page.locator('[data-home-tasks] [data-time-task]');
  const queue = page.locator('[data-queue]');
  const tasks = page.locator('[data-home-tasks]');
  const reason = 'Linked to active To-Do';
  const saved = 'Keep my existing research plan';
  await page.locator('[data-add-task]').click();
  await dialog(page).locator('[name=task]').fill(taskName);
  await submit(page);
  await goal.fill(saved);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('folio_focus_goal_v1'))).toBe(JSON.stringify(saved));
  await expect(queue).toContainText(reason);
  await clock.focus();

  const peer = await page.context().newPage();
  peer.on('pageerror', (error) => pageErrors.push(error.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  try {
    await start(peer);
    const check = peer.locator('[data-home-tasks] [data-task]');
    await check.click();
    await expect(tasks).toContainText('1 of 1 complete');
    await expect(clock).toHaveCount(0);
    await expect(queue).not.toContainText(reason);
    await expect(goal).toHaveValue(saved);
    await peer.locator('[data-home-tasks] [data-flip]').click();
    await check.focus();
    await peer.keyboard.press('Space');
    await expect(clock).toHaveCount(1);
    await expect(queue).toContainText(reason);

    // Keep a write waiting while its source changes. Even a timely refresh
    // cannot revoke a click that was already queued by the previous row.
    const writer = await holdWriter(page, 'folio-focus-sprintIntention');
    try {
      await clock.click();
      await writer.queued();
      await peer.locator('[data-home-tasks] [data-flip]').click();
      await check.click();
      await expect(tasks).toContainText('1 of 1 complete');
    } finally {
      await writer.release();
    }
    await expect(page.getByText('Home tasks changed. Choose an open task again.').first()).toBeVisible();
    await expect(goal).toHaveValue(saved);
    await expect(queue).not.toContainText(reason);
    await tasks.locator('[data-flip]').click();
    await tasks.locator('[data-task]').click();
    await tasks.locator('[data-flip]').click();
    await clock.click();
    await expect(goal).toHaveValue(taskName);
    expect(pageErrors).toEqual([]);
  } finally {
    await peer.close();
  }
});

test('Overview follows delayed task completion when the user switches filters during the save', async ({ page, pageErrors }) => {
  await start(page);
  const task = 'Recheck retention @ahrens2022smart';
  const list = page.locator('[data-home-tasks]');
  const toggle = list.locator('[data-flip]');
  const queue = page.locator('[data-queue]');
  await list.locator('[data-add-task]').click();
  await dialog(page).locator('[name=task]').fill(task);
  await submit(page);
  await expect(queue).toContainText('Linked to active To-Do');
  const writer = await holdWriter(page, 'folio-home-knowledge-writes');
  try {
    await list.locator('[data-task]').click();
    await writer.queued();
    await toggle.click();
    await expect(list).toContainText('No completed tasks yet.');
  } finally {
    await writer.release();
  }
  await expect(list).toContainText('1 of 1 complete');
  await expect(list).toContainText(task);
  await expect(list.locator('[data-task]')).toBeChecked();
  await expect(toggle).toBeFocused();
  await expect(queue).not.toContainText('Linked to active To-Do');
  expect(pageErrors).toEqual([]);
});

test('Library first follows keyboard order and previews cards without saving hidden choices', async ({ page, pageErrors }) => {
  await page.setViewportSize({ width: 1360, height: 890 });
  await start(page);
  const settings = page.locator('.rs-root [data-customize]');
  const form = dialog(page);
  const chart = page.locator('[data-library-chart]'), tasks = page.locator('[data-home-tasks]');
  const checkCards = async (shown: boolean) => {
    for (const name of ['showChart', 'showTasks']) await form.locator(`[name=${name}]`).setChecked(shown);
    for (const card of [chart, tasks]) {
      if (shown) await expect(card).toBeVisible();
      else await expect(card).toBeHidden();
    }
  };
  await settings.click();
  await checkCards(false);
  await page.keyboard.press('Escape');
  await expect(chart).toBeVisible();
  await expect(tasks).toBeVisible();
  await settings.click();
  await form.locator('[name=layout][value=reading]').check();
  await checkCards(false);
  await submit(page);
  await expect(chart).toBeHidden();
  await settings.click();
  await checkCards(true);
  await expect(chart).toContainText('Reading landscape');
  await expect(tasks).toContainText('Home tasks');
  await page.keyboard.press('Escape');
  await expect(tasks).toBeHidden();
  await settings.click();
  await checkCards(true);
  await submit(page);
  for (const width of [1360, 655, 1360]) {
    await page.setViewportSize({ width, height: 890 });
    await page.locator('[data-section-nav=brief]').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-queue] [data-papers]')).toBeFocused();
  }
  await page.locator('.rs-root [data-classic]').click();
  await runPaletteAction(page, 'Research Studio');
  await expect(page.locator('[data-section-nav=overview]')).toBeFocused();
  expect(pageErrors).toEqual([]);
});

test('Studio previews layout, adapts its sidebar, and restores dock tabs without losing input', async ({ page, pageErrors }) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  await start(page);
  const root = page.locator('.rs-root');
  const expand = root.locator('[data-expand-studio]');
  const customize = root.locator('[data-customize]');
  const form = dialog(page);
  await expand.click();
  await expect(root).toHaveAttribute('data-expanded', 'true');
  await expect(page.locator('.dtl-tabstrip').first()).toBeHidden();
  await expect(page.locator('#status-toast')).toBeVisible();
  await customize.click();
  await form.locator('[name=navigation][value=sidebar]').check();
  await form.locator('[name=accent][value=ocean]').check();
  await expect(root.locator('[data-rail-tool=commands]')).toBeVisible();
  await expect(root).toHaveAttribute('data-accent', 'ocean');
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);
  await expect(root).toHaveAttribute('data-expanded', 'true');
  await expect(root).toHaveAttribute('data-accent', 'spruce');
  await expect(root.locator('[data-rail-tool=commands]')).toBeHidden();
  await section(page, 'writing');
  const editor = page.locator('.rs-writing-editor');
  const prose = 'What assumptions explain this difference?';
  await editor.fill(prose);
  await customize.click();
  await form.locator('[name=navigation][value=sidebar]').check();
  await form.locator('[name=accent][value=ocean]').check();
  await form.locator('[name=typeSize][value=large]').check();
  await form.locator('[name=compact]').check();
  await submit(page);
  await expect(editor).toHaveValue(prose);
  await expect(root.locator('[data-rail-tool=quick]')).toBeVisible();
  expectAccessible(await audit(page), 'Large writing sidebar');
  await section(page, 'overview');
  await expect(root).toHaveAttribute('data-expanded', 'true');
  expectAccessible(await audit(page), 'Expanded studio overview');
  await page.setViewportSize({ width: 480, height: 790 });
  await expect(root.locator('[data-rail-tool=quick]')).toBeHidden();
  await expect(root.locator('[data-section-nav=practice]')).toBeInViewport();
  await expand.focus();
  await page.keyboard.press('Escape');
  await expect(root).toHaveAttribute('data-expanded', 'false');
  await expect(expand).toBeFocused();
  await expect(page.locator('.dtl-tabstrip').first()).toBeVisible();
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.reload();
  await expect(page.locator('#sp-btn-research')).toBeAttached();
  await clickToolbarButton(page, '#sp-btn-research');
  await expect(root).toHaveAttribute('data-expanded', 'false');
  await expect(root).toHaveAttribute('data-navigation', 'sidebar');
  await expect(root).toHaveAttribute('data-compact', 'true');
  await expect(root).toHaveAttribute('data-type-size', 'large');
  await expect(root).toHaveAttribute('data-accent', 'ocean');
  await section(page, 'writing');
  await expect(editor).toHaveValue(prose);
  expect(pageErrors).toEqual([]);
});

test('year chart drills through to matching references, data table, a project and the paper inspector', async ({ page, pageErrors }) => {
  await start(page);
  await page.locator('[data-year]').first().press('Enter');
  await expect(page.locator('[data-clear-atlas]')).toBeVisible();
  await expect(page.locator('[data-match-count]')).toContainText('1 matching paper');
  await page.locator('[data-clear-atlas]').click();
  const atlas = page.locator('[data-section-body]');
  await expect(atlas.locator('[data-result]')).toHaveCount(6);
  await atlas.locator('[data-dimension=left]').selectOption('format');
  await atlas.locator('[data-dimension=right]').selectOption('evidence');
  await atlas.locator('[data-flow] summary').click();
  expectAccessible(await audit(page), 'Atlas with data table');
  await atlas.locator('[data-ri][data-ci]').first().click();
  await expect(page.locator('[data-clear-atlas]')).toBeVisible();
  const paper = await atlas.locator('[data-result] [data-rs-open]').first().getAttribute('data-rs-open');
  await atlas.locator('[data-add-paper]').first().click();
  await expect(atlas.locator('[data-scope=project] span')).toHaveText('1');
  await atlas.locator('[data-scope=project]').click();
  await expect(atlas.locator('[data-result]')).toHaveCount(1);
  await atlas.locator('[data-paper-details]').click();
  await expect(page.locator(`[data-rp-view="${paper}"]`)).toHaveAttribute('aria-current', 'true');
  expect(pageErrors).toEqual([]);
});

test('a claim links papers, counterevidence, a testable idea, a focus goal and the draft', async ({ page, pageErrors, externalRequests }) => {
  await start(page);
  await create(page, 'Research design');
  await section(page, 'evidence');
  await addEntry(page, 'stochastic', 'supports', 'Learning from feedback', 'My first interpretation', true);
  await addEntry(page, 'machine learning', 'challenges', 'Learning from feedback', 'Compare the methods');
  await addEntry(page, 'stochastic', 'context', 'Where does this travel?', 'Check the boundary');
  await page.locator('[data-view=map]').click();
  await expect(page.locator('[data-map-count]')).toContainText('2 claims × 2 papers');
  const lens = page.locator('[data-map-lens=opposing]');
  await lens.click();
  await expect(page.locator('[data-map-count]')).toContainText('1 claim × 2 papers');
  const first = page.locator('[data-row="0"][data-col="0"]');
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-row="0"][data-col="1"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-map-review] [data-evidence]')).toHaveCount(1);
  await page.locator('[data-map-all]').click();
  await expect(page.locator('[data-map-review] [data-evidence]')).toHaveCount(2);
  expectAccessible(await audit(page), 'Interactive claim map');
  await page.locator('[data-map-idea]').click();
  await expect(dialog(page)).toContainText('Learning from feedback');
  const idea = 'Feedback may work differently in screening and recall.';
  await dialog(page).locator('[name=idea]').fill(idea);
  await dialog(page).locator('[name=next]').fill('Compare task designs');
  await submit(page);
  await section(page, 'ideas');
  await expect(page.locator('[data-idea]')).toContainText(idea);
  await page.locator('[data-idea] [data-act=task]').click();
  await expect(dialog(page).locator('[name=task]')).toHaveValue('Compare task designs');
  await submit(page);
  await section(page, 'overview');
  const task = page.locator('.rs-task').filter({ hasText: 'Compare task designs' });
  await task.locator('[data-time-task]').click();
  await expect(page.locator('[data-ff-goal]')).toHaveValue(/Compare task designs/);
  await section(page, 'ideas');
  await page.locator('[data-idea] [data-act=draft]').click();
  await expect(page.locator('.rs-writing-editor')).toHaveValue(idea);
  expect(pageErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('the claim map scrolls within a narrow window and an empty cell keeps the selected source', async ({ page, pageErrors }) => {
  await start(page);
  await section(page, 'papers');
  const ids = ['doc-fsrs', 'doc-citnet', 'doc-epub-book', 'doc-xycut', 'doc-vanilla'];
  for (const id of ids) {
    const pin = page.locator(`.rs-papers-row [data-rp-member="${id}"]`);
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
  }
  await section(page, 'evidence');
  await addEntry(page, 'stochastic', 'context', 'What changes over time?', 'Compare time horizons');
  await page.locator('[data-view=map]').click();
  await page.setViewportSize({ width: 360, height: 770 });
  const size = () => page.locator('.rs-scroll').evaluate((el) => el.scrollWidth - el.clientWidth);
  await expect.poll(size).toBeLessThanOrEqual(1);
  const table = page.locator('.rs-map-table-scroll');
  const cells = table.locator('[data-col]');
  await expect(cells).toHaveCount(5);
  await cells.first().focus();
  for (let index = 1; index < 5; index++) await page.keyboard.press('ArrowRight');
  await expect(cells.last()).toBeFocused();
  const fits = () => page.evaluate(() => {
    const cell = document.activeElement!.getBoundingClientRect();
    const left = document.querySelector('.rs-map-table tbody th')!.getBoundingClientRect().right;
    const right = document.querySelector('.rs-map-table-scroll')!.getBoundingClientRect().right;
    return cell.left >= left - 1 && cell.right <= right + 1;
  });
  await expect.poll(fits).toBe(true);
  for (let index = 4; index > 0; index--) await page.keyboard.press('ArrowLeft');
  await expect(cells.first()).toBeFocused();
  await expect.poll(fits).toBe(true);
  const empty = cells.filter({ has: page.locator('[data-kind=empty]') }).first();
  const selected = await empty.getAttribute('aria-label');
  await empty.click();
  await page.locator('[data-map-add]').click();
  const title = await dialog(page).locator('.rs-source-strip strong').textContent();
  expect(selected).toContain(title);
  await expect(dialog(page).locator('[name=claim]')).toHaveValue('What changes over time?');
  await dialog(page).locator('[name=text]').fill('Check a second source');
  await submit(page);
  await expect.poll(size).toBeLessThanOrEqual(1);
  await expect(page.locator('[data-kind=empty]')).toHaveCount(3);
  expect(pageErrors).toEqual([]);
});

test('unassigned evidence, checked sources, reading notes, export and retrieval practice remain connected', async ({ page, pageErrors }, info) => {
  await start(page);
  await section(page, 'evidence');
  await addEntry(page, 'smart notes', 'method', '', '=My reading note, with "quotes"');
  await page.locator('[data-view=map]').click();
  await page.locator('[data-unassigned]').click();
  await expect(page.locator('[data-filter=unassigned]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-act=edit]').click();
  await dialog(page).locator('[name=checked]').check();
  await dialog(page).locator('[name=claim]').fill('Recall and writing');
  await submit(page);
  // Finishing the last assignment leaves an empty, non-exportable selection.
  await expect(page.locator('[data-filter=unassigned]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-csv]')).toBeDisabled();
  await page.locator('[data-filter=all]').click();
  await expect(page.locator('[data-evidence]')).toHaveCount(1);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-csv]').click()]);
  const file = info.outputPath('evidence.csv');
  await download.saveAs(file);
  const csv = await readFile(file, 'utf8');
  expect(csv).toContain('Recall and writing');
  expect(csv).toContain(`"'=My reading note, with ""quotes"""`);
  await page.locator('[data-act=card]').click();
  await expect(page.locator('#status-toast')).toContainText('Created a flashcard');
  await page.locator('[data-act=card]').click();
  await expect(page.locator('#status-toast')).toContainText('already exists');
  await section(page, 'practice');
  await expect(page.locator('[data-answer]')).toBeVisible();
  await expect(page.locator('[data-section-body]')).not.toContainText('My reading note');
  await page.locator('[data-answer]').fill('A first answer');
  await page.locator('[data-show]').click();
  await expect(page.locator('[data-section-body]')).toContainText('My reading note');
  expectAccessible(await audit(page), 'Revealed evidence and rating');
  await page.locator('button[data-rating=again]').click();
  await page.locator('[data-missed]').click();
  await page.locator('[data-show]').click();
  await page.locator('button[data-rating=recalled]').click();
  await expect(page.locator('[data-missed]')).toHaveCount(0);
  await section(page, 'evidence');
  await page.locator('[data-to-note]').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('folio_knowledge_suites_v1'))).toContain('folio://doc/doc-epub-book');
  expect(pageErrors).toEqual([]);
});
