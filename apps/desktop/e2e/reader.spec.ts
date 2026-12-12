import { audit, boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

// Exercises the reader wiring that lives in the qiqqa_reader_* modules: zoom and fit, tool modes,
// in-PDF search, keyboard shortcuts, the split pane, the left InfoBar and the toolbar menus.
test('Reader toolbar, search, keyboard and split controls work without page errors', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-open]').first().click();
  await expect(page.locator('[data-pdf-text-layer="1"] span').first()).toBeVisible({ timeout: 15000 });

  // Zoom in, then Fit Width restores width fitting.
  const zoomLbl = page.locator('#pr-zoom-pct-lbl');
  const before = await zoomLbl.innerText();
  await clickToolbarButton(page, '#pr-btn-zin');
  await expect(zoomLbl).not.toHaveText(before);
  await expect(page.locator('#pr-btn-fit-width')).not.toHaveClass(/primary/);
  await clickToolbarButton(page, '#pr-btn-fit-width');
  await expect(page.locator('#pr-btn-fit-width')).toHaveClass(/primary/);

  // Tool modes switch in place.
  await clickToolbarButton(page, '#pr-tool-hand');
  await expect(page.locator('#pr-tool-hand')).toHaveClass(/checked/);
  await expect(page.locator('#pr-stage')).toHaveClass(/hand-cursor/);
  await clickToolbarButton(page, '#pr-tool-select');
  await expect(page.locator('#pr-tool-select')).toHaveClass(/checked/);

  // In-PDF search finds a word from page 1 and opens the hits drawer.
  const word = ((await page.locator('[data-pdf-text-layer="1"]').innerText()).match(/[A-Za-z]{6,}/) ?? ['the'])[0];
  await page.locator('#pr-pdf-search').fill(word);
  await expect(page.locator('#pr-search-cnt-badge')).toHaveText(/^1\/\d+$/, { timeout: 10000 });
  await expect(page.locator('#pr-search-hits-drawer [data-hit-idx]').first()).toBeVisible();
  await clickToolbarButton(page, '#pr-clear-search');
  await expect(page.locator('#pr-search-hits-drawer')).toBeHidden();

  // Keyboard: Ctrl+M switches to Hand from the stage.
  await page.locator('#pr-stage').focus();
  await page.keyboard.press('Control+m');
  await expect(page.locator('#pr-tool-hand')).toHaveClass(/checked/);

  // Toolbar menus open.
  await clickToolbarButton(page, '#pr-btn-zoom');
  await expect(page.getByText('Fit Entire Page in Viewport')).toBeVisible();
  await page.keyboard.press('Escape');
  await clickToolbarButton(page, '#pr-btn-bookmarks');
  await expect(page.getByText(/Bookmark 1 /).first()).toBeVisible();
  await page.keyboard.press('Escape');

  // Same-PDF split opens a secondary pane and closes again.
  await clickToolbarButton(page, '#pr-btn-split');
  await page.getByText('Split Same PDF: Left | Right (Read + References)').click();
  await expect(page.locator('#pr-stage-secondary')).toBeVisible();
  await clickToolbarButton(page, '#pr-sec-close');
  await expect(page.locator('#pr-stage-secondary')).toHaveCount(0);

  expect(pageErrors).toEqual([]);
});

// 4-Up shows every page whole (dropping a column on narrow panes), the fit/layout group stays on the
// toolbar, and no orphan separators remain when other groups move into "More".
test('Reader 4-Up fits the pane and the toolbar keeps fit and layout state visible', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-open]').first().click();
  await expect(page.locator('[data-pdf-text-layer="1"] span').first()).toBeVisible({ timeout: 15000 });

  // The annotation tools and Fit Width outlast the other buttons when the toolbar overflows into "More".
  for (const id of ['#pr-tool-hand', '#pr-tool-select', '#pr-tool-hl', '#pr-tool-annot', '#pr-tool-ink', '#pr-btn-fit-width']) {
    await expect(page.locator(`.aug-toolbar-left > ${id}, .aug-toolbar-left > .pr-fit-width-group ${id}`), `${id} stays on the toolbar`).toBeVisible();
  }
  const more = page.locator('.aug-toolbar-left > .tb-more-wrap > .tb-more-btn');
  if (await more.isVisible()) await expect(more, '"More" keeps its text label').toContainText(/More \(\d+\)/);
  await clickToolbarButton(page, '#pr-layout-4up');
  await expect(page.locator('#pr-pages-host.layout-4up')).toBeVisible();
  await expect(page.locator('#pr-layout-4up')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#pr-btn-fit-width'), 'only 4-Up shows as active').toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(400);

  const spacers = await page.evaluate(() => {
    const bar = document.querySelector('.aug-toolbar-left');
    if (!bar) return 'no toolbar';
    let prev = '';
    let out = '';
    for (const c of Array.from(bar.children)) {
      const el = c as HTMLElement;
      if (el.getBoundingClientRect().width < 1) continue;
      const kind = el.classList.contains('aug-spacer') ? 'S' : 'I';
      out += kind;
      if (kind === 'S' && (prev === '' || prev === 'S')) return `orphan separator in ${out}`;
      prev = kind;
    }
    return prev === 'S' ? `trailing separator in ${out}` : 'ok';
  });
  expect(spacers).toBe('ok');

  const r = await audit(page);
  expect(r.pageClips, 'reader pages cut off at the stage edge').toEqual([]);
  expect(pageErrors).toEqual([]);
});

// The reader sidebar: Annotations (search, filters, select, actions), Pages (thumbnails), Outline
// (the user's own entries are saved with the document) and References (from the PDF text).
test('Reader sidebar tabs list annotations, thumbnails, outline entries and references', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-open]').first().click();
  await expect(page.locator('[data-pdf-text-layer="1"] span').first()).toBeVisible({ timeout: 15000 });
  const toggle = page.locator('#pr-toggle-left');
  if (!(await page.locator('#rsp-host').isVisible()) && (await toggle.isVisible())) await toggle.click();
  await expect(page.locator('#rsp-tab-annotations')).toBeVisible();

  // Highlight a word with the Highlight tool; the list follows.
  const before = Number(((await page.locator('#rsp-tab-annotations').innerText()).match(/\((\d+)\)/) ?? ['', '0'])[1]);
  await clickToolbarButton(page, '#pr-tool-hl');
  const span = page.locator('[data-pdf-text-layer="1"] span').first();
  await span.dblclick();
  await expect(page.locator('#rsp-tab-annotations')).toHaveText(new RegExp(`\\(${before + 1}\\)`), { timeout: 8000 });
  await clickToolbarButton(page, '#pr-tool-select');
  await expect(page.locator('[data-rsp-card]').first()).toBeVisible();
  await page.locator('[data-rsp-sel]').first().check();
  await expect(page.locator('#rsp-add-note')).toBeEnabled();
  await page.locator('#rsp-filter-toggle').click();
  await expect(page.locator('#rsp-facets')).toBeVisible();
  await page.locator('#rsp-annot-q').fill('zzzz-no-such-text');
  await expect(page.getByText('No annotation matches the search or filters.')).toBeVisible();
  await page.locator('#rsp-annot-q').fill('');

  // Pages: thumbnails render lazily and go to the page.
  await page.locator('#rsp-tab-pages').click();
  await expect(page.locator('#rsp-thumbs canvas').first()).toBeVisible({ timeout: 10000 });

  // Outline: add an entry, it is listed and kept after a re-render.
  await page.locator('#rsp-tab-outline').click();
  await page.locator('#rsp-ol-new-title').fill('My methods note');
  await page.locator('#rsp-ol-add button[type="submit"]').click();
  await expect(page.locator('.rsp-ol-go', { hasText: 'My methods note' })).toBeVisible();
  await page.locator('#rsp-ol-q').fill('methods');
  await expect(page.locator('.rsp-ol-go', { hasText: 'My methods note' })).toBeVisible();

  // References: the PDF-text list (or an honest empty state) renders without network.
  await page.locator('#rsp-tab-refs').click();
  await expect(page.locator('#rsp-panel')).toContainText(/reference|Reading the reference list/i);

  expect(pageErrors).toEqual([]);
});
