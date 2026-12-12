import type { Page } from '@playwright/test';
import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';

const editor = (page: Page) => page.locator('#rs-editor form');
const section = (page: Page, id: string) => page.locator(`[data-section-nav=${id}]`).click();
const saved = (page: Page) => page.evaluate(() => localStorage.getItem('folio_research_projects_v1'));
async function save(page: Page) {
  await editor(page).locator('[type=submit]').click();
  await expect(editor(page)).toHaveCount(0);
}
async function createNote(page: Page, text: string, checked: boolean) {
  await page.locator('[data-add-evidence]').click();
  await editor(page).locator('[name=paper]').selectOption({ index: 1 });
  await editor(page).locator('[name=text]').fill(text);
  await editor(page).locator('[name=claim]').fill('Mechanism');
  if (checked) await editor(page).locator('[name=checked]').check();
  await save(page);
}

test('guide opens from commands and the toolbar, remembers a goal, and leaves a cancelled decision unchanged', async ({ page, pageErrors, externalRequests }) => {
  await boot(page);
  const before = await saved(page);
  await runPaletteAction(page, 'Research Studio · Project guide');
  const guide = page.getByRole('dialog', { name: 'Project guide' });
  await expect(guide.locator('[data-goal=read]')).toBeFocused();
  await expect(guide.locator('[data-goal]')).toHaveCount(6);
  for (const choice of ['compare', 'idea', 'write', 'recall', 'decide']) {
    await guide.locator(`[data-goal=${choice}]`).click();
    await expect(guide.locator('[data-goal][aria-pressed=true]')).toHaveCount(1);
    await expect(guide.locator('[data-guide-step]').first()).toBeVisible();
  }
  expectAccessible(await audit(page), 'Project guide');
  const viewport = page.viewportSize()!;
  for (const width of [700, 390, 320]) {
    await page.setViewportSize({ width, height: 760 });
    await expect.poll(() => guide.locator('[data-goal]').evaluateAll((buttons) => buttons.filter((button) => {
      const text = document.createRange();
      text.selectNodeContents(button.lastChild!);
      return button.scrollWidth > button.clientWidth + 1 || text.getBoundingClientRect().height > 1.8 * parseFloat(getComputedStyle(button).fontSize);
    }).map((button) => button.textContent?.trim()))).toEqual([]);
  }
  await page.setViewportSize(viewport);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-guide]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(guide.locator('[data-goal=decide]')).toBeFocused();
  await guide.locator('[data-guide-step=decision]').click();
  await expect(editor(page).locator('[name=mode]')).toHaveValue('decision');
  await expect(editor(page).locator('[name=context]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.rs-brief-page')).toContainText('Research brief');
  await expect(page.locator('[data-edit-brief]')).toBeFocused();
  expect(await saved(page)).toBe(before);
  await page.locator('[data-guide]').click();
  await guide.locator('[data-guide-step=export]').click();
  await expect(page.locator('[data-brief-view=export]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-output]')).toBeVisible();
  expect(await saved(page)).toBe(before);
  expect(pageErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('Check evidence replaces a remembered map with the exact pending list and keeps it after edits', async ({ page, pageErrors }) => {
  await boot(page);
  await clickToolbarButton(page, '#sp-btn-research');
  await section(page, 'evidence');
  await createNote(page, 'Verified note', true);
  await createNote(page, 'Check the method', false);
  await createNote(page, 'Check the outcome', false);
  await page.locator('[data-view=map]').click();
  await section(page, 'overview');
  await expect(page.locator('[data-next-step]')).toContainText('Check evidence');
  await page.locator('[data-next-step]').click();
  const matches = page.locator('[data-evidence]');
  await expect(matches).toHaveCount(2);
  await expect(page.locator('[data-filter=unchecked]')).toHaveAttribute('aria-pressed', 'true');
  await matches.filter({ hasText: 'Check the method' }).locator('[data-act=edit]').click();
  await editor(page).locator('[name=checked]').check();
  await save(page);
  await expect(matches).toHaveCount(1);
  await expect(matches).toContainText('Check the outcome');
  await page.locator('[data-filter=all]').click();
  await expect(matches).toHaveCount(3);
  await page.locator('[data-view=map]').click();
  await page.locator('[data-guide]').click();
  await page.locator('[data-goal=compare]').click();
  await expect(page.locator('[data-guide-step=unchecked]')).toContainText('1 to check');
  await page.locator('[data-guide-step=unchecked]').click();
  await expect(matches).toHaveCount(1);
  await expect(matches).toContainText('Check the outcome');
  expect(pageErrors).toEqual([]);
});

test('a project change in a peer window cannot redirect a guide step into another project', async ({ page, pageErrors }) => {
  await boot(page);
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-guide]').click();
  const other = await page.context().newPage();
  other.on('pageerror', (e) => pageErrors.push(e.message));
  await other.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(other);
  await clickToolbarButton(other, '#sp-btn-research');
  await other.locator('[data-new-project]').click();
  await editor(other).locator('[name=title]').fill('Second project');
  await save(other);
  await expect.poll(() => saved(page)).toContain('Second project');
  await page.locator('[data-guide-step=question]').click();
  await expect(page.locator('[data-project] option:checked')).toHaveText('Second project');
  await expect(editor(page)).toHaveCount(0);
  await expect(page.locator('[data-guide]')).toBeFocused();
  await other.close();
  expect(pageErrors).toEqual([]);
});

test('a new paper choice resets remembered filters once and a completed assignment stays empty', async ({ page, pageErrors }) => {
  await boot(page);
  await clickToolbarButton(page, '#sp-btn-research');
  await section(page, 'papers');
  await page.locator('[data-rp-scope=project]').click();
  await page.locator('[data-rp-search]').fill('No paper like this');
  await section(page, 'overview');
  await section(page, 'papers');
  await expect(page.locator('[data-rp-search]')).toHaveValue('No paper like this');
  await page.locator('[data-guide]').click();
  await page.locator('[data-guide-step=papers]').click();
  await expect(page.locator('[data-rp-search]')).toHaveValue('');
  await expect(page.locator('[data-rp-scope=library]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-rp-view]').first()).toBeVisible();
  await section(page, 'evidence');
  await createNote(page, 'Assigned before the review', true);
  await page.locator('[data-add-evidence]').click();
  await editor(page).locator('[name=paper]').selectOption({ index: 1 });
  await editor(page).locator('[name=text]').fill('Unassigned note');
  await save(page);
  await page.locator('[data-guide]').click();
  await page.locator('[data-goal=compare]').click();
  await page.locator('[data-guide-step=unassigned]').click();
  await expect(page.locator('[data-evidence]')).toHaveCount(1);
  await page.locator('[data-act=edit]').click();
  await editor(page).locator('[name=claim]').fill('Mechanism');
  await save(page);
  await expect(page.locator('[data-filter=unassigned]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-results]')).toContainText('Every entry now has a claim');
  await expect(page.locator('[data-csv]')).toBeDisabled();
  await page.locator('[data-filter=all]').click();
  await expect(page.locator('[data-evidence]')).toHaveCount(2);
  expect(pageErrors).toEqual([]);
});

test('stale dashboard and edited draft cannot offer steps for different project content', async ({ page, pageErrors }) => {
  await boot(page);
  await clickToolbarButton(page, '#sp-btn-research');
  await section(page, 'evidence');
  await createNote(page, 'Review before drafting', false);
  await section(page, 'overview');
  const peer = await page.context().newPage();
  peer.on('pageerror', (e) => pageErrors.push(e.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(peer);
  await clickToolbarButton(peer, '#sp-btn-research');
  await peer.locator('[data-new-project]').click();
  await editor(peer).locator('[name=title]').fill('Working copy');
  await save(peer);
  await page.locator('[data-next-step]').click();
  await expect(page.locator('[data-next-step]')).toBeFocused();
  await expect(page.locator('[data-project] option:checked')).toHaveText('Working copy');
  await section(page, 'writing');
  await peer.locator('[data-project-editor]').first().click();
  await editor(peer).locator('[name=question]').fill('Question from the other window');
  await save(peer);
  await page.locator('.rs-writing-editor').fill('Local finding from this window');
  await expect.poll(() => saved(page)).toContain('Local finding from this window');
  await page.locator('[data-guide]').click();
  await expect(page.locator('[data-guide]')).toBeFocused();
  await expect(page.locator('#rs-guide')).toHaveCount(0);
  await expect(page.locator('.rs-writing-editor')).toHaveValue('Local finding from this window');
  await page.locator('[data-guide]').click();
  await page.locator('[data-guide-step=question]').click();
  await expect(editor(page).locator('[name=question]')).toHaveValue('Question from the other window');
  await peer.close();
  expect(pageErrors).toEqual([]);
});

test('guide refinements never widen an export after checking or assigning the last match', async ({ page, pageErrors }) => {
  await boot(page);
  await clickToolbarButton(page, '#sp-btn-research');
  await section(page, 'evidence');
  let secondTitle = '';
  for (const [index, text] of ['Study population', 'Protocol amendment'].entries()) {
    await page.locator('[data-add-evidence]').click();
    const papers = editor(page).locator('[name=paper]');
    if (index === 0) secondTitle = (await papers.locator('option').nth(2).innerText()).split(' (')[0];
    else await editor(page).locator('#rs-evidence-search').fill(secondTitle);
    await papers.selectOption({ index: 1 });
    await editor(page).locator('[name=text]').fill(text);
    await save(page);
  }
  for (const kind of ['unchecked', 'unassigned']) {
    await page.locator('[data-guide]').click();
    await page.locator('[data-goal=compare]').click();
    await page.locator(`[data-guide-step=${kind}]`).click();
    const source = page.locator('.rs-evidence-tools [data-source]');
    const query = page.locator('.rs-evidence-tools [data-query]');
    if (kind === 'unchecked') await query.fill('Protocol');
    else await source.selectOption({ index: 1 });
    const selected = await source.inputValue();
    await expect(page.locator('[data-evidence]')).toHaveCount(1);
    await page.locator('[data-act=edit]').click();
    if (kind === 'unchecked') await editor(page).locator('[name=checked]').check();
    else await editor(page).locator('[name=claim]').fill('Population');
    await save(page);
    await expect(source).toHaveValue(selected);
    await expect(query).toHaveValue(kind === 'unchecked' ? 'Protocol' : '');
    await expect(page.locator('[data-evidence]')).toHaveCount(0);
    for (const attr of ['csv', 'to-note', 'to-calc']) await expect(page.locator(`[data-${attr}]`)).toBeDisabled();
    await page.locator('[data-clear-filters]').click();
    await expect(page.locator('[data-filter=all]')).toBeFocused();
    await expect(page.locator('[data-evidence]')).toHaveCount(2);
  }
  expect(pageErrors).toEqual([]);
});

test('a short viewport reveals the selected goal and the unavailable source', async ({ page, pageErrors }) => {
  await page.addInitScript(() => {
    const project = {
      id: 'short', title: 'A long title '.repeat(7), question: '', archived: false, paperIds: ['absent'],
      draft: '', wordTarget: 500, updatedAt: '', ideas: [], reviews: [],
      evidence: [{
        id: 'one', docId: 'absent', kind: 'Reading note', text: 'Check the record',
        claim: '', title: 'Unavailable book', interpretation: '', stance: 'context', checked: false, createdAt: '',
      }],
    };
    localStorage.setItem('folio_research_projects_v1', JSON.stringify({ version: 1, libraries: [{
      libraryId: 'default', activeId: project.id, projects: [project],
    }] }));
  });
  await boot(page);
  await runPaletteAction(page, 'Research Studio · Project guide');
  const goal = page.locator('[data-goal=recall]');
  await goal.click();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 320, height: 320 });
  await page.locator('[data-guide]').click();
  await expect(goal).toBeFocused();
  await expect(goal).toBeInViewport({ ratio: .98 });
  await page.setViewportSize({ width: 1024, height: 576 });
  await page.locator('[data-guide-missing]').click();
  const lens = page.locator('[data-lens]');
  await expect(lens).toHaveValue('missing');
  await expect(lens).toBeFocused();
  await expect(lens).toBeInViewport({ ratio: .98 });
  await expect(page.locator('[data-check-list] h4')).toBeInViewport();
  expect(pageErrors).toEqual([]);
});

test('a new catalog while the guide is open restores the live trigger instead of a stale editor', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Research Studio · Project guide');
  const peer = await page.context().newPage();
  peer.on('pageerror', (e) => pageErrors.push(e.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(peer);
  const original = await page.locator('[data-guide]').elementHandle();
  await peer.locator('#hidden-file-picker').setInputFiles({
    name: 'guide.bib', mimeType: 'text/plain', buffer: Buffer.from('@article{guideRef, title={Guide test only}, author={Example, Alice}, year={2001}}'),
  });
  await expect(peer.locator('#status-toast')).toContainText('Imported 1 reference');
  await expect.poll(() => original.evaluate((el) => el.isConnected)).toBe(false);
  await page.locator('[data-guide-step=question]').click();
  await expect(editor(page)).toHaveCount(0);
  await expect(page.locator('[data-guide]')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.locator('[data-guide-step=question]').click();
  await expect(editor(page)).toBeVisible();
  await peer.close();
  expect(pageErrors).toEqual([]);
});

test('a local draft that saves during the guide refreshes the step without blaming a peer', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Research Studio · Project draft');
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    void navigator.locks.request('folio-research-projects', () => new Promise<void>((release) => {
      window.addEventListener('resume-test-writer', () => release(), { once: true });
      resolve();
    })).catch(reject);
  }));
  await page.locator('.rs-writing-editor').fill('Draft written by this window');
  await page.locator('[data-guide]').click();
  await page.locator('[data-goal=write]').click();
  await page.evaluate(() => window.dispatchEvent(new Event('resume-test-writer')));
  await expect.poll(() => saved(page)).toContain('Draft written by this window');
  await page.locator('[data-guide-step=review]').click();
  await expect(page.locator('#status-toast')).toContainText('The project changed. Review the latest steps');
  await expect(page.locator('[data-guide]')).toBeFocused();
  await expect(page.locator('.rs-writing-editor')).toHaveValue('Draft written by this window');
  expect(pageErrors).toEqual([]);
});
