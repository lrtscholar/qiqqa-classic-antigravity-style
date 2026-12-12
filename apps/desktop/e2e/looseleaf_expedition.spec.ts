import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';
import { nativePdfPair } from './browser_primary_fixture';

test('Opening Expedition keeps tags untouched. Refresh maps the result by paper ID.', async ({ page, pageErrors }) => {
  const { id } = await nativePdfPair(page);
  await boot(page);
  await expect(page.locator('#status-toast')).toContainText('Vault hydrated');
  await page.evaluate((docId) => {
    type Invoke = (cmd: string, args: Record<string, unknown>) => Promise<unknown>;
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } }).__TAURI_INTERNALS__;
    const invoke = internals.invoke.bind(internals);
    internals.invoke = async (cmd, args) => {
      if (cmd !== 'run_expedition_and_autotags') return invoke(cmd, args);
      const calls = JSON.parse(sessionStorage.getItem('expedition-calls') ?? '[]');
      sessionStorage.setItem('expedition-calls', JSON.stringify([...calls, args]));
      return {
        doc_order: ['paper-removed', docId], doc_lookup: {}, tags_updated: 0,
        themes: [
          { theme_id: 0, label: 'Removed paper', top_terms: [], doc_indices: [0] },
          { theme_id: 1, label: 'Measurement & reliability', top_terms: [], doc_indices: [1] },
        ],
      };
    };
  }, id);
  const calls = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('expedition-calls') ?? '[]'));
  const chooseExpert = page.locator('[data-first-run=expert]');
  if (await chooseExpert.isVisible()) await chooseExpert.click();
  if (!await page.locator('#sp-btn-expedition').count()) await clickToolbarButton(page, '#sp-btn-expert');
  await clickToolbarButton(page, '#sp-btn-expedition');
  const count = page.getByRole('spinbutton', { name: 'Number of themes' });
  await expect(count).toBeVisible();
  expect(await calls()).toEqual([]);
  await runPaletteAction(page, 'Open Active Research Library');
  const row = page.locator('[data-cat-id="' + id + '"]').first();
  await row.click({ button: 'right' });
  await page.getByText('Explore in Expedition', { exact: true }).first().click();
  await expect(count).toBeVisible();
  expect(await calls()).toEqual([]);
  await count.fill('4');
  await page.locator('#exp-btn-refresh').click();
  await expect(page.locator('[data-exp-reveal]')).toHaveCount(1);
  await expect(page.locator('[data-exp-reveal]')).toContainText('Measurement & reliability');
  expect(await calls()).toEqual([expect.objectContaining({ persistTags: true, numThemes: 4, libraryId: 'library-native' })]);
  const active = page.locator('[data-exp-pick-doc][aria-current=true]');
  await expect(active).toHaveAttribute('data-exp-pick-doc', id);
  await page.locator('#exp-toggle-right').click();
  await expect(page.locator('#exp-toggle-right')).toHaveAttribute('aria-expanded', 'false');
  await page.locator('[data-exp-topic-hdr="1"]').press('Enter');
  await expect(active).toHaveCount(0);
  await page.locator('[data-exp-reveal]').press('Enter');
  await expect(active).toHaveCount(1);
  expectAccessible(await audit(page), 'Expedition after a library change');
  await page.setViewportSize({ width: 630, height: 780 });
  await page.locator('#exp-btn-at-manage').click();
  await expect(page.locator('#bwl-white')).toBeFocused();
  expectAccessible(await audit(page), 'Expedition rules in a narrow workspace');
  await page.keyboard.press('Escape');
  await expect(page.locator('#exp-btn-at-manage')).toBeFocused();
  expect(await calls()).toHaveLength(1);
  expect(pageErrors).toEqual([]);
});
