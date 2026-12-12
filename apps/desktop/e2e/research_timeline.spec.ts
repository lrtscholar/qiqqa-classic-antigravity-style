import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { audit, boot, clickToolbarButton, expect, expectAccessible, test } from './fixtures';

async function openTimeline(page: Page) {
  await page.addInitScript(() => {
    const entry = (id: string, docId: string, stance: string, claim: string, checked: boolean, month: number) => ({
      id, docId, title: docId, text: `=Test entry ${id}`, page: 2, interpretation: 'Review “A + B”',
      claim, stance, checked, kind: 'Reading note', createdAt: `2025-${String(month).padStart(2, '0')}-06T10:30:00Z`,
    });
    const evidence = [
      entry('1', 'doc-asreview', 'supports', 'Timing', true, 1),
      entry('2', 'doc-asreview', 'challenges', 'Timing', false, 4),
      entry('3', 'doc-fsrs', 'supports', 'Timing', false, 3),
      entry('4', 'doc-epub-book', 'context', '', true, 2),
      entry('5', 'removed', 'method', 'Missing source', true, 5),
      ...Array.from({ length: 8 }, (_, n) => entry(`context-${n}`, 'doc-vanilla', 'context', '<The scope & limits>', false, 5 + n)),
    ];
    const project = {
      id: 'timeline', title: 'Timeline test', question: 'Does timing matter?', archived: false,
      paperIds: ['doc-asreview', 'doc-fsrs', 'doc-epub-book', 'doc-vanilla'],
      evidence, draft: '', ideas: [], reviews: [], wordTarget: 900, updatedAt: '',
    };
    localStorage.setItem('folio_research_projects_v1', JSON.stringify({ version: 1, libraries: [{
      libraryId: 'default', activeId: project.id, projects: [project],
    }] }));
  });
  await boot(page);
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-rs-time]').click();
  await expect(page.locator('[data-view=timeline]')).toHaveAttribute('aria-pressed', 'true');
}
const cell = (page: Page, date: string, role: string) => page.locator(`[data-time-cell][data-role="${role}"][title^="${date} ·"]`);
const panel = (page: Page) => page.locator('#rs-time-results');

test('compare sources with the keyboard, inspect overlap and export only the chosen group', async ({ page, pageErrors, externalRequests }, info) => {
  await openTimeline(page);
  await expect(page.locator('.rs-time-summary')).toContainText('5 sources · 13 entries');
  await expect(page.locator('.rs-time-summary')).toContainText('1 unavailable');
  await expect(cell(page, '2022', 'all')).toHaveText('2');
  await expect(cell(page, '2021', 'all')).toHaveAccessibleName(/1 source · 2 entries · 1 checked/);
  await cell(page, '2021', 'all').focus();
  await page.keyboard.press('ArrowDown');
  await expect(cell(page, '2021', 'supports')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(panel(page).locator('[data-evidence]')).toHaveCount(1);
  await page.locator('[data-pin-time]').click();
  await expect(cell(page, '2021', 'supports')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(panel(page)).toContainText('1 source in both groups');
  await page.locator('[data-time-group=shared]').click();
  await expect(panel(page).locator('[data-evidence]')).toHaveCount(2);
  await page.locator('[data-time-group=b]').click();
  await expect(panel(page).locator('[data-evidence]')).toHaveCount(1);
  await expect(panel(page)).toContainText('=Test entry 2');
  expectAccessible(await audit(page), 'Evidence timeline comparison');
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-time-csv]').click()]);
  const path = info.outputPath('timeline.csv');
  await download.saveAs(path);
  const csv = await readFile(path, 'utf8');
  expect(csv).toContain("'=Test entry 2");
  expect(csv).toContain('"B","Publication year","2021","Sample"');
  expect(csv).not.toContain('=Test entry 1');
  await page.locator('[data-time-idea]').click();
  await expect(page.locator('#rs-editor')).toContainText('2021 · Supports');
  await expect(page.locator('#rs-editor')).toContainText('2021 · Challenges');
  await page.locator('#rs-editor [name=idea]').fill('Test whether the sampling windows differ');
  await page.locator('#rs-editor [type=submit]').click();
  await expect(page.locator('#rs-editor')).toHaveCount(0);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('folio_research_projects_v1')!).libraries[0].projects[0]);
  expect(saved.ideas[0].paperIds).toEqual(['doc-asreview']);
  await expect(page.locator('[data-time-group=b]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-time-task]').click();
  await expect(page.locator('#rs-editor [name=task]')).toHaveValue(/Review 1 entry/);
  await page.keyboard.press('Escape');
  await page.locator('[data-time-note]').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('folio_knowledge_suites_v1'))).toContain('=Test entry 2');
  const notes = await page.evaluate(() => localStorage.getItem('folio_knowledge_suites_v1'));
  expect(notes).not.toContain('=Test entry 1');
  expect(notes).toContain('folio://doc/doc-asreview');
  expect(pageErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('changing a selected entry never widens the scope, including when the claim disappears', async ({ page, pageErrors }) => {
  await openTimeline(page);
  await page.locator('[data-time-claim]').selectOption({ label: 'Claim · Timing' });
  await page.locator('[data-time-status]').selectOption('unchecked');
  await cell(page, '2021', 'challenges').click();
  await panel(page).locator('[data-act=edit]').click();
  await page.locator('#rs-editor [name=checked]').check();
  await page.locator('#rs-editor [type=submit]').click();
  await expect(panel(page)).toContainText('This selection has no entries');
  await expect(page.locator('[data-time-csv]')).toBeDisabled();
  await expect(page.locator('[data-time-note]')).toBeDisabled();
  await expect(page.locator('[data-time-table]')).toBeDisabled();
  await page.locator('[data-clear-time]').click();
  await expect(panel(page).locator('[data-evidence]')).toHaveCount(1);
  await page.locator('[data-time-reset]').click();
  await page.locator('[data-time-claim]').selectOption({ label: 'No claim' });
  await panel(page).locator('[data-act=edit]').click();
  await page.locator('#rs-editor [name=claim]').fill('Assigned now');
  await page.locator('#rs-editor [type=submit]').click();
  await expect(page.locator('[data-time-claim] option:checked')).toHaveText('No claim (no entries)');
  await expect(page.locator('[data-time-csv]')).toBeDisabled();
  await page.locator('[data-time-reset]').click();
  await cell(page, 'Unknown', 'method').click();
  await expect(panel(page)).toContainText('Source unavailable');
  await expect(panel(page).locator('[data-act=source]')).toHaveCount(0);
  await page.locator('[data-view=map]').click();
  await expect(page.locator('[data-map-table]')).toBeVisible();
  await page.locator('[data-view=list]').click();
  await expect(page.locator('[data-filter=all]')).toHaveAttribute('aria-pressed', 'true');
  expect(pageErrors).toEqual([]);
});

test('month paging, pinning across pages and narrow navigation work without horizontal page overflow', async ({ page, pageErrors }) => {
  await openTimeline(page);
  await page.locator('[data-time-clock]').selectOption('month');
  await expect(page.locator('.rs-time-summary')).toContainText('5–12 of 12');
  await cell(page, '2025-12', 'all').click();
  await page.locator('[data-pin-time]').click();
  await page.locator('[data-time-page=older]').click();
  await expect(page.locator('.rs-time-summary')).toContainText('1–8 of 12');
  await cell(page, '2025-01', 'all').click();
  await expect(panel(page)).toContainText('2025-12 · All roles');
  await expect(panel(page)).toContainText('2025-01 · All roles');
  await page.locator('[data-time-group=shared]').click();
  await expect(page.locator('[data-time-task]')).toBeDisabled();
  await page.setViewportSize({ width: 375, height: 740 });
  await page.locator('[data-time-inspect]').click();
  await expect(panel(page)).toBeFocused();
  await page.locator('[data-time-back]').click();
  await expect(cell(page, '2025-01', 'all')).toBeFocused();
  await page.keyboard.press('End');
  await expect(cell(page, '2025-08', 'all')).toBeFocused();
  await expect(cell(page, '2025-08', 'all')).toBeInViewport({ ratio: .98 });
  await page.keyboard.press('Home');
  const unobstructed = await page.evaluate(() => {
    const cell = document.activeElement!.getBoundingClientRect();
    const row = document.querySelector('.rs-time-table tbody th')!.getBoundingClientRect();
    const scroll = document.querySelector('.rs-scroll')!;
    return cell.left >= row.right && scroll.scrollWidth <= scroll.clientWidth + 1;
  });
  expect(unobstructed).toBe(true);
  await page.locator('[data-time-reset]').click();
  await page.locator('[data-time-clock]').selectOption('decade');
  await expect(cell(page, '2020s', 'all')).toHaveText('3');
  await page.locator('[data-time-claim]').selectOption({ label: 'Claim · <The scope & limits>' });
  await expect(page.locator('[data-time-claim]')).toHaveAttribute('title', 'Claim · <The scope & limits>');
  await expect(panel(page).locator('[data-evidence]')).toHaveCount(8);
  expect(pageErrors).toEqual([]);
});

test('a changed project must be reviewed before a timeline handoff', async ({ page, pageErrors }) => {
  await openTimeline(page);
  const downloads: string[] = [];
  page.on('download', (file) => downloads.push(file.suggestedFilename()));
  await cell(page, '2022', 'supports').click();
  await page.evaluate(() => {
    const key = 'folio_research_projects_v1';
    const saved = JSON.parse(localStorage.getItem(key)!);
    saved.libraries[0].projects[0].evidence = saved.libraries[0].projects[0].evidence.filter((e: { id: string }) => e.id !== '3');
    localStorage.setItem(key, JSON.stringify(saved));
  });
  await page.locator('[data-time-csv]').click();
  await expect(panel(page)).toContainText('This selection has no entries');
  await expect(page.locator('[data-view=timeline]')).toBeFocused();
  await expect(page.locator('[data-time-csv]')).toBeDisabled();
  expect(downloads).toEqual([]);
  expect(pageErrors).toEqual([]);
});
