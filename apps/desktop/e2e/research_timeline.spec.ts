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
      libraryId: 'default', activeId: project.id, projects: [project,
        { ...project, id: 'other', title: 'Second project', evidence: [entry('6', 'doc-fsrs', 'context', 'Review', true, 6)] }],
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
  await expect(page.locator('#rs-editor [name=idea]')).toHaveValue(/Compare 2021 · Supports with 2021 · Challenges.*\?/);
  await page.locator('#rs-editor [name=idea]').fill('Test whether the sampling windows differ');
  await page.locator('#rs-editor [type=submit]').click();
  await expect(page.locator('#rs-editor')).toHaveCount(0);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('folio_research_projects_v1')!).libraries[0].projects[0]);
  expect(saved.ideas[0].paperIds).toEqual(['doc-asreview']);
  expect(saved.ideas[0].text).toBe('Test whether the sampling windows differ');
  expect(saved.ideas[0].prompt).toContain('A · 2021 · Supports');
  expect(saved.ideas[0].prompt).toContain('B · 2021 · Challenges');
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
  await expect(panel(page).locator('[data-act=card]')).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Explore an unlinked idea' }).click();
  await expect(page.locator('#rs-editor')).toContainText('without a paper link');
  await page.locator('#rs-editor [name=idea]').fill('Check against the original when it returns.');
  await page.locator('#rs-editor [type=submit]').click();
  await expect(page.locator('#rs-editor')).toHaveCount(0);
  const idea = await page.evaluate(() => JSON.parse(localStorage.getItem('folio_research_projects_v1')!).libraries[0].projects[0].ideas[0]);
  expect(idea.paperIds).toEqual([]);
  expect(idea.text).toBe('Check against the original when it returns.');
  await expect(panel(page).locator('[data-evidence]')).toHaveCount(1);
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
  await removeEntry(page, '3');
  await page.locator('[data-time-csv]').click();
  await expect(panel(page)).toContainText('This selection has no entries');
  await expect(page.locator('[data-view=timeline]')).toBeFocused();
  await expect(page.locator('[data-time-csv]')).toBeDisabled();
  expect(downloads).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('circle areas use the same scale for years and Unknown at regular and compact widths', async ({ page, pageErrors }) => {
  await openTimeline(page);
  for (const compact of [false, true]) {
    if (compact) {
      await page.locator('[data-customize]').click();
      await page.locator('#rs-editor [name=compact]').check();
      await page.locator('#rs-editor [type=submit]').click();
      await expect(page.locator('.rs-root')).toHaveAttribute('data-compact', 'true');
    }
    for (const width of [320, 375, 1440]) {
      await page.setViewportSize({ width, height: 820 });
      const marks = await page.locator('[data-kind=all] .rs-time-volume').evaluateAll((circles) => circles.map((circle) => {
        const box = circle.getBoundingClientRect();
        const button = circle.closest('button')!;
        const ring = button.querySelector('.rs-time-dash');
        return { count: Number(button.querySelector('strong')!.textContent), width: box.width, height: box.height,
          separateRing: !ring || ring.getBoundingClientRect().width - box.width > 4,
          fits: button.clientWidth >= circle.closest('svg')!.getBoundingClientRect().width };
      }));
      expect(marks.map((m) => m.count)).toEqual([1, 1, 2, 1]);
      for (const mark of marks) {
        expect(mark.fits).toBe(true);
        expect(mark.separateRing).toBe(true);
        expect(mark.width).toBeCloseTo(mark.height, 3);
        expect((mark.width / marks[0].width) ** 2).toBeCloseTo(mark.count, 3);
      }
      expect(await page.locator('.rs-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
  }
  expect(pageErrors).toEqual([]);
});

test('two projects retain independent timeline coordinates and recompute a vanished selection on return', async ({ page, pageErrors }) => {
  await openTimeline(page);
  await page.locator('[data-time-clock]').selectOption('month');
  await page.locator('[data-time-status]').selectOption('unchecked');
  await page.locator('[data-time-claim]').selectOption({ label: 'Claim · Timing' });
  await cell(page, '2025-04', 'challenges').click();
  const visit = async (id: string) => {
    await page.locator('[data-project]').selectOption(id);
    await page.locator('[data-rs-time]').click();
    await expect(page.locator('[data-view=timeline]')).toHaveAttribute('aria-pressed', 'true');
  };
  await visit('other');
  await expect(page.locator('[data-time-clock]')).toHaveValue('year');
  await page.locator('[data-time-clock]').selectOption('decade');
  await cell(page, '2020s', 'context').click();
  await visit('timeline');
  await expect(page.locator('[data-time-clock]')).toHaveValue('month');
  await expect(page.locator('[data-time-status]')).toHaveValue('unchecked');
  await expect(page.locator('[data-time-claim] option:checked')).toHaveText('Claim · Timing');
  await expect(panel(page).locator('[data-evidence]')).toHaveCount(1);
  await expect(panel(page)).toContainText('=Test entry 2');
  await visit('other');
  await expect(page.locator('[data-time-clock]')).toHaveValue('decade');
  await expect(cell(page, '2020s', 'context')).toHaveAttribute('aria-pressed', 'true');
  await removeEntry(page, '2');
  await visit('timeline');
  await expect(panel(page)).toContainText('This selection has no entries');
  await expect(page.locator('[data-time-note]')).toBeDisabled();
  await expect(page.locator('[data-time-task]')).toBeDisabled();
  expect(pageErrors).toEqual([]);
});

const homeLock = 'folio-home-knowledge-writes';
const projectLock = 'folio-research-projects';

async function hold(page: Page, name = homeLock) {
  await page.evaluate((lock) => new Promise<void>((resolve, reject) => {
    void navigator.locks.request(lock, () => new Promise<void>((release) => {
      window.addEventListener('release-timeline', () => release(), { once: true });
      resolve();
    })).catch(reject);
  }), name);
}

async function queued(page: Page, count: number, name = homeLock) {
  await expect.poll(() => page.evaluate(async (lock) =>
    (await navigator.locks.query()).pending?.filter((item) => item.name === lock).length, name)).toBe(count);
}

async function release(page: Page, name = homeLock) {
  await page.evaluate(async (lock) => {
    window.dispatchEvent(new Event('release-timeline'));
    await navigator.locks.request(lock, () => {});
  }, name);
}

async function removeEntry(page: Page, id: string) {
  await page.evaluate((id) => {
    const key = 'folio_research_projects_v1';
    const saved = JSON.parse(localStorage.getItem(key)!);
    const project = saved.libraries[0].projects[0];
    project.evidence = project.evidence.filter((entry: { id: string }) => entry.id !== id);
    localStorage.setItem(key, JSON.stringify(saved));
  }, id);
}

for (const change of ['select another cell', 'remove the selected entry']) {
  test('queued Notes and flashcard writes stop when I ' + change, async ({ page, pageErrors, externalRequests }) => {
    await openTimeline(page);
    await cell(page, '2021', 'supports').click();
    await hold(page);
    const note = page.locator('[data-time-note]');
    const card = panel(page).locator('[data-act=card]');
    await note.click();
    await card.click();
    await queued(page, 2);
    await expect(note).toHaveAttribute('aria-busy', 'true');
    await expect(card).toHaveAttribute('aria-busy', 'true');
    if (change === 'select another cell') await cell(page, '2022', 'supports').click();
    else await removeEntry(page, '1');
    await release(page);
    const saved = await page.evaluate(() => localStorage.getItem('folio_knowledge_suites_v1'));
    expect(saved ?? '').not.toMatch(/=Test entry 1|research-card-1/);
    await expect(panel(page)).not.toContainText('=Test entry 1');
    expect(pageErrors).toEqual([]);
    expect(externalRequests).toEqual([]);
  });
}

test('rapid presses create a single note and flashcard and retain the existing practice card', async ({ page, pageErrors }) => {
  await openTimeline(page);
  await cell(page, '2021', 'supports').click();
  await hold(page);
  const card = panel(page).locator('[data-act=card]');
  await card.click();
  await queued(page, 1);
  await card.click();
  await expect(card).toHaveAttribute('aria-busy', 'true');
  await release(page);
  await expect(card).not.toHaveAttribute('aria-busy', 'true');
  await card.click();
  await expect(page.locator('#status-toast')).toContainText('already exists');
  await hold(page);
  const note = page.locator('[data-time-note]');
  await note.click();
  await queued(page, 1);
  await note.click();
  await expect(note).toHaveAttribute('aria-busy', 'true');
  await release(page);
  await expect(page.locator('#status-toast')).toContainText('Saved a new note');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('folio_knowledge_suites_v1')!));
  expect(saved.obsidian.notes.filter((n: { body: string }) => n.body.includes('=Test entry 1'))).toHaveLength(1);
  expect(saved.anki.cards.filter((c: { id: string }) => c.id === 'research-card-1')).toHaveLength(1);
  expect(pageErrors).toEqual([]);
});

for (const kind of ['task', 'comparison', 'entry idea']) {
  test('a stale ' + kind + ' editor keeps the text after a peer removes evidence', async ({ page, pageErrors, externalRequests }) => {
    await openTimeline(page);
    await cell(page, '2021', 'supports').click();
    if (kind === 'comparison') {
      await page.locator('[data-pin-time]').click();
      await cell(page, '2022', 'supports').click();
      await page.locator('[data-time-group=b]').click();
      await page.locator('[data-time-idea]').click();
    } else if (kind === 'task') await page.locator('[data-time-task]').click();
    else await panel(page).locator('[data-act=idea]').click();
    const editor = page.locator('#rs-editor');
    const field = editor.locator(kind === 'task' ? '[name=task]' : '[name=idea]');
    const text = 'Check the sampling window before drawing a conclusion';
    await field.fill(text);
    // Use the actual second Studio window so the persisted revision advances.
    const peer = await page.context().newPage();
    peer.on('pageerror', (e) => pageErrors.push(e.message));
    await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
    await boot(peer);
    await clickToolbarButton(peer, '#sp-btn-research');
    await peer.locator('[data-section-nav=evidence]').click();
    await peer.locator('[data-evidence="1"] [data-act=remove]').click();
    await peer.locator('#rs-editor [type=submit]').click();
    await expect(peer.locator('[data-evidence="1"]')).toHaveCount(0);
    await peer.close();
    await editor.locator('[type=submit]').click();
    await expect(editor.locator('[role=alert]')).toContainText('latest project');
    await expect(field).toHaveValue(text);
    await expect(field).toBeEnabled();
    const saved = await page.evaluate(() => [localStorage.getItem('folio_research_projects_v1'), localStorage.getItem('folio_home_hub_v10')]);
    expect(saved.join('')).not.toContain(text);
    expect(saved[0]).not.toContain('=Test entry 1"');
    expect(pageErrors).toEqual([]);
    expect(externalRequests).toEqual([]);
  });
}

async function openImportedTimeline(page: Page) {
  await boot(page);
  await page.locator('#hidden-file-picker').setInputFiles({
    name: 'sampling.bib', mimeType: 'text/plain',
    buffer: Buffer.from('@article{samplingTest, title={Local timeline sampling windows}, author={Test, Reader}, year={2001}}'),
  });
  await expect(page.locator('#status-toast')).toContainText('Imported 1 reference');
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-section-nav=evidence]').click();
  await page.locator('[data-add-evidence]').click();
  const form = page.locator('#rs-editor');
  await form.locator('[type=search]').fill('Local timeline sampling windows');
  await form.locator('[name=paper]').selectOption({ index: 1 });
  await form.locator('[name=text]').fill('Imported observation about sampling');
  await form.locator('[name=stance]').selectOption('supports');
  await form.locator('[type=submit]').click();
  await page.locator('[data-view=timeline]').click();
  await cell(page, '2001', 'all').click();
}

test('an unchanged imported source can support an edited comparison, a linked task and a note', async ({ page, pageErrors, externalRequests }) => {
  await openImportedTimeline(page);
  await page.locator('[data-pin-time]').click();
  await cell(page, '2001', 'supports').click();
  await page.locator('[data-time-idea]').click();
  const editor = page.locator('#rs-editor');
  await editor.locator('[name=idea]').fill('What would change under a shorter sampling window?');
  await editor.locator('[type=submit]').click();
  await expect(editor).toHaveCount(0);
  const project = await page.evaluate(() => JSON.parse(localStorage.getItem('folio_research_projects_v1')!).libraries[0].projects[0]);
  expect(project.ideas[0].paperIds).toEqual([project.evidence[0].docId]);
  expect(project.ideas[0].prompt).toContain('Publication year');
  expect(project.ideas[0].prompt).toContain('A · 2001 · All roles / B · 2001 · Supports');
  await page.locator('[data-time-task]').click();
  await editor.locator('[name=task]').fill('Check the original sampling period');
  await editor.locator('[type=submit]').click();
  await expect(editor).toHaveCount(0);
  const home = await page.evaluate(() => JSON.parse(localStorage.getItem('folio_home_hub_v10')!));
  expect(home.todos[0].linkedCitekeys).toHaveLength(1);
  expect(home.todos[0].text).toBe('Check the original sampling period @' + home.todos[0].linkedCitekeys[0]);
  await page.locator('[data-time-note]').click();
  await expect(page.locator('#status-toast')).toContainText('Saved a new note');
  const body = await page.evaluate(() => JSON.parse(localStorage.getItem('folio_knowledge_suites_v1')!).obsidian.notes[0].body);
  expect(body).toContain('## Group A + B');
  expect(body).toContain('folio://doc/' + project.evidence[0].docId);
  expect(body.match(/Imported observation about sampling/g)).toHaveLength(1);
  expect(pageErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

// Simulate a durable peer edit that missed both notification channels.
async function reviseImportedSource(page: Page) {
  await page.evaluate(async () => {
    const open = indexedDB.open('folio-studio-browser-library');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const tx = db.transaction('docs', 'readwrite');
      const store = tx.objectStore('docs');
      const read = store.getAll();
      read.onsuccess = () => {
        const doc = read.result.find((row) => row.title === 'Local timeline sampling windows');
        if (!doc) return tx.abort();
        store.put({ ...doc, title: 'Updated sampling windows', year: 2003 });
      };
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(new Error('Could not revise the imported source'));
      });
    } finally { db.close(); }
  });
}

for (const kind of ['task', 'comparison', 'note and card']) {
  test('the final ' + kind + ' write checks imported metadata after the lock is granted', async ({ page, pageErrors, externalRequests }) => {
    await openImportedTimeline(page);
    const lock = kind === 'comparison' ? projectLock : homeLock;
    await hold(page, lock);
    const editor = page.locator('#rs-editor');
    const text = 'Check coverage across publication years';
    if (kind === 'note and card') {
      await page.locator('[data-time-note]').click();
      await panel(page).locator('[data-act=card]').click();
      await queued(page, 2);
    } else {
      if (kind === 'comparison') {
        await page.locator('[data-pin-time]').click();
        await cell(page, '2001', 'supports').click();
        await page.locator('[data-time-idea]').click();
      } else await page.locator('[data-time-task]').click();
      await editor.locator('textarea').first().fill(text);
      await editor.locator('[type=submit]').click();
      await queued(page, 1, lock);
      await expect(editor.locator('form')).toHaveAttribute('aria-busy', 'true');
    }
    await reviseImportedSource(page);
    await release(page, lock);
    if (kind === 'note and card') {
      await expect(panel(page).locator('[aria-busy=true]')).toHaveCount(0);
      const vault = await page.evaluate(() => localStorage.getItem('folio_knowledge_suites_v1'));
      expect(vault ?? '').not.toContain('Imported observation about sampling');
    } else {
      await expect(editor.locator('[role=alert]')).toContainText('sources');
      await expect(editor.locator('textarea').first()).toHaveValue(text);
      const saved = await page.evaluate(() => [localStorage.getItem('folio_research_projects_v1'), localStorage.getItem('folio_home_hub_v10')]);
      expect(saved.join('')).not.toContain(text);
    }
    expect(pageErrors).toEqual([]);
    expect(externalRequests).toEqual([]);
  });
}
