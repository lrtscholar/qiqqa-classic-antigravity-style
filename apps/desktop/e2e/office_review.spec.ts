import { boot, expect, runPaletteAction, test } from './fixtures';

// Domain 9 (Writer, Calc, Impress) and Domain 10 (screening, meta-analysis, Gioia) parity checks
// in the rendered app: real .docx/.xlsx files, live track changes, binder, honest defaults.

test('Writer: binder, comment composer, live track changes and a real .docx', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Writer Pro');
  const binder = page.locator('.aos-binder');
  await expect(binder).toBeVisible();
  const sections = binder.locator('[data-binder-idx]');
  expect(await sections.count()).toBeGreaterThan(1);

  // A margin comment starts empty and is only added once the user writes it.
  const ta = page.locator('#aos-w-body-ta');
  await ta.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 12));
  await page.locator('#aos-w-add-comment').click();
  const box = page.locator('#aos-w-mc-new');
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('');
  await page.locator('#aos-w-mc-post').click();
  await expect(page.locator('body')).toContainText(/Write the comment first/);
  await box.fill('Which sample is this?');
  await page.locator('#aos-w-mc-post').click();
  await expect(page.getByText('Which sample is this?')).toBeVisible();

  // Track Changes ON: typing records one insertion.
  const tcBtn = page.locator('#aos-w-toggle-tc');
  if (!/ON/.test((await tcBtn.textContent()) ?? '')) await tcBtn.click();
  await page.locator('#aos-w-body-ta').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Added by test');
  await page.locator('#aos-w-title').click();
  await expect(page.locator('#aos-tc-accept-all')).toBeVisible();
  await expect(page.locator('.aos-ins', { hasText: 'Added by test' }).first()).toBeVisible();

  const dl = page.waitForEvent('download');
  await page.locator('[data-wexp="docx"]').click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/\.docx$/);
  const stream = await file.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(c as Buffer);
  const bytes = Buffer.concat(chunks);
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
  expect(bytes.includes(Buffer.from('word/comments.xml'))).toBe(true);
  expect(pageErrors).toEqual([]);
});

test('R&R: a new reviewer point starts blank', async ({ page }) => {
  await boot(page);
  await runPaletteAction(page, 'Writer Pro');
  await page.locator('[data-wmode="rr_letter"]').click();
  const before = await page.locator('[data-rr-field="comment"]').count();
  await page.locator('#aos-rr-add').click();
  const comments = page.locator('[data-rr-field="comment"]');
  await expect(comments).toHaveCount(before + 1);
  await expect(comments.last()).toHaveValue('');
  await expect(page.locator('[data-rr-field="response"]').last()).toHaveValue('');
});

test('Calc: exports a real .xlsx', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Calc');
  const dl = page.waitForEvent('download');
  await page.locator('#aos-c-exp-xlsx').click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
  expect(pageErrors).toEqual([]);
});

test('Meta-analysis: blank study rows, subgroups and Q between, figure to a new slide', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'PRISMA');
  await page.locator('[data-ptab="meta_analysis"]').click();
  const rows = page.locator('[data-ms-lbl]');
  const n = await rows.count();
  await page.locator('#aos-m-add').click();
  await expect(rows).toHaveCount(n + 1);
  await expect(rows.last()).toHaveValue('');
  await expect(page.locator('[data-ms-inc]').last()).not.toBeChecked();

  // Two subgroups give a test for subgroup differences.
  const subs = page.locator('[data-ms-sub]');
  const included = await page.locator('[data-ms-inc]:checked').count();
  if (included >= 2) {
    await subs.nth(0).fill('Europe');
    await subs.nth(0).press('Tab');
    await page.locator('[data-ms-sub]').nth(1).fill('Asia');
    await page.locator('[data-ms-sub]').nth(1).press('Tab');
    await expect(page.locator('#aos-m-qbetween')).toContainText(/between = [\d.]+, df = \d+, p/);
  }

  // Import from the Synthesis Matrix never invents numbers: with no typed effect sizes nothing is added.
  const count = await page.locator('[data-ms-lbl]').count();
  await page.locator('#aos-m-import-vault').click();
  await expect(page.locator('[data-ms-lbl]')).toHaveCount(count);

  // A new row has no invented year.
  await expect(page.locator('[data-ms-yr]').last()).toHaveValue('');
  await expect(page.locator('[data-ms-yr]').last()).toHaveAttribute('placeholder', 'n.d.');

  // Knapp–Hartung switches the overall test to t(k − 1); fixed effect drops the prediction interval.
  await page.locator('#aos-m-ci').selectOption('hk');
  await expect(page.locator('.aos-kpi-strip')).toContainText(/t\(\d+\) = /);
  await expect(page.locator('.aos-kpi-strip')).toContainText('Prediction Interval');
  await page.locator('#aos-m-model').selectOption('fixed_iv');
  await expect(page.locator('.aos-kpi-strip')).not.toContainText('Prediction Interval');
  await expect(page.locator('#aos-m-ci')).toHaveCount(0);

  // A 2×2 row next to SMD rows is refused rather than pooled on a mixed scale.
  await page.locator('[data-ms-mode]').last().selectOption('binary_2x2');
  const fill = async (f: string, v: string) => {
    const box = page.locator(`[data-ms-num="${f}"]`).last();
    await box.fill(v);
    await box.press('Tab');
  };
  await fill('e1', '12');
  await fill('n1', '100');
  await fill('e2', '20');
  await fill('n2', '100');
  await page.locator('[data-ms-inc]').last().check();
  await expect(page.locator('#aos-m-scale-conflict')).toContainText('Not pooled');
  expect(pageErrors).toEqual([]);
});

test('Gioia: a new code is blank and quotes can be opened', async ({ page }) => {
  await boot(page);
  await runPaletteAction(page, 'PRISMA');
  await page.locator('[data-ptab="statcheck_power"]').click();
  const concepts = page.locator('[data-ax-f="firstOrderConcept"]');
  const n = await concepts.count();
  await page.locator('#aos-ax-add').click();
  await expect(concepts).toHaveCount(n + 1);
  await expect(concepts.last()).toHaveValue('');
  await expect(page.locator('#aos-ax-evidence')).toBeVisible();
  const hits = page.locator(`[data-ax-hit^="${n}:"]`);
  for (let i = 0; i < (await hits.count()); i++) await expect(hits.nth(i)).toHaveValue('0');
});

test('Screening: Maybe, exclusion reasons by key, and undo', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Systematic Review (ELAS)');
  const card = page.locator('#screening-card');
  await expect(card).toBeVisible();
  const title = async () => (await card.locator('h2').textContent()) ?? '';
  const first = await title();
  // Keys only count while the card has focus (it takes focus when the view opens).
  await expect(card).toBeFocused();
  await page.keyboard.press('m');
  await expect(page.getByText(/Maybe pile \(1\)/)).toBeVisible();
  const second = await title();
  expect(second).not.toBe(first);
  await page.keyboard.press('1');
  await expect(page.getByText(/Wrong population: 1/)).toBeVisible();
  await page.keyboard.press('u');
  await expect(page.getByText(/Wrong population: 1/)).toHaveCount(0);
  expect(await title()).toBe(second);
  // With focus elsewhere, the same keys do nothing.
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('m');
  await expect(page.getByText(/Maybe pile \(1\)/)).toBeVisible();
  expect(await title()).toBe(second);
  expect(pageErrors).toEqual([]);
});

test('Review: two reviewers, conflict resolution, full text and extraction', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Systematic Review (ELAS)');
  const card = page.locator('#screening-card');
  await expect(card).toBeVisible();
  await page.locator('#review-dual-on').check();
  await expect(page.locator('#review-vote-note')).toContainText('Voting as Reviewer 1');
  const first = (await card.locator('h2').textContent()) ?? '';
  await card.focus();
  await page.keyboard.press('i');
  await expect(page.locator('#review-dual')).toContainText('Votes: Reviewer 1 1 · Reviewer 2 0');

  // Reviewer 2 sees the same record without Reviewer 1's vote (blind), and disagrees.
  await page.locator('#review-active').selectOption('1');
  await expect(card.locator('h2')).toHaveText(first);
  await expect(page.locator('#review-vote-note')).toContainText('has voted (hidden while blind)');
  await card.focus();
  await page.keyboard.press('e');
  await expect(page.locator('#review-kappa')).toContainText('Agreement on 1 record both screened: 0%');

  await page.locator('[data-review-stage="conflicts"]').click();
  await expect(page.locator('#review-conflicts')).toContainText(first.slice(0, 20));
  await page.locator('#review-conflicts [data-resolve-dec="1"]').first().click();
  await expect(page.locator('[data-review-stage="conflicts"]')).toContainText('Conflicts (0)');

  // The included record goes to full text, then to extraction.
  await page.locator('[data-review-stage="fulltext"]').click();
  const status = page.locator('[data-ft-status]').first();
  await status.selectOption('include');
  await page.locator('[data-review-stage="extract"]').click();
  await page.locator('#ex-new-label').fill('Sample size');
  await page.locator('#ex-new-kind').selectOption('number');
  await page.locator('#ex-add').click();
  const cell = page.locator('[data-ex-cell]').first();
  await cell.fill('lots');
  await cell.press('Tab');
  await expect(page.locator('[data-ex-cell]').first()).toHaveAttribute('aria-invalid', 'true');
  expect(pageErrors).toEqual([]);
});

test('Meta-analysis extras: REML, trim-and-fill, meta-regression; ROBINS-I', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'PRISMA');
  await page.locator('[data-ptab="meta_analysis"]').click();
  await page.locator('#aos-m-model').selectOption('random_reml');
  await expect(page.locator('.aos-kpi-strip')).toContainText('τ² (REML)');
  await expect(page.locator('#aos-m-trimfill')).toContainText('Estimated missing studies');
  await expect(page.locator('#aos-m-metareg')).toContainText('Type a Moderator value');
  const mods = page.locator('[data-ms-mod]');
  for (const [i, v] of ['1', '2', '3'].entries()) {
    await mods.nth(i).fill(v);
    await mods.nth(i).press('Tab');
  }
  await expect(page.locator('#aos-m-metareg')).toContainText(/Slope = -?[\d.]+/);

  await page.locator('[data-ptab="screening_rob2"]').click();
  await page.locator('#aos-robins-add').click();
  const conf = page.locator('[data-robins-d="confounding"]').first();
  await conf.click(); // No info → Low
  await conf.click(); // → Moderate
  await conf.click(); // → Serious
  await expect(page.locator('[data-robins-overall]').first()).toHaveText('Serious');
  expect(pageErrors).toEqual([]);
});
