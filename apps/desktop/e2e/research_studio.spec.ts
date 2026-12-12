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
