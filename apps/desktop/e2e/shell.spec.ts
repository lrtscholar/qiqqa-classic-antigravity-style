import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';

test.describe('Classic Qiqqa shell', () => {
  test('boots offline with no page errors and an accessible Home', async ({ page, pageErrors }) => {
    await boot(page);
    await expect(page.locator('.dtl-root')).toContainText('Home');
    expectAccessible(await audit(page), 'Home');
    expect(pageErrors).toEqual([]);
  });

  test('F1 returns Home and Shift+F1 opens Configuration', async ({ page, pageErrors }) => {
    await boot(page);
    await runPaletteAction(page, 'Open Active Research Library');
    await page.keyboard.press('Shift+F1');
    await expect(page.locator('.dtl-root')).toContainText('Configuration');
    await expect(page.locator('.dtl-tab.active').first()).toContainText('Configuration');
    await page.keyboard.press('F1');
    await expect(page.locator('.dtl-tab.active').filter({ hasText: 'Home' })).toHaveCount(1);
    await expect(page.locator('.dtl-tab.active').filter({ hasText: 'Configuration' })).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('toolbar density modes keep every toolbar on one row', async ({ page, pageErrors }) => {
    await boot(page);
    await runPaletteAction(page, 'Open Active Research Library');
    for (const mode of ['streamlined', 'standard', 'expert'] as const) {
      await page.evaluate((m) => {
        const raw = JSON.parse(localStorage.getItem('folio_ui_customization_v1') || '{}');
        localStorage.setItem('folio_ui_customization_v1', JSON.stringify({ ...raw, version: 1, toolbarMode: m }));
      }, mode);
      await page.reload();
      await page.waitForTimeout(900);
      await expect(page.locator('html')).toHaveAttribute('data-toolbar-mode', mode);
      if (mode !== 'expert') {
        // A toolbar wraps when some button starts below the bottom edge of the highest button.
        const rows = await page.evaluate(() =>
          Array.from(document.querySelectorAll<HTMLElement>('.aug-toolbar-left'))
            .filter((b) => b.offsetParent)
            .map((b) => {
              const rects = Array.from(b.children)
                .filter((c) => (c as HTMLElement).offsetParent && !(c as HTMLElement).classList.contains('aug-spacer'))
                .map((c) => (c as HTMLElement).getBoundingClientRect());
              if (!rects.length) return 1;
              const firstBottom = Math.min(...rects.map((r) => r.bottom));
              return rects.some((r) => r.top >= firstBottom - 1) ? 2 : 1;
            })
        );
        for (const r of rows) expect(r, `${mode}: toolbar wraps`).toBeLessThanOrEqual(1);
      }
      expectAccessible(await audit(page), `Library (${mode})`);
    }
    // Overflowed buttons stay reachable through the More menu.
    await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('folio_ui_customization_v1') || '{}');
      localStorage.setItem('folio_ui_customization_v1', JSON.stringify({ ...raw, toolbarMode: 'streamlined' }));
    });
    await page.reload();
    await page.waitForTimeout(900);
    const more = page.locator('.tb-more-btn:visible').first();
    await expect(more).toBeVisible();
    await more.click();
    await expect(page.locator('.tb-more-panel:not([hidden])')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.tb-more-panel:not([hidden])')).toHaveCount(0);
    await expect(more).toBeFocused();
    const reflow = () => page.evaluate(() => new Promise<void>((done) => {
      window.dispatchEvent(new Event('resize'));
      requestAnimationFrame(() => requestAnimationFrame(() => done()));
    }));
    await reflow();
    await expect(more).toBeFocused();
    await more.press('Enter');
    const open = page.locator('.tb-more-panel:not([hidden])');
    await expect(open).toHaveCount(1);
    await reflow();
    await expect(open.locator('button').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    // With all but the first overflowed button hidden by a custom
    // layout, the remaining button takes the place of More on the bar.
    const promoted = await more.evaluateHandle((el) => {
      const panel = el.parentElement!.querySelector('.tb-more-panel')!;
      const bar = el.closest('.aug-toolbar-left')!;
      const first = panel.querySelector<HTMLButtonElement>('button:not(:disabled)')!;
      for (const item of bar.querySelectorAll<HTMLElement>(':scope > :not(.tb-more-wrap), .tb-more-panel > *')) {
        if (!item.contains(first)) item.style.display = 'none';
      }
      return first;
    });
    await reflow();
    expect(await promoted.evaluate((el) =>
      el.isConnected && !el.closest('.tb-more-panel') && document.activeElement === el)).toBe(true);
    await promoted.dispose();
    expect(pageErrors).toEqual([]);
  });

  test('split panes keep toolbar captions apart and push extras into More', async ({ page, pageErrors }) => {
    await boot(page);
    await runPaletteAction(page, 'Split Library + Literature Synthesis Matrix');
    await page.waitForTimeout(800);
    // Each visible toolbar button must be at least as wide as its own caption, and no two may overlap.
    const issues = await page.evaluate(() => {
      const out: string[] = [];
      for (const bar of Array.from(document.querySelectorAll<HTMLElement>('.aug-toolbar-left'))) {
        if (!bar.offsetParent) continue;
        const btns = Array.from(bar.querySelectorAll<HTMLElement>(':scope > .aug-tb-btn, :scope > * > .aug-tb-btn')).filter((b) => b.offsetParent && !b.closest('.tb-more-panel'));
        const rects = btns.map((b) => b.getBoundingClientRect());
        btns.forEach((b, i) => {
          const cap = b.querySelector<HTMLElement>('.aug-tb-caption');
          if (cap && cap.offsetParent && cap.scrollWidth > b.clientWidth + 1) out.push(`caption wider than button: ${cap.textContent?.trim()}`);
          for (let j = i + 1; j < rects.length; j++) {
            const a = rects[i], c = rects[j];
            if (Math.min(a.right, c.right) - Math.max(a.left, c.left) > 1 && Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top) > 1)
              out.push(`buttons overlap: ${b.textContent?.trim()} / ${btns[j].textContent?.trim()}`);
          }
        });
        if (bar.scrollWidth > bar.clientWidth + 1) out.push('toolbar row overflows its pane');
      }
      return out;
    });
    expect(issues).toEqual([]);
    expectAccessible(await audit(page), 'Split Library + Matrix');
    expect(pageErrors).toEqual([]);
  });

  test('keymap presets: Classic chords, Vim bare keys ignored while typing', async ({ page, pageErrors }) => {
    await boot(page);
    await page.keyboard.press('Control+Alt+j');
    await expect(page.locator('.sd-root')).toBeVisible();
    await page.keyboard.press('Control+Alt+b');
    await expect(page.getByRole('dialog', { name: /vault/i })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: /vault/i })).toHaveCount(0);

    await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('folio_ui_customization_v1') || '{}');
      localStorage.setItem('folio_ui_customization_v1', JSON.stringify({ ...raw, version: 1, keymapPreset: 'vim' }));
    });
    await page.reload();
    await page.waitForTimeout(700);
    await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
    await page.keyboard.press(':');
    await expect(page.locator('#qcp-input')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#qcp-input')).toHaveCount(0);
    // Typing a colon inside a text field must not steal focus.
    await page.keyboard.press('Control+Alt+j');
    const input = page.locator('#sd-authors');
    await input.click();
    await input.type('Doe: Jane');
    await expect(page.locator('#qcp-input')).toHaveCount(0);
    await expect(input).toHaveValue('Doe: Jane');
    await expect(page.locator('[data-chord-for="palette"]').first()).toContainText(':');
    expect(pageErrors).toEqual([]);
  });

  test('customize dialog pins a tool and hides a suite, and both survive a reload', async ({ page, pageErrors }) => {
    await boot(page);
    await page.keyboard.press('Control+Alt+k');
    const dlg = page.getByRole('dialog');
    await expect(dlg).toBeVisible();
    expectAccessible(await audit(page), 'Customize dialog');
    await dlg.locator('#cw-pin-filter').fill('Open Discovery');
    await dlg.locator('[data-pin-toggle="v11:open-discovery"]').last().click();
    await dlg.locator('[data-cw-tab="suites"]').click();
    await dlg.locator('[data-suite-toggle="cpu_ai"]').uncheck();
    await page.keyboard.press('Escape');
    await page.reload();
    await page.waitForTimeout(800);
    const pin = page.locator('#dtl-pinned-tools [data-pin-action="v11:open-discovery"]');
    await expect(pin).toBeVisible();
    await pin.click();
    await expect(page.locator('.od-root')).toBeVisible();
    await page.keyboard.press('Control+k');
    await page.locator('#qcp-input').fill('CPU Semantic');
    await page.waitForTimeout(150);
    await expect(page.locator('[data-qcp-id="suite:cpu-ai"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    expect(pageErrors).toEqual([]);
  });

  test('saved split layouts round-trip', async ({ page, pageErrors }) => {
    await boot(page);
    await runPaletteAction(page, 'Open Active Research Library');
    await page.keyboard.press('Control+Alt+s');
    const name = page.getByRole('dialog').locator('input').first();
    await name.fill('Lit review');
    await page.keyboard.press('Enter');
    await page.locator('.dtl-tab.active').filter({ hasText: 'Library' }).locator('.dtl-tab-close').click();
    await expect(page.locator('.dtl-tab').filter({ hasText: 'Library' })).toHaveCount(0);
    await runPaletteAction(page, 'Restore layout: Lit review');
    await expect(page.locator('#status-toast')).toContainText('Lit review');
    await expect(page.locator('.dtl-tab.active').filter({ hasText: 'Library' })).toHaveCount(1);
    expect(pageErrors).toEqual([]);
  });
});
