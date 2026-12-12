import type { Page } from '@playwright/test';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

async function openReader(page: Page) {
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-id="doc-asreview"]').first().dblclick();
  await expect(page.locator('#pr-stage [data-pdf-text-layer="1"] span').first()).toBeVisible({ timeout: 15000 });
  return page.locator('[data-dtl-tab="doc:doc-asreview"]');
}

test('a repeated Reader lookup restores Wiktionary, while reopening the Web tab keeps a custom address', async ({ page, pageErrors }) => {
  const reader = await openReader(page);
  const lookup = async () => {
    await clickToolbarButton(page, '#pr-tool-select');
    const text = page.locator('#pr-stage [data-pdf-text-layer="1"] span').filter({ hasText: /[a-z]{5}/i }).first();
    await expect(text).toBeVisible({ timeout: 15000 });
    await text.evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await page.getByText('Lookup in Dictionary', { exact: true }).click();
    await expect(page.locator('#web-target-host')).toHaveText('en.wiktionary.org');
  };
  await lookup();
  const address = page.locator('#web-url-input');
  const original = await address.inputValue();
  await address.fill('https://example.org/custom');
  await reader.click();
  await page.locator('[data-dtl-tab="tool:web"]').click();
  await expect(address).toHaveValue('https://example.org/custom');
  await reader.click();
  await lookup();
  await expect(address).toHaveValue(original);
  await expect(page.locator('#web-reset')).toBeHidden();
  expect(pageErrors).toEqual([]);
});

test('printing long Crossref results excludes an adjacent Reader and restores the dock', async ({ page, pageErrors }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.route('https://api.crossref.org/**', route => route.fulfill({ json: { message: {
    items: Array.from({ length: 6 }, (_, i) => ({
      title: [`Study ${i + 1} · ${'Long title with a line break opportunity. '.repeat(64)}`],
      author: [{ family: 'Researcher' }],
    })),
  } } }));
  const reader = await openReader(page);
  await reader.click({ button: 'right' });
  await page.getByText('Move pane to top-right-hand group (Split Side-by-Side)').click();
  await page.locator('[data-dtl-tab="start"]').click();
  await clickToolbarButton(page, '#sp-btn-tools');
  await page.getByText('Scholarly Web Browser', { exact: true }).click();
  const adjacent = page.locator('[data-dtl-content="top-right"] #pr-stage');
  await expect(adjacent).toBeVisible();
  const print = page.locator('#web-print');
  await expect(print).toBeDisabled();
  await page.locator('#web-q-input').fill('reading habits');
  await page.locator('#web-run-live').click();
  await expect(print).toBeEnabled();
  await expect(page.locator('#web-records li')).toHaveCount(6);
  await expect(page.locator('#web-records')).not.toContainText('@researcher');
  await page.locator('#web-url-input').fill('https://example.org/private');

  // Observe print media synchronously while the app owns the print snapshot.
  // No operating-system dialog, paper, or external request is needed.
  await page.emulateMedia({ media: 'print' });
  const result = await page.evaluate(() => {
    const original = window.print;
    let snapshot;
    window.print = () => {
      const root = document.getElementById('sw-print-root')!;
      const last = root.querySelector('li:last-child')!;
      snapshot = {
        visible: [...document.body.children].filter(el => el.getClientRects().length).map(el => el.id),
        records: root.querySelectorAll('li').length,
        containsControls: !!root.querySelector('button, input, select'),
        summary: root.querySelector('p')?.textContent,
        containsAddress: root.textContent?.includes('example.org/private'),
        overflow: [document.documentElement, document.body, root].map(el => getComputedStyle(el).overflow),
        pastFirstPage: last.getBoundingClientRect().bottom > 1200,
        fits: last.getBoundingClientRect().bottom <= document.body.getBoundingClientRect().bottom + 1,
      };
      window.dispatchEvent(new Event('afterprint'));
    };
    try {
      document.querySelector<HTMLButtonElement>('#web-print')!.click();
      return snapshot;
    } finally {
      window.print = original;
    }
  });
  expect(result).toEqual({
    visible: ['sw-print-root'], records: 6, containsControls: false, summary: '6 records for “reading habits”',
    containsAddress: false, overflow: ['visible', 'visible', 'visible'], pastFirstPage: true, fits: true,
  });
  await page.emulateMedia({ media: 'screen' });
  await expect(page.locator('#sw-print-root, .sw-printing')).toHaveCount(0);
  await expect(adjacent).toBeVisible();
  await expect(page.locator('#web-url-input')).toHaveValue('https://example.org/private');
  expect(pageErrors).toEqual([]);
});
