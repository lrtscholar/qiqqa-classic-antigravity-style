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
  await expect(page.locator('html')).toHaveAttribute('data-q-theme', 'g-rd-workbench');
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'bevel');
  await expect(page.locator('html')).toHaveAttribute('data-color-scheme', 'dark');
  // Audit both directions while the old controls remain mounted.
  expectAccessible(await audit(page), 'Theme Gallery drawer · g-rd-workbench');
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
  // Exercise the setting itself. A background render restores the real
  // application state, so forcing only the root attribute is transient.
  await page.keyboard.press('Shift+F1');
  await page.locator('#cfg-touch').check();
  await expect(page.locator('html')).toHaveAttribute('data-touch', 'true');
  await runPaletteAction(page, 'Open Active Research Library');
  await expect(page.locator('#lc-quick-search')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-touch', 'true');
  await page.mouse.move(1, 1);
  expectAccessible(await audit(page), 'Touch Library');
  const small = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('button, select, [role="button"], [role="tab"], .aug-small-btn, .lm-row, [data-lm-toggle], .q-catalog-listview .q-chk-hit'))) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || r.bottom < 0 || r.top > innerHeight) continue;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${(el.getAttribute('aria-label') || el.textContent || el.id || el.className).trim().slice(0, 30)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
  expect(small).toEqual([]);

  // An oversized child in a fixed-height strip is still a clipped target.
  for (const selector of ['.dtl-tabs-scroll', '.q-sidebar-header-bar', '.side-tab-strip']) {
    const strip = page.locator(`${selector}:visible`).first();
    await expect(strip).toBeVisible();
    const box = await strip.boundingBox();
    expect(Math.min(box!.height, box!.width), selector).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize({ width: 1024, height: 576 });
  expect(await page.locator('.side-tab-strip:visible').first().evaluate(el => el.clientWidth)).toBeGreaterThanOrEqual(44);
  const list = page.locator('#lf-explorer-body .explorer-list');
  await expect(list).toBeVisible();
  expect((await list.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const filter = page.locator('#exp-term-filter');
  await filter.scrollIntoViewIfNeeded();
  await expect(filter).toBeInViewport({ ratio: 0.95 });

  // The two bottom docks leave very little height. Verify a real tap
  // through their scrolling containers and below the sticky table header.
  await page.locator('#lc-view-menu').click();
  await page.locator('input[name="lcv-mode"][value="table"]').check();
  await page.locator('input[name="lcv-density"][value="compact"]').check();
  await page.locator('#lcv-close').click();
  await page.locator('[data-sb-bottom="library_left"]').click();
  await page.locator('[data-sb-bottom="library_right"]').click();
  await expect(page.locator('.q-bottom-sidebar-pane')).toHaveCount(2);
  await filter.click();
  await expect(filter).toBeFocused();
  await expect(filter).toBeInViewport({ ratio: 0.95 });
  const row = page.locator('.q-lib-table .q-lib-row').first();
  expect((await row.boundingBox())!.height).toBeCloseTo(46, 0);
  const hit = row.locator('.q-chk-hit');
  await hit.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
  await expect(hit).toBeInViewport({ ratio: 0.95 });
  expect((await hit.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  await hit.click();
  await expect(hit.locator('input')).toBeChecked();

  // Create a real branch. A flat sample library has no expansion button.
  for (const name of ['Touch collection', 'Nested collection']) {
    await page.locator('#lm-new-col').click();
    await page.locator('#lm-ask-input').fill(name);
    await page.locator('#lm-ask-input').press('Enter');
    const collection = page.locator('[data-lm-col]', { hasText: name });
    await expect(collection).toBeVisible();
    if (name === 'Touch collection') await collection.click();
  }
  const toggle = page.locator('[data-lm-toggle]').first();
  await expect(toggle).toHaveAttribute('data-lm-open', 'true');
  const toggleBox = await toggle.boundingBox();
  expect(Math.min(toggleBox!.width, toggleBox!.height)).toBeGreaterThanOrEqual(44);
  await toggle.click();
  await expect(page.locator('[data-lm-col]', { hasText: 'Nested collection' })).toBeHidden();
  await page.keyboard.press('Shift+F1');
  await page.locator('#cfg-touch').uncheck();
  await expect(page.locator('html')).not.toHaveAttribute('data-touch', 'true');
  expect(pageErrors).toEqual([]);
});
