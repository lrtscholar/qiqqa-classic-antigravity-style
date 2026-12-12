import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';

test('Knowledge and Office preserve keyboard focus and apply paper only in Looseleaf', async ({ page, pageErrors }) => {
  await boot(page);
  const paper = await page.locator('html').getAttribute('data-ll-style') === '1';
  for (const [command, suite, selector] of [
    ['Open Markdown Research Notes', '.fks-root', '[data-fks-suite=anki]'],
    ['Writer Pro', '.aos-root', '[data-suite=slides]'],
  ] as const) {
    await runPaletteAction(page, command);
    const root = page.locator(suite).first();
    const tool = root.locator(selector);
    await expect(tool).toHaveAttribute('aria-pressed', 'false');
    await tool.press('Enter');
    await expect(tool).toHaveAttribute('aria-pressed', 'true');
    await expect(tool).toBeFocused();
    await expect(root.locator(':is(.fks-suite-tabs, .aos-suite-tabs) > [aria-pressed=true]')).toHaveCount(1);
    const surface = await root.evaluate((el) => {
      const style = getComputedStyle(el);
      const flat = matchMedia('(forced-colors: active), (prefers-contrast: more)').matches;
      return { flat, grain: style.backgroundImage !== 'none', suiteType: style.getPropertyValue('--suite-type').trim() };
    });
    if (paper) {
      expect(surface.grain).toBe(!surface.flat);
      expect(surface.suiteType).toBeTruthy();
      if (suite === '.fks-root') {
        const selected = root.locator('[data-ank-view][aria-pressed=true]');
        const colors = () => selected.evaluate((el) => {
          const css = getComputedStyle(el);
          return [css.color, css.backgroundColor, css.backgroundImage];
        });
        const resting = await colors();
        await selected.hover();
        await expect.poll(colors).toEqual(resting);
        expectAccessible(await audit(page), 'Selected study view on hover');
      }
    } else {
      expect(surface.suiteType).toBe('');
    }
    if (suite === '.fks-root') {
      const browse = root.locator('[data-ank-view=browse]');
      await browse.press('Enter');
      await expect(browse).toHaveAttribute('aria-pressed', 'true');
      await expect(browse).toBeFocused();
      await root.locator('[data-fks-suite=notion]').press('Enter');
      const kanban = root.locator('[data-not-view=kanban]');
      await kanban.press('Enter');
      await expect(kanban).toHaveAttribute('aria-pressed', 'true');
      await expect(kanban).toBeFocused();
    }
  }
  expect(pageErrors).toEqual([]);
});
