import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';

test('Manual search keeps the active chapter, announces empty matches and restores focus', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Built-In Qiqqa Manual');
  const search = page.getByRole('searchbox', { name: 'Search manual chapters' });
  const studio = page.locator('[data-qman-ch=workspace]');
  await studio.press('Enter');
  await expect(studio).toBeFocused();
  await expect(studio).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#qman-heading')).toHaveText('Research Studio and Looseleaf');
  await search.fill('Looseleaf paper');
  await expect(search).toBeFocused();
  await expect(page.locator('[data-qman-ch]')).toHaveCount(1);
  await page.setViewportSize({ width: 640, height: 780 });
  await expect(page.locator('.q-manual-article')).toBeInViewport();
  expectAccessible(await audit(page), 'Manual index with narrow panes');
  await search.fill('<no matches>');
  await expect(page.locator('.q-manual-empty')).toContainText('<no matches>');
  await expect(page.locator('.q-manual-article')).toHaveCount(0);
  await page.locator('#qman-clear').click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(studio).toHaveAttribute('aria-current', 'page');
  expect(pageErrors).toEqual([]);
});

test('Evidence fields identify the source and keep a literal quote tied to its paper', async ({ page, pageErrors }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('folio_discourse_qce_v7')) localStorage.setItem('folio_discourse_qce_v7', JSON.stringify([{
      id: 'claim"1', sourceLibraryId: 'default', questionText: 'Which view?', claimText: 'Compare two views.', evidence: [],
    }, {
      id: 'next', sourceLibraryId: 'default', questionText: 'What next?', claimText: 'Next claim', evidence: [],
    }, {
      id: 'third', sourceLibraryId: 'default', questionText: 'Any conflicts?', claimText: 'Third claim', evidence: [],
    }]));
  });
  await boot(page);
  await runPaletteAction(page, 'QCE');
  const card = page.locator('.dl-sheet').first();
  const doc = card.getByRole('combobox', { name: 'Paper', exact: true });
  const quote = '<img src="invalid" alt=""> [@literal] "quoted"';
  const pending = page.locator('.dl-sheet').nth(1).getByLabel('Quote or finding');
  const relationship = page.locator('.dl-sheet').last().getByLabel('Relationship');
  await relationship.selectOption('Contrasts');
  await pending.fill('A second draft');
  await card.getByLabel('Quote or finding').fill(quote);
  await card.locator('[data-dl-add-ev]').click();
  await expect(doc).toBeFocused();
  await doc.selectOption('doc-fsrs');
  await card.getByRole('combobox', { name: 'Relationship' }).selectOption('Contrasts');
  await card.getByLabel('Page or section').fill('Sec. 2');
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'folio_discourse_qce_v7') {
        Storage.prototype.setItem = setItem;
        throw new DOMException('Full', 'QuotaExceededError');
      }
      setItem.call(this, key, value);
    };
  });
  await card.locator('[data-dl-add-ev]').click();
  await expect(page.locator('#status-toast')).toContainText('Could not save the evidence ledger');
  await expect(card.getByLabel('Quote or finding')).toHaveValue(quote);
  await expect(card.locator('blockquote')).toHaveCount(0);
  await expect(doc).toHaveValue('doc-fsrs');
  await expect(card.getByLabel('Page or section')).toHaveValue('Sec. 2');
  await expect(card.getByLabel('Relationship')).toHaveValue('Contrasts');
  await card.locator('[data-dl-add-ev]').click();
  await expect(card.locator('blockquote')).toHaveText(quote);
  await expect(card.locator('blockquote img')).toHaveCount(0);
  await expect(pending).toHaveValue('A second draft');
  await expect(relationship).toHaveValue('Contrasts');
  await expect(card.locator('[data-dl-add-ev]')).toBeFocused();
  await expect(card.locator('[data-dl-open]')).toHaveAttribute('data-dl-open', 'doc-fsrs');
  await expect(card.locator('.dl-count')).toContainText('1 contrasting or critical');
  await page.setViewportSize({ width: 690, height: 850 });
  await expect(card.locator('.dl-fields')).toBeInViewport();
  expectAccessible(await audit(page), 'Discourse ledger and paper picker');
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem('folio_discourse_qce_v7') ?? '[]')[0]?.evidence?.[0]?.quote)).toBe(quote);
  await boot(page);
  await runPaletteAction(page, 'QCE');
  await expect(card.locator('blockquote')).toHaveText(quote);
  expect(pageErrors).toEqual([]);
});

test('unfinished evidence follows the same claim through paper, density and tool changes', async ({ page, pageErrors }) => {
  await boot(page);
  await page.locator('#dtl-btn-themes').click();
  await page.locator('#qad-featured-looseleaf').click();
  await page.keyboard.press('Escape');
  await runPaletteAction(page, 'QCE');
  const card = page.locator('.dl-sheet').first();
  const source = card.getByRole('combobox', { name: 'Paper', exact: true });
  const kind = card.getByLabel('Relationship');
  const location = card.getByLabel('Page or section');
  const text = card.getByLabel('Quote or finding');
  const before = await page.evaluate(() => localStorage.getItem('folio_discourse_qce_v7'));
  await source.focus();
  await source.selectOption('doc-fsrs');
  await kind.selectOption('Contrasts');
  await location.fill('Appendix B');
  await text.fill('An unfinished passage');
  const checkDraft = async () => {
    await expect(text).toHaveValue('An unfinished passage');
    await expect(location).toHaveValue('Appendix B');
    await expect(kind).toHaveValue('Contrasts');
    await expect(source).toHaveValue('doc-fsrs');
    expect(await page.evaluate(() => localStorage.getItem('folio_discourse_qce_v7'))).toBe(before);
  };
  await page.locator('#dtl-btn-themes').click();
  await page.locator('[data-qad-ll-rule=graph]').click();
  await page.locator('[data-qad-density=compact]').click();
  await page.keyboard.press('Escape');
  await checkDraft();
  await page.keyboard.press('F1');
  await expect(text).toHaveCount(0);
  await runPaletteAction(page, 'QCE');
  await checkDraft();
  await card.locator('[data-dl-add-ev]').click();
  await expect(card.locator('blockquote').last()).toHaveText('An unfinished passage');
  await page.keyboard.press('F1');
  await runPaletteAction(page, 'QCE');
  await expect(text).toHaveValue('');
  await expect(kind).toHaveValue('Supports');
  await expect(card.locator('blockquote').last()).toHaveText('An unfinished passage');
  expect(pageErrors).toEqual([]);
});

test('two evidence ledgers keep both quotes and the second window’s pending relationship', async ({ page, pageErrors }) => {
  await boot(page);
  await page.evaluate(() => localStorage.setItem('folio_discourse_qce_v7', JSON.stringify(['First', 'Second'].map((text) => ({
    id: text, sourceLibraryId: 'default', questionText: text + '?', claimText: text, evidence: [],
  })))));
  const peer = await page.context().newPage();
  peer.on('pageerror', (error) => pageErrors.push(error.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  try {
    await boot(peer);
    await runPaletteAction(page, 'QCE');
    await runPaletteAction(peer, 'QCE');
    const first = page.locator('.dl-sheet').first();
    const second = peer.locator('.dl-sheet').last();
    for (const [card, text] of [[first, 'First passage'], [second, 'Second passage']] as const) {
      const source = card.getByRole('combobox', { name: 'Paper', exact: true });
      await source.focus();
      await source.selectOption('doc-fsrs');
      await card.getByLabel('Quote or finding').fill(text);
    }
    await second.getByLabel('Relationship').selectOption('Contrasts');
    await first.locator('[data-dl-add-ev]').click();
    await expect(first.locator('blockquote')).toHaveText('First passage');
    await second.locator('[data-dl-add-ev]').click();
    // A stale ledger shows the newer saved content alongside the unfinished quote.
    await expect(peer.locator('.dl-sheet').first().locator('blockquote')).toHaveText('First passage');
    await expect(second.getByLabel('Quote or finding')).toHaveValue('Second passage');
    await expect(second.getByLabel('Relationship')).toHaveValue('Contrasts');
    await expect(second.locator('[data-dl-add-ev]')).toBeFocused();
    await peer.keyboard.press('Enter');
    await expect(second.locator('blockquote')).toHaveText('Second passage');
    await expect(second.locator('.dl-count')).toContainText('1 contrasting or critical');
    await boot(page);
    await runPaletteAction(page, 'QCE');
    await expect(page.locator('.dl-sheet blockquote')).toHaveText(['First passage', 'Second passage']);
    expect(pageErrors).toEqual([]);
  } finally {
    await peer.close();
  }
});
