import { audit, boot, expect, runPaletteAction, test } from './fixtures';

/** Returns a description of the focused element and whether it shows a visible focus indicator. */
async function focusState(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return { tag: 'body', visible: false, ring: false, inDialog: false, name: '' };
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const ring =
      (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1) ||
      (cs.boxShadow !== 'none' && cs.boxShadow !== '') ||
      el.matches(':focus-visible');
    return {
      tag: el.tagName.toLowerCase() + (el.id ? `#${el.id}` : ''),
      visible: r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight,
      ring,
      inDialog: Boolean(el.closest('[role=dialog]')),
      // Same accname order as the shell audit (fixtures.ts): labelledby, aria-label, label, visible text, title.
      name: ((window as unknown as { __folioAccName: (e: Element) => string }).__folioAccName(el) || '').slice(0, 40),
    };
  });
}

test('keyboard Tab order reaches the shell controls with a visible focus ring', async ({ page, pageErrors }) => {
  await boot(page);
  await page.locator('body').click({ position: { x: 2, y: 2 } });
  const seen = new Set<string>();
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    const f = await focusState(page);
    if (f.tag === 'body') continue;
    expect(f.visible, `focused ${f.tag} must be on screen`).toBe(true);
    expect(f.ring, `focused ${f.tag} must show a focus indicator`).toBe(true);
    expect(f.name, `focused ${f.tag} must have an accessible name`).not.toBe('');
    seen.add(f.tag + f.name);
  }
  expect(seen.size, 'Tab should move through many distinct controls').toBeGreaterThan(10);
  expect(pageErrors).toEqual([]);
});

test('studio dialogs trap focus, close on Escape and return focus', async ({ page, pageErrors }) => {
  await boot(page);
  await page.keyboard.press('Control+Alt+k');
  const dlg = page.getByRole('dialog');
  await expect(dlg).toBeVisible();
  await expect(dlg).toHaveAttribute('aria-modal', 'true');
  await expect(dlg).toHaveAccessibleName(/.+/);
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    const f = await focusState(page);
    expect(f.inDialog, `Tab #${i + 1} escaped the dialog to ${f.tag}`).toBe(true);
  }
  await page.keyboard.press('Shift+Tab');
  expect((await focusState(page)).inDialog).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await focusState(page)).inDialog).toBe(false);
  expect(pageErrors).toEqual([]);
});

test('landmarks, tab roles and live status are exposed to assistive tech', async ({ page, pageErrors }) => {
  await boot(page);
  await expect(page.locator('#status-toast')).toHaveAttribute('role', 'status');
  await expect(page.locator('#status-toast')).toHaveAttribute('aria-live', 'polite');
  const r = await audit(page);
  expect(r.unnamedControls, 'every visible control needs an accessible name').toEqual([]);
  expect(r.silentTruncation, 'truncated text must expose its full text').toEqual([]);
  // F1 / Shift+F1 still land on Home / Configuration and the active tab is announced.
  await page.keyboard.press('Shift+F1');
  await expect(page.locator('.dtl-tab.active').first()).toContainText(/Configuration/);
  await page.keyboard.press('F1');
  await expect(page.locator('.dtl-tab.active').first()).toContainText(/Home/);
  expect(pageErrors).toEqual([]);
});

for (const [label, query] of [
  ['Library', 'Open Active Research Library'],
  ['Obsidian vault', 'Obsidian'],
  ['Writer Pro', 'Writer Pro'],
  ['Submission Desk', 'Submission Desk'],
  ['Calc statistics', 'Calc'],
] as const) {
  test(`keyboard reaches ${label} controls with a visible focus ring`, async ({ page, pageErrors }) => {
    await boot(page);
    await runPaletteAction(page, query);
    await page.waitForTimeout(400);
    // Start inside the active tab's content, then walk forward.
    await page.evaluate(() => {
      const pane = document.querySelector<HTMLElement>('.dtl-pane-body, .dtl-content, #dtl-root');
      const first = pane?.querySelector<HTMLElement>('.dtl-tab.active') ?? null;
      first?.focus();
    });
    const inside = new Set<string>();
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      const f = await focusState(page);
      if (f.tag === 'body') continue;
      expect(f.ring, `${label}: focused ${f.tag} must show a focus indicator`).toBe(true);
      expect(f.name, `${label}: focused ${f.tag} must have an accessible name`).not.toBe('');
      inside.add(f.tag + f.name);
    }
    expect(inside.size, `${label}: Tab should reach many controls`).toBeGreaterThan(8);
    expect(pageErrors).toEqual([]);
  });
}
