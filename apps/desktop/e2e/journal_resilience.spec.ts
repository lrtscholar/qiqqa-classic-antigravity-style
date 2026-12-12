import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';

const key = 'folio_journal_alerts_v10';
const search = (page: Page) => page.getByRole('searchbox', { name: 'Filter saved articles' });
const cards = (page: Page) => page.locator('[data-jw-card-doi]');
const saved = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), key);

async function seed(page: Page, count = 3) {
  await page.addInitScript(({ key, count }) => {
    if (localStorage.getItem(key)) return;
    const titles = ['Memory and institutions', 'Brisk market change', 'Institutions and trust'];
    const now = Date.now();
    const localPool = Array.from({ length: count }, (_, i) => ({
      doi: '10.1000/fixture.' + i,
      title: count === 3 ? titles[i] : `Memory in ${i % 2 ? 'firms' : 'institutions'} across regions (${i})`,
      authors: ['Lee, J.'], authors_display: 'Lee, J.', year: 2026, published_date: '2026-04-12',
      venue: 'Academy of Management Review', issns: ['0363-7425'], cited_by_count: i,
      abstract_text: 'Longitudinal evidence about organizational change in comparative research.',
      work_type: 'journal-article', url: '', citekey: 'lee' + i, bibtex: `@article{lee${i}}`,
      syncSource: 'crossref-live', downloadedAtMs: now,
    }));
    localStorage.setItem('folio_journal_seen_v1', String(now - 1000));
    localStorage.setItem(key, JSON.stringify({ localPool, savedAlerts: [], starredDois: [], readDois: [], lastSyncSource: 'crossref-live' }));
  }, { key, count });
}

async function open(page: Page) {
  await boot(page);
  await runPaletteAction(page, 'ABDC (A* & A)');
  await expect(search(page)).toBeVisible();
}

async function openPeer(page: Page, requests: string[], errors: string[], stale = false) {
  const peer = await page.context().newPage();
  if (stale) {
    // Simulate a suspended window. Install this before any application storage listeners.
    await peer.addInitScript((key) => {
      window.addEventListener('storage', (e) => { if (e.key === key) e.stopImmediatePropagation(); }, true);
    }, key);
  }
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => {
    requests.push(route.request().url());
    return route.abort('internetdisconnected');
  });
  peer.on('pageerror', (e) => errors.push(e.message));
  await open(peer);
  return peer;
}

async function denyJournalWrites(page: Page, which = key) {
  await page.evaluate((key) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === key) throw new DOMException('Storage full', 'QuotaExceededError');
      original.call(this, k, v);
    };
    window.addEventListener('allow-journal-writes', () => { Storage.prototype.setItem = original; }, { once: true });
  }, which);
}

async function retry(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('allow-journal-writes')));
  await page.getByRole('button', { name: 'Retry save' }).click();
  await expect(page.locator('#jw-retry')).toHaveCount(0);
}

test('two windows keep independent changes through a stale sort, concurrent stars and both reloads', async ({ page, externalRequests, pageErrors }) => {
  await seed(page);
  await open(page);
  const peer = await openPeer(page, externalRequests, pageErrors, true);
  await cards(page).first().locator('[data-jw-star]').click();
  await page.locator('#jw-save-view').click();
  await expect(page.locator('[data-jw-alert]')).toHaveCount(1);
  await expect.poll(async () => (await saved(peer)).starredDois).toEqual(['10.1000/fixture.0']);
  await expect(peer.locator('[data-jw-alert]')).toHaveCount(0);
  await peer.getByRole('combobox', { name: 'Sort', exact: true }).selectOption('rank');
  await expect.poll(async () => (await saved(page)).sortBy).toBe('rank');
  await expect(peer.locator('[data-jw-alert]')).toHaveCount(1);
  await Promise.all([
    page.locator('[data-jw-star="10.1000/fixture.1"]').click(),
    peer.locator('[data-jw-star="10.1000/fixture.2"]').click(),
  ]);
  await expect.poll(async () => (await saved(page)).starredDois.length).toBe(3);
  for (const target of [peer, page]) {
    await open(target);
    await expect(target.locator('[data-jw-star][aria-pressed="true"]')).toHaveCount(3);
    await expect(target.locator('[data-jw-alert]')).toHaveCount(1);
    await expect(target.locator('#jw-sort')).toHaveValue('rank');
  }
  expect(externalRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('a rejected view stays pending until a successful retry, preserving a later peer edit', async ({ page, externalRequests, pageErrors }) => {
  await seed(page);
  await open(page);
  const peer = await openPeer(page, externalRequests, pageErrors);
  await denyJournalWrites(page);
  await page.locator('#jw-save-view').click();
  await expect(page.locator('.jw-save-error [role="alert"]')).toContainText('Could not save');
  await expect(page.locator('#status-toast')).not.toContainText('Saved “');
  await expect(page.locator('[data-jw-alert]')).toHaveCount(0);
  expect((await saved(page)).savedAlerts).toEqual([]);
  await cards(peer).first().locator('[data-jw-star]').click();
  await expect.poll(async () => (await saved(page)).starredDois.length).toBe(1);
  await retry(page);
  await expect(peer.locator('[data-jw-alert]')).toHaveCount(1);
  await open(page);
  await expect(page.locator('[data-jw-alert]')).toHaveCount(1);
  await expect(page.locator('[data-jw-star][aria-pressed="true"]')).toHaveCount(1);
  expect(externalRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('a rejected search retries in a browser without Web Locks and a preset retires the earlier query', async ({ page, externalRequests, pageErrors }) => {
  await seed(page);
  await open(page);
  await page.evaluate(() => { Object.defineProperty(navigator, 'locks', { value: undefined }); });
  await denyJournalWrites(page, 'folio_journal_query_v1');
  await search(page).fill('brisk');
  await expect(page.locator('.jw-save-error [role="alert"]')).toContainText('search text');
  await expect(search(page)).toHaveValue('brisk');
  await expect(search(page)).toBeFocused();
  await retry(page);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('folio_journal_query_v1')!).q)).toBe('brisk');
  await page.locator('#jw-new-input').fill('institutions');
  await page.locator('#jw-new-input').press('Enter');
  await expect(search(page)).toHaveValue('');
  await open(page);
  await expect(search(page)).toHaveValue('');
  await expect(cards(page)).toHaveCount(2);
  expect(externalRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('a delayed Sync merges once with edits from another window and retries a failed save offline', async ({ page, externalRequests, pageErrors }) => {
  await seed(page);
  await open(page);
  const peer = await openPeer(page, externalRequests, pageErrors);
  const requested: string[] = [];
  const gate = Promise.withResolvers<void>();
  await page.route('https://api.crossref.org/**', (route) => {
    requested.push('crossref');
    return route.fulfill({ json: { message: { items: [{
      DOI: '10.1000/fixture.crossref', title: ['Crossref result'], published: { 'date-parts': [[2026, 12, 1]] },
    }] } } });
  });
  await page.route('https://api.openalex.org/**', async (route) => {
    requested.push('openalex');
    await gate.promise;
    await route.fulfill({ json: { results: [{
      doi: 'https://doi.org/10.1000/fixture.alex', title: 'OpenAlex result', type: 'article', publication_year: 2026,
    }] } });
  });
  expect(requested).toEqual([]);
  await denyJournalWrites(page);
  await page.getByRole('button', { name: 'Sync articles' }).click();
  try {
    await expect.poll(() => requested).toEqual(['crossref', 'openalex']);
    await peer.locator('#jw-save-view').click();
    await cards(peer).first().locator('[data-jw-star]').click();
    await expect.poll(async () => (await saved(peer)).starredDois.length).toBe(1);
  } finally { gate.resolve(); }
  await expect(page.locator('.jw-save-error [role="alert"]')).toContainText('downloaded articles');
  expect((await saved(page)).localPool).toHaveLength(3);
  await retry(page);
  await expect(cards(peer)).toHaveCount(5);
  await open(page);
  const state = await saved(page);
  expect(state.savedAlerts).toHaveLength(1);
  expect(state.starredDois).toEqual(['10.1000/fixture.0']);
  expect(state.localPool).toHaveLength(5);
  expect(state.lastSyncAddedCount).toBe(2);
  expect(requested).toEqual(['crossref', 'openalex']);
  expect(externalRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('the named filters and current keyword reflect the articles on screen, even after a saved view reopens', async ({ page, externalRequests, pageErrors }) => {
  await seed(page);
  await open(page);
  for (const name of ['Status', 'Year', 'Citations', 'Sort']) {
    await expect(page.getByRole('combobox', { name, exact: true })).toBeVisible();
  }
  await search(page).fill('brisk');
  await expect(cards(page)).toHaveCount(1);
  await page.locator('#jw-new-input').fill('institutions');
  await page.getByRole('button', { name: 'Save filter preset' }).click();
  await expect(search(page)).toHaveValue('');
  await expect(page.locator('[data-jw-alert][aria-current=true]')).toContainText('2 new');
  await expect(cards(page)).toHaveCount(2);
  await search(page).fill('brisk');
  await expect(cards(page)).toHaveCount(0);
  await search(page).fill('brisk OR trust');
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toContainText('Institutions and trust');
  await page.locator('#jw-save-view').click();
  const view = page.locator('[data-jw-alert]').filter({ hasText: 'View:' });
  await expect(view).toContainText('1 new');
  await page.locator('#jw-reset-filters').click();
  await expect(cards(page)).toHaveCount(3);
  await view.click();
  await expect(cards(page)).toHaveCount(1);
  await expect(view).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('[data-jw-alert][aria-current]')).toHaveCount(1);
  await expect(cards(page)).toContainText('Institutions and trust');
  await open(page);
  await expect(cards(page)).toHaveCount(1);
  await expect(view).toHaveAttribute('aria-current', 'true');
  await expect(search(page)).toHaveValue('brisk OR trust');
  expect(externalRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('shortcuts require card focus and hand off after a star, hide or import removes an article', async ({ page, externalRequests, pageErrors }) => {
  await seed(page);
  await open(page);
  const sync = page.locator('#jw-sync-pool');
  await cards(page).first().focus();
  await sync.focus();
  await page.keyboard.press('x');
  await page.keyboard.press('s');
  await expect(sync).toBeFocused();
  await expect(cards(page)).toHaveCount(3);
  await expect(page.locator('[data-jw-star][aria-pressed=true]')).toHaveCount(0);
  for (const i of [0, 1]) {
    await cards(page).nth(i).focus();
    await page.keyboard.press('s');
    await expect(cards(page).nth(i).locator('[data-jw-star]')).toHaveAttribute('aria-pressed', 'true');
    await expect(cards(page).nth(i)).toBeFocused();
  }
  const status = page.getByRole('combobox', { name: 'Status', exact: true });
  await status.focus();
  await status.selectOption('starred');
  await expect.poll(async () => (await saved(page)).statusFilter).toBe('starred');
  await expect(status).toBeFocused();
  await expect(cards(page)).toHaveCount(2);
  await cards(page).first().focus();
  await page.keyboard.press('s');
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toBeFocused();
  await expect(cards(page)).toContainText('Brisk market change');
  await page.keyboard.press('x');
  await expect(cards(page)).toHaveCount(0);
  await expect(search(page)).toBeFocused();
  await status.selectOption('unread');
  await expect.poll(async () => (await saved(page)).statusFilter).toBe('unread');
  await expect(cards(page)).toHaveCount(2);
  await cards(page).first().focus();
  await page.keyboard.press('i');
  await expect.poll(async () => (await saved(page)).readDois).toContain('10.1000/fixture.0');
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toBeFocused();
  await expect(cards(page)).toContainText('Institutions and trust');
  expect(externalRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('directory filtering keeps the input and a saved venue, watchlist and tier survive reload', async ({ page, externalRequests, pageErrors }) => {
  await seed(page);
  await open(page);
  await page.getByRole('button', { name: 'Directory', exact: true }).click();
  const directory = page.getByRole('searchbox', { name: 'Filter journal directory' });
  await directory.pressSequentially('0363-7425');
  await expect(directory).toBeFocused();
  await page.getByRole('button', { name: 'Show articles (3)' }).click();
  await expect(page.locator('#jw-venue')).toHaveValue('0363-7425');
  await page.locator('[data-jw-rank="ABDC A*"]').click();
  await page.locator('#jw-author-input').fill('Lee');
  await page.locator('#jw-author-input').press('Enter');
  await expect(page.locator('[data-jw-filter-author]')).toHaveText('Lee');
  await page.locator('#jw-save-view').click();
  await expect(page.locator('[data-jw-alert][aria-current]')).toContainText('ISSN 0363-7425');
  await open(page);
  await expect(page.locator('#jw-venue')).toHaveValue('0363-7425');
  await expect(page.locator('[data-jw-rank="ABDC A*"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-jw-filter-author]')).toHaveText('Lee');
  expect(externalRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

for (const count of [1200, 3000]) {
  test(`typing and page navigation stay responsive with ${count} downloaded articles`, async ({ page, externalRequests, pageErrors }, info) => {
    await seed(page, count);
    await open(page);
    const box = search(page);
    await expect(cards(page)).toHaveCount(20);
    if (process.env.JOURNAL_SCREENSHOT) {
      await page.screenshot({ path: info.outputPath('journal.png') });
    }
    await box.evaluate((input) => {
      const meter = document.createElement('output');
      meter.hidden = true;
      meter.id = 'input-times';
      document.body.append(meter);
      let captured = 0;
      const samples: number[] = [];
      window.addEventListener('input', (event) => {
        if (event.target === input) captured = performance.now();
      }, true);
      window.addEventListener('input', (event) => {
        if (event.target !== input) return;
        samples.push(performance.now() - captured);
        meter.textContent = JSON.stringify(samples);
      });
    });
    await box.pressSequentially('memory');
    await expect(page.locator('#jw-result-count')).toContainText(count.toLocaleString('en-US'));
    await box.pressSequentially(' firms');
    await expect(box).toBeFocused();
    const times = JSON.parse(await page.locator('#input-times').textContent() || '[]') as number[];
    expect(times).toHaveLength(12); // the original search input survived every character
    const median = [...times].sort((a, b) => a - b)[6];
    console.log(`${info.project.name} ${count} input capture to bubble (ms): ${times.map((t) => t.toFixed(1)).join(', ')}`);
    expect(median).toBeLessThan(50);
    await expect(page.locator('#jw-result-count')).toContainText((count / 2).toLocaleString('en-US'));
    await expect(cards(page)).toHaveCount(20);
    await cards(page).last().focus();
    await page.keyboard.press('j');
    await expect(cards(page).first()).toHaveAttribute('data-jw-index', '20');
    await expect(cards(page).first()).toBeFocused();
    await page.keyboard.press('k');
    await expect(cards(page).last()).toHaveAttribute('data-jw-index', '19');
    await expect(cards(page).last()).toBeFocused();
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    await expect(cards(page).first()).toHaveAttribute('data-jw-index', '20');
    await page.getByRole('checkbox', { name: 'Select all matches' }).check();
    await expect(page.locator('#jw-batch-import')).toContainText(`(${count / 2})`);
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'Export all matches as CSV' }).click(),
    ]);
    const csv = await readFile(await download.path(), 'utf8');
    expect(csv.split('\n')).toHaveLength(1 + count / 2);
    expect(csv).toContain('Memory in firms');
    expect(csv).not.toContain('Memory in institutions');
    await page.getByRole('button', { name: 'Mark matches read' }).click();
    await expect.poll(async () => (await saved(page)).readDois.length).toBe(count / 2);
    await expect(page.locator('#jw-mark-all-read')).toBeFocused();
    await expect(cards(page).first()).toHaveAttribute('data-jw-index', '20');
    expectAccessible(await audit(page), 'Journal Radar with selected articles');
    expect(externalRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
}
