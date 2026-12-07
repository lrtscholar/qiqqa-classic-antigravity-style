import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';
import { writeFileSync } from 'node:fs';

/** Builds a one-page PDF whose text layer must contain `text`. Offsets are computed so PDF.js parses the xref cleanly. */
function makePdf(text: string): Buffer {
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const stream = `BT /F1 24 Tf 72 700 Td (${text}) Tj ET`;
  objs[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

test('Reader opens a library paper with a selectable text layer and page count', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  const open = page.locator('[data-cat-open]').first();
  await expect(open).toBeVisible();
  await open.click();
  const firstText = page.locator('[data-pdf-text-layer="1"] span').first();
  await expect(firstText).toBeVisible({ timeout: 15000 });
  const words = await page.locator('[data-pdf-text-layer="1"]').innerText();
  expect(words.trim().length, 'page 1 must expose real text').toBeGreaterThan(40);
  await expect(page.locator('.pdf-page-corner-badge').first()).toHaveText(/Page 1 \/ \d+/);
  expectAccessible(await audit(page), 'Reader');
  expect(pageErrors).toEqual([]);
});

test('PDF import adds the file to the library and opens its text in the Reader', async ({ page, pageErrors }, testInfo) => {
  await boot(page);
  const file = testInfo.outputPath('Imported_Field_Notes.pdf');
  writeFileSync(file, makePdf('Folio import marker 7731'));
  await page.locator('#hidden-file-picker').setInputFiles(file);
  await expect(page.locator('[data-pdf-text-layer="1"]').first()).toContainText('Folio import marker 7731', { timeout: 15000 });
  await runPaletteAction(page, 'Open Active Research Library');
  await expect(page.locator('[data-cat-open]').first()).toBeVisible();
  await expect(page.locator('body')).toContainText('Imported Field Notes');
  expect(pageErrors).toEqual([]);
});

test('BibTeX Sniffer saves an edited title and validates the record', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Qiqqa BibTeX Sniffer Wizard');
  const title = page.locator('#snf-f-title');
  await expect(title).toBeVisible();
  const key = await page.locator('#snf-f-key').inputValue();
  await title.fill('Sniffer Edited Title 4410');
  await title.press('Tab');
  await expect(page.locator('#snf-f-title')).toHaveValue('Sniffer Edited Title 4410');
  await clickToolbarButton(page, '#snf-validate');
  await expect(page.locator('body')).toContainText(`Validated BibTeX for @${key}`);
  expectAccessible(await audit(page), 'BibTeX Sniffer');
  // The edit must reach the library record, not only the form.
  await runPaletteAction(page, 'Open Active Research Library');
  await expect(page.locator('body')).toContainText('Sniffer Edited Title 4410');
  expect(pageErrors).toEqual([]);
});

test('InCite copies a formatted citation for the chosen paper', async ({ page, pageErrors, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await boot(page);
  await runPaletteAction(page, 'Open Qiqqa InCite Citation Manager');
  const cite = page.locator('[data-inc-quick-cite]').first();
  await expect(cite).toBeVisible();
  const label = (await cite.innerText()).match(/\(([^)]+)\)/)?.[1] ?? '';
  expect(label).toMatch(/\d{4}|n\.d\./);
  await page.locator('[data-inc-doc]').first().click();
  await page.locator('#inc-copy-snippet').click();
  await expect(page.locator('body')).toContainText(/Copied citation snippet "\(.+\d{4}\)"/);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toMatch(/^\(.+, \d{4}[a-z]?\)$/);
  expectAccessible(await audit(page), 'InCite');
  expect(pageErrors).toEqual([]);
});

test('crowded tab strips offer a list of every tab, and the status bar never cuts an item in half', async ({ page, pageErrors }) => {
  await boot(page);
  for (const action of [
    'Open Active Research Library',
    'Open Qiqqa InCite Citation Manager',
    'Open Qiqqa BibTeX Sniffer Wizard',
    'Open Discovery',
    'Open Submission Desk',
    'Citation Galaxy',
  ]) {
    await runPaletteAction(page, action);
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('#qcp-input')).toBeHidden();
  await page.waitForTimeout(400);
  const strip = page.locator('.dtl-tabs-scroll').first();
  const overflowing = await strip.evaluate((el) => el.scrollWidth > el.clientWidth + 2);
  const listBtn = page.locator('.dtl-tab-list-btn').first();
  if (overflowing) {
    await expect(listBtn).toBeVisible();
    const tabTitles = await strip.locator('.dtl-tab-title').allInnerTexts();
    await listBtn.click();
    const items = page.locator('.aug-popup-menu .aug-menu-item');
    await expect(items).toHaveCount(tabTitles.length);
    // Picking the first tab from the list activates it.
    await items.first().click();
    await expect(strip.locator('.dtl-tab').first()).toHaveClass(/active/);
  } else {
    await expect(listBtn).toHaveCount(0);
  }
  const cut = await page.evaluate(() => {
    const bar = document.querySelector('.qiqqa-statusbar')!.getBoundingClientRect();
    return Array.from(document.querySelectorAll<HTMLElement>('.qiqqa-statusbar > [data-sb-priority]'))
      .filter((el) => !el.hidden)
      .filter((el) => el.getBoundingClientRect().right > bar.right + 0.5)
      .map((el) => el.id || el.textContent?.trim());
  });
  expect(cut, 'status bar items must be shown whole or hidden').toEqual([]);
  expect(pageErrors).toEqual([]);
});
