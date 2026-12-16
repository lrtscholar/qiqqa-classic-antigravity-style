import type { Page } from '@playwright/test';
import { mockNativeHydration } from './native_library_fixture';
import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';

const key = 'folio_knowledge_suites_v1';
async function graph(page: Page, { unlinked = true, native = false, mentionTitle = '' } = {}) {
  await page.addInitScript(({ key, unlinked, native, mentionTitle }) => {
    if (localStorage.getItem(key)) return;
    const note = (id: string, title: string, body: string, tags: string[] = []) => ({
      id, title, body, citationLibraryId: native ? 'library-a' : 'default', folder: '00 Inbox / Fleeting', pinned: false,
      createdAt: '2026-01-01T09:30:00', updatedAt: '2026-01-01T09:30:00',
      frontmatter: { aliases: [], citekey: '', tags, status: 'seedling' },
    });
    localStorage.setItem(key, JSON.stringify({ version: 1, activeSubSuite: 'obsidian', obsidian: {
      activeNoteId: 'a', workspaceMode: 'split', graphHops: '1', notes: mentionTitle ? [
        note('a', 'Reading log', '[@ye2022stochastic] and @ye2022stochastic. Connect research design.'),
        { ...note('d', mentionTitle, ''), frontmatter: { aliases: ['ye2022stochastic', 'research design'],
          citekey: '', tags: [], status: 'seedling' } },
      ] : [
        note('a', 'Reading log', native ? '[[Beta]] and [source](folio://doc/old-native-paper?library=library-a)' :
          '[[Beta]] and [the source](folio://doc/doc-fsrs?library=default)', ['Questions']),
        note('b', 'Beta', '[[Gamma]]'), note('c', 'Gamma', ''), ...(unlinked ? [note('d', 'Unlinked', '')] : []),
      ],
    } }));
  }, { key, unlinked, native, mentionTitle });
  await boot(page);
  await runPaletteAction(page, 'Open Markdown Research Notes');
  await page.locator('[data-obs-mode=graph]').press('Enter');
  await expect(page.locator('#obs-force-svg')).toBeVisible();
}

test('Link keeps its full width beside a long title and only links an uncited alias', async ({ page, pageErrors }) => {
  await page.setViewportSize({ width: 1456, height: 930 });
  const title = 'Reading & methods — ' + 'QualitativeResearch'.repeat(6);
  await graph(page, { mentionTitle: title });
  const inspector = page.locator('.fks-inspector');
  const link = inspector.locator('[data-obs-link-hit]');
  await expect(link).toHaveCount(1);
  await expect(link).toHaveAccessibleName('Link research design in This Note → ' + title);
  await expect(inspector.locator('.fks-mention-heading strong')).toHaveText('This Note → ' + title);
  expect(await link.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
  expect(await inspector.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
  expectAccessible(await audit(page), 'Long note title and Link action');
  await link.press('Enter');
  await expect.poll(() => page.evaluate((key) =>
    JSON.parse(localStorage.getItem(key)!).obsidian.notes.find((note: { id: string }) => note.id === 'a').body, key))
    .toBe('[@ye2022stochastic] and @ye2022stochastic. Connect [[' + title + '|research design]].');
  await expect(link).toHaveCount(0);
  await expect(inspector.locator('[data-fks-open-doc=doc-fsrs]')).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

test('A late catalog refreshes graph links and preserves the live filter, controls and pins', async ({ page, pageErrors }) => {
  await mockNativeHydration(page, true);
  await graph(page, { native: true });
  await page.locator('#obs-graph-list-mode').click();
  const find = page.locator('#obs-graph-find');
  const older = page.locator('[data-graph-open="paper:old-native-paper"]');
  await find.fill('archived');
  await expect(older).toHaveCount(0);
  await page.evaluate(() => window.__folioHydrationTest.finishCatalog());
  await expect(older).toContainText('An archived study');
  await expect(find).toHaveValue('archived');
  await expect(find).toBeFocused();
  await page.locator('#obs-graph-papers').uncheck();
  await expect(older).toHaveCount(0);
  await page.locator('#obs-graph-papers').check();
  await expect(older).toBeVisible();
  await page.locator('#obs-graph-map-mode').click();
  await page.locator('[data-gnode-id="note:a"]').press('Shift+ArrowRight');
  await expect.poll(() => page.evaluate(key =>
    JSON.parse(localStorage.getItem(key)!).obsidian.graphPositions?.['note:a'], key)).toBeTruthy();
  await page.locator('#obs-graph-list-mode').click();
  await older.click();
  await expect(page.locator('[data-reader-document-id="old-native-paper"] #pr-stage')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('Notes graph keeps the active note, link list, scope and paper keyboard actions aligned', async ({ page, pageErrors }) => {
  await graph(page);
  const a = page.locator('[data-gnode-id="note:a"]');
  await expect(a).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('[data-gnode-id="note:c"]')).toHaveCount(0);
  await expect(page.locator('.fks-graph-lines line')).toHaveCount(3);
  await a.press('ArrowRight');
  await expect(page.locator('[data-gnode-id="note:b"]')).toBeFocused();
  await expect(page.locator('#obs-graph-detail')).toContainText('Beta');
  await page.keyboard.press('Home');
  await expect(a).toBeFocused();
  expectAccessible(await audit(page), 'Notes graph');
  await page.locator('#obs-graph-list-mode').press('Enter');
  const find = page.locator('#obs-graph-find');
  await find.fill('ye2022stochastic');
  const paper = page.locator('[data-graph-open="paper:doc-fsrs"]');
  await expect(paper).toBeVisible();
  const tags = page.locator('#obs-graph-tags');
  await tags.press('Space');
  await expect(page.locator('[data-gnode-id="tag:questions"]')).toHaveCount(0);
  await expect(tags).toBeFocused();
  await expect(find).toHaveValue('ye2022stochastic');
  await expect(paper).toBeVisible();
  expectAccessible(await audit(page), 'Notes link list');
  await paper.press('Enter');
  await expect(page.locator('[data-reader-document-id="doc-fsrs"] #pr-stage')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('empty Notes graph preserves link search and rapid pinning cannot undo a filter', async ({ page, pageErrors }) => {
  await graph(page, { unlinked: false });
  await page.locator('#obs-graph-list-mode').click();
  const find = page.locator('#obs-graph-find');
  await find.fill('uses paper');
  await expect(page.locator('#obs-graph-matches')).toContainText('No matches');
  await find.fill('Beta');
  const unlinked = page.locator('#obs-graph-orphans');
  await unlinked.check();
  await expect(page.locator('.fks-graph-empty')).toContainText('No unlinked notes');
  await unlinked.uncheck();
  await expect(find).toBeVisible();
  await expect(find).toHaveValue('Beta');
  await page.locator('#obs-graph-map-mode').click();
  await page.evaluate(() => {
    document.querySelector<HTMLInputElement>('#obs-graph-papers')!.click();
    document.querySelector('[data-gnode-id="note:a"]')!.dispatchEvent(new KeyboardEvent('keydown',
      { key: 'ArrowRight', shiftKey: true, bubbles: true }));
  });
  await expect(page.locator('[data-gnode-id="paper:doc-fsrs"]')).toHaveCount(0);
  await expect(page.locator('[data-gnode-id="note:a"]')).toHaveAttribute('data-pinned', 'true');
  await page.locator('#obs-graph-list-mode').click();
  await expect(find).toHaveValue('Beta');
  expect(pageErrors).toEqual([]);
});

test('drag and keyboard pinning survive a resize, while an ordinary click only opens the note', async ({ page, pageErrors }) => {
  await graph(page);
  const pin = () => page.evaluate(key =>
    JSON.parse(localStorage.getItem(key)!).obsidian.graphPositions['note:a'], key);
  const svg = page.locator('#obs-force-svg');
  const a = page.locator('[data-gnode-id="note:a"] .fks-graph-mark');
  await a.evaluate(el => el.scrollIntoView({ block: 'center' }));
  const box = (await a.boundingBox())!;
  const frame = (await svg.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const dx = x - frame.x > frame.width / 2 ? -35 : 35;
  const dy = y - frame.y > frame.height / 2 ? -25 : 25;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
  await expect.poll(pin).toBeTruthy();
  const saved = await pin();
  expect(Math.abs(saved.x - (x + dx - frame.x) * 820 / frame.width)).toBeLessThan(5);
  expect(Math.abs(saved.y - (y + dy - frame.y) * 500 / frame.height)).toBeLessThan(5);
  await page.setViewportSize({ width: 1010, height: 805 });
  await expect.poll(async () => {
    const resized = (await svg.boundingBox())!, symbol = (await a.boundingBox())!;
    return Math.abs((symbol.x + symbol.width / 2 - resized.x) / resized.width - saved.x / 820);
  }).toBeLessThan(0.01);
  await page.locator('[data-gnode-id="note:a"]').press('Shift+ArrowRight');
  await expect.poll(async () => (await pin()).x).toBeGreaterThan(saved.x);
  await page.locator('#obs-graph-relayout').click();
  await expect.poll(pin).toBeUndefined();
  await expect(page.locator('#obs-graph-relayout')).toBeDisabled();
  await page.evaluate(key => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) document.body.dataset.graphWrites = String(Number(document.body.dataset.graphWrites ?? 0) + 1);
      return set.call(this, name, value);
    };
  }, key);
  await page.locator('[data-gnode-id="note:b"] .fks-graph-mark').click();
  await expect(page.locator('#obs-note-title')).toHaveValue('Beta');
  // Navigation writes the new active note once, with no extra write on pointerup.
  await expect(page.locator('body')).toHaveAttribute('data-graph-writes', '1');
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).obsidian.graphPositions, key)).toEqual({});
  expect(pageErrors).toEqual([]);
});
