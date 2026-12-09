import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';

test('core surfaces make no network calls (local-first)', async ({ page, pageErrors, externalRequests }) => {
  await boot(page);
  for (const action of [
    'Open Active Research Library',
    'Open Qiqqa InCite Citation Manager',
    'Open Qiqqa BibTeX Sniffer Wizard',
    'CPU Semantic',
    'ABDC (A* & A)',
    'Synthesis Matrix',
    'Citation Galaxy',
    'PRISMA',
  ]) {
    await runPaletteAction(page, action);
    await page.waitForTimeout(300);
  }
  await page.keyboard.press('F1');
  await page.waitForTimeout(300);
  expect(externalRequests, 'nothing may leave the machine unless the user asks').toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('ABDC journal filtering is instant and stays offline', async ({ page, pageErrors, externalRequests }) => {
  await page.addInitScript(() => {
    const mk = (doi: string, title: string, venue: string, issn: string) => ({
      doi, title, authors: ['Doe, J.'], authors_display: 'Doe, J.', year: 2025, published_date: '2025-05-01', venue, issns: [issn],
      abstract_text: `${title} abstract`, url: `https://doi.org/${doi}`, work_type: 'journal-article', cited_by_count: 1,
      citekey: doi.replace(/\W/g, ''), bibtex: '', syncSource: 'crossref-live', downloadedAtMs: Date.now(),
    });
    if (!localStorage.getItem('folio_journal_alerts_v10'))
      localStorage.setItem('folio_journal_alerts_v10', JSON.stringify({
        localPool: [
          mk('10.5465/amr.1', 'Routines and organizational memory', 'Academy of Management Review', '0363-7425'),
          mk('10.5465/amr.2', 'Platform ecosystems and complementors', 'Academy of Management Review', '0363-7425'),
          mk('10.1002/smj.3', 'Dynamic capabilities under uncertainty', 'Strategic Management Journal', '0143-2095'),
        ],
        lastPoolSyncMs: Date.now(), lastSyncSource: 'crossref-live',
      }));
  });
  await boot(page);
  await runPaletteAction(page, 'ABDC (A* & A)');
  const items = page.locator('[data-jw-copy-bib]');
  await expect(items).toHaveCount(3);
  const before = externalRequests.length;
  const t0 = Date.now();
  await page.locator('#jw-instant-search').fill('platform');
  await expect(items).toHaveCount(1);
  expect(Date.now() - t0, 'filtering should feel instant').toBeLessThan(1500);
  await page.locator('#jw-instant-search').fill('');
  await expect(items).toHaveCount(3);
  expect(externalRequests.length - before, 'filter clicks must not touch the network').toBe(0);
  expect(pageErrors).toEqual([]);
});

test('Sniffer says plainly when Crossref cannot be reached', async ({ page, pageErrors, externalRequests }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Qiqqa BibTeX Sniffer Wizard');
  await page.locator('#snf-query-input').fill('absorptive capacity');
  await page.locator('#snf-run-search').click();
  await expect(page.locator('#status-toast')).toContainText('Crossref could not be reached');
  expect(externalRequests.some((u) => u.includes('api.crossref.org'))).toBe(true);
  expect(pageErrors).toEqual([]);
});

test('Looseleaf is the default theme and Classic Qiqqa Powder Blue is one click away', async ({ browser }) => {
  // A fresh profile with no stored appearance.
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/');
  // Assert on the theme actually applied to the page, not on a stored value with a fallback.
  await expect(page.locator('html')).toHaveAttribute('data-q-theme', /^looseleaf/, { timeout: 10_000 });
  await expect(page.locator('html')).toHaveAttribute('data-ll-style', '1');
  await page.locator('#sb-theme-btn').click();
  await page.locator('#qad-featured-qiqqa').click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('folio_appearance_v7') || '{}').themeId)).toBe('qiqqa-blue');
  await expect(page.locator('html')).toHaveAttribute('data-q-theme', 'qiqqa-blue');
  await expect(page.locator('html')).toHaveAttribute('data-ll-style', '0');
  await ctx.close();
});

test('the Theme Gallery finds a theme by search, applies its skin and stays accessible', async ({ page, pageErrors }) => {
  await boot(page);
  await page.locator('#sb-theme-btn').click();
  const drawer = page.locator('#qiqqa-quick-appearance-drawer');
  await drawer.locator('[data-tg-search]').fill('latex article');
  await expect(drawer.locator('[data-qad-gallery-theme="g-ed-latex"]')).toBeVisible();
  await expect(drawer.locator('[data-qad-gallery-theme="looseleaf"]')).toBeHidden();
  await drawer.locator('[data-qad-gallery-theme="g-ed-latex"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-q-theme', 'g-ed-latex');
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'academic');
  // The search survives the drawer's re-render after picking.
  await expect(drawer.locator('[data-tg-search]')).toHaveValue('latex article');
  expectAccessible(await audit(page), 'Theme Gallery drawer · g-ed-latex');
  await drawer.locator('[data-tg-search]').fill('');
  await drawer.locator('[data-tg-scheme="dark"]').click();
  await expect(drawer.locator('[data-qad-gallery-theme="g-ed-latex"]')).toBeHidden();
  await drawer.locator('[data-tg-group="Retro Desktops"] summary').click();
  await drawer.locator('[data-qad-gallery-theme="g-rd-workbench"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'bevel');
  await expect(page.locator('html')).toHaveAttribute('data-color-scheme', 'dark');
  expect(pageErrors).toEqual([]);
});

test('the Theme Gallery previews with the keyboard, saves on Enter and restores the saved theme on Escape', async ({ page, pageErrors }) => {
  await boot(page);
  await page.locator('#sb-theme-btn').click();
  const drawer = page.locator('#qiqqa-quick-appearance-drawer');
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('folio_appearance_v7') || '{}').themeId);
  const savedBefore = await saved();
  await drawer.locator('[data-tg-search]').fill('desktop');
  // Tab from the search box reaches the gallery once (roving tabindex), on a visible card.
  const first = drawer.locator('[data-tg-card]:not([hidden])[tabindex="0"]');
  await expect(first).toHaveCount(1);
  await first.focus();
  await page.keyboard.press('ArrowRight');
  const focusedId = await page.evaluate(() => (document.activeElement as HTMLElement).dataset.tgCard);
  expect(focusedId).toBeTruthy();
  // Arrow keys preview without saving.
  await expect(page.locator('html')).toHaveAttribute('data-q-theme', focusedId!);
  expect(await saved()).toBe(savedBefore);
  // Enter saves, and focus comes back to the same card after the drawer re-renders.
  await page.keyboard.press('Enter');
  await expect.poll(saved).toBe(focusedId);
  await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement).dataset.tgCard)).toBe(focusedId);
  // Preview another, then Escape: the drawer closes and the saved theme is back.
  await page.keyboard.press('ArrowLeft');
  const previewId = await page.evaluate(() => (document.activeElement as HTMLElement).dataset.tgCard);
  expect(previewId).not.toBe(focusedId);
  await expect(page.locator('html')).toHaveAttribute('data-q-theme', previewId!);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-q-theme', focusedId!);
  expect(await saved()).toBe(focusedId);
  expect(pageErrors).toEqual([]);
});

test('touchscreen mode gives every visible control a 44px touch target', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.evaluate(() => document.documentElement.setAttribute('data-touch', 'true'));
  await page.waitForTimeout(200);
  const small = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('button, select, [role="button"], [role="tab"], .aug-small-btn'))) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || r.bottom < 0 || r.top > innerHeight) continue;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${(el.getAttribute('aria-label') || el.textContent || el.id || el.className).trim().slice(0, 30)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
  expect(small).toEqual([]);
  expect(pageErrors).toEqual([]);
});
