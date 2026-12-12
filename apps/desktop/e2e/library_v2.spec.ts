import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';
import { checkColumnAlignment } from './library_table_checks';
import type { Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const BIB = `@article{weick2005,
  title = {Organizing and the Process of {Sensemaking}},
  author = {Weick, Karl E. and Sutcliffe, Kathleen M. and Obstfeld, David},
  journal = {Organization Science}, year = {2005}, volume = {16}, number = {4}, pages = {409--421},
  doi = {10.1287/orsc.1050.0133}, keywords = {Theory::Sensemaking; Method::Qualitative}
}`;
const NBIB = `PMID- 15450167
TI  - Sleep-dependent memory consolidation.
FAU - Walker, Matthew P
DP  - 2004 Sep
JT  - Neuron
VI  - 44
PG  - 121-33
LID - 10.1016/j.neuron.2004.09.010 [doi]
OT  - Method::Experiment
`;
const ENDNOTE = `<?xml version="1.0"?><xml><records><record><ref-type name="Book">6</ref-type>
<contributors><authors><author>March, James G.</author></authors></contributors>
<titles><title>A Primer on Decision Making</title></titles><dates><year>1994</year></dates>
<publisher>Free Press</publisher></record></records></xml>`;

async function openLibrary(page: Page) {
  await runPaletteAction(page, 'Open Active Research Library');
  await expect(page.locator('#lc-catalog-zone')).toBeVisible();
}

async function importFiles(page: Page) {
  await page.locator('#hidden-file-picker').setInputFiles([
    { name: 'refs.bib', mimeType: 'text/plain', buffer: Buffer.from(BIB) },
    { name: 'pubmed.nbib', mimeType: 'text/plain', buffer: Buffer.from(NBIB) },
    { name: 'endnote.xml', mimeType: 'text/xml', buffer: Buffer.from(ENDNOTE) },
  ]);
  await expect(page.locator('#status-toast')).toContainText('Imported 3 references', { timeout: 10000 });
}

test('bibliography files import by picker and by drop, including PubMed and EndNote XML', async ({ page, pageErrors }) => {
  await boot(page);
  await importFiles(page);
  await openLibrary(page);
  for (const t of ['Organizing and the Process of Sensemaking', 'Sleep-dependent memory consolidation', 'A Primer on Decision Making']) {
    await expect(page.locator('#lc-listview')).toContainText(t);
  }
  // The same files again are recognised as already in the library.
  await page.locator('#hidden-file-picker').setInputFiles([{ name: 'refs.bib', mimeType: 'text/plain', buffer: Buffer.from(BIB) }]);
  await expect(page.locator('#status-toast')).toContainText('1 reference already in the library');

  // A RIS file dropped on the window (HTML5 drop; the desktop window disables the native handler).
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['TY  - JOUR\nTI  - Dropped RIS Paper\nAU  - Roe, Jane\nPY  - 2021\nER  - \n'], 'dropped.ris', { type: 'text/plain' }));
    window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('#status-toast')).toContainText('Imported 1 reference from RIS');
  await expect(page.locator('#lc-listview')).toContainText('Dropped RIS Paper');
  expect(pageErrors).toEqual([]);
});

test('table view: columns, density, header sort and accessible markup', async ({ page, pageErrors }) => {
  await boot(page);
  await importFiles(page);
  await openLibrary(page);
  await page.locator('#lc-view-menu').click();
  const pop = page.locator('#lc-view-popover');
  await expect(pop).toBeVisible();
  await pop.locator('input[name="lcv-mode"][value="table"]').check();
  await pop.locator('[data-lcv-col="doi"]').check();
  await pop.locator('input[name="lcv-density"][value="compact"]').check();
  await pop.locator('#lcv-close').click();
  const table = page.locator('table.q-lib-table');
  await expect(table).toBeVisible();
  await expect(table.locator('th[data-lib-col="doi"]')).toBeVisible();
  await expect(table).toHaveClass(/q-density-compact/);
  await checkColumnAlignment(table);
  const titles = table.locator('td.q-lib-td-title');
  await titles.first().click();
  await expect(table.locator('tr[aria-current="true"]')).toHaveAttribute('aria-rowindex', '2');
  await page.locator('#lc-catalog-zone').press('ArrowDown');
  await expect(table.locator('tr[aria-current="true"]')).toHaveAttribute('aria-rowindex', '3');
  await expect(table.locator('tr.selected')).toHaveAttribute('aria-current', 'true');
  await table.locator('[data-lib-sort="year"]').click();
  const yearTh = page.locator('th[data-lib-col="year"]');
  const first = await yearTh.getAttribute('aria-sort');
  await page.locator('[data-lib-sort="year"]').click();
  await expect(page.locator('th[data-lib-col="year"]')).not.toHaveAttribute('aria-sort', first ?? 'none');
  await expect(page.locator('td.q-lib-td-doi', { hasText: '10.1287/orsc.1050.0133' })).toBeVisible();
  expectAccessible(await audit(page), 'Library table view');
  // Sort with a keyboard from the right edge. A detached button cannot keep focus by itself.
  const list = page.locator('#lc-listview');
  const pages = table.locator('[data-lib-sort="pages"]');
  await list.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
  await pages.focus();
  const left = await list.evaluate((el) => el.scrollLeft);
  await page.keyboard.press('Enter');
  await expect(table.locator('[data-lib-col="pages"]')).not.toHaveAttribute('aria-sort', 'none');
  await expect(pages).toBeFocused();
  await expect.poll(() => list.evaluate((el) => el.scrollLeft)).toBeCloseTo(left, 0);
  await expect(pages).toBeInViewport();
  // The choice persists across a reload.
  await page.reload();
  await expect(page.locator('#dtl-root')).toBeVisible();
  await page.waitForTimeout(600);
  await openLibrary(page);
  await expect(page.locator('table.q-lib-table')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('nested tags show as a tree, and dragging a paper onto a tag or stage applies it', async ({ page, pageErrors }) => {
  await boot(page);
  await importFiles(page);
  await openLibrary(page);
  await page.locator('[data-lf-tab="tags"]').click();
  const toggle = page.locator('[data-tag-toggle="Method"]');
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(page.locator('[data-exp-val="Method::Qualitative"]')).toBeVisible();
  await expect(page.locator('[data-exp-val="Method::Experiment"]')).toBeVisible();
  // Selecting the parent shows papers tagged with any child.
  await page.locator('[data-exp-val="Method"]').click();
  await expect(page.locator('#lc-listview')).toContainText('Sensemaking');
  await expect(page.locator('#lc-listview')).toContainText('Sleep-dependent');
  await expect(page.locator('#lc-listview')).not.toContainText('A Primer on Decision Making');
  await page.locator('[data-exp-val="Method"]').click();

  await page.locator('[data-tag-toggle="Theory"]').click();
  const row = page.locator('[data-cat-id]', { hasText: 'A Primer on Decision Making' }).first();
  // A sync announcement can immediately replace a success toast. Verify
  // membership through the actual filters, including a paper left out.
  const tag = page.locator('[data-drop-tag="Theory::Sensemaking"]');
  await row.dragTo(tag);
  await tag.click();
  await expect(tag).toHaveClass(/selected/);
  await expect(row).toBeVisible();
  await expect(page.locator('#lc-listview')).not.toContainText('Sleep-dependent');
  await tag.click();
  await page.locator('[data-lf-tab="stage"]').click();
  const stage = page.locator('[data-drop-stage="Read again"]').first();
  await row.dragTo(stage);
  await stage.click();
  await expect(stage).toHaveClass(/selected/);
  await expect(row).toBeVisible();
  await expect(page.locator('#lc-listview')).not.toContainText('Organizing and the Process');
  expectAccessible(await audit(page), 'Library tag tree');
  expect(pageErrors).toEqual([]);
});

test('keyboard: J/K move, Space Quick Look, Ctrl+E batch edit, Del asks before deleting', async ({ page, pageErrors }) => {
  await boot(page);
  await importFiles(page);
  await openLibrary(page);
  await page.locator('[data-cat-id]', { hasText: 'A Primer on Decision Making' }).first().click();
  const zone = page.locator('#lc-catalog-zone');
  await zone.focus();
  const before = await page.locator('[data-cat-id].selected').first().getAttribute('data-cat-id');
  // The 1994 book is the last row (newest first), so K moves up and J comes back.
  await page.keyboard.press('k');
  const after = await page.locator('[data-cat-id].selected').first().getAttribute('data-cat-id');
  expect(after).not.toBe(before);
  await page.keyboard.press('j');
  await expect(page.locator('[data-cat-id].selected').first()).toHaveAttribute('data-cat-id', before!);

  await page.keyboard.press('Space');
  const ql = page.locator('#lc-quick-look');
  await expect(ql).toBeVisible();
  await expect(ql).toContainText('A Primer on Decision Making');
  expectAccessible(await audit(page), 'Quick Look');
  await page.keyboard.press('Space');
  await expect(ql).toHaveCount(0);

  await zone.focus();
  await page.keyboard.press('Control+e');
  const be = page.locator('#lc-batch-edit');
  await expect(be).toBeVisible();
  await be.locator('#be-stage').selectOption('Top priority');
  await be.locator('#be-add').fill('decision; Method::Theory');
  await be.locator('#be-apply').click();
  // A follow-up Notion sync can immediately replace the toast. Assert the
  // edited paper and its actual fields after the catalog has repainted.
  const edited = page.locator('[data-cat-id].selected').first();
  await expect(edited).toHaveAttribute('data-cat-id', before!);
  await expect(edited).toContainText('Top priority');
  await expect(edited).toContainText('decision');
  await expect(edited).toContainText('Method::Theory');
  await expect(page.locator('[data-cat-id]', { hasText: 'Sensemaking' }).first()).not.toContainText('Method::Theory');

  await zone.focus();
  await page.keyboard.press('Delete');
  const del = page.locator('#lc-delete-confirm');
  await expect(del).toBeVisible();
  await expect(del.locator('#del-cancel')).toBeFocused();
  await del.locator('#del-ok').click();
  await expect(page.locator('#status-toast')).toContainText('Moved 1 paper to the trash');
  await expect(page.locator('#lc-listview')).not.toContainText('A Primer on Decision Making');
  expect(pageErrors).toEqual([]);
});

test('identifier lookup: recognises IDs, merges field by field, reports failures honestly', async ({ page, pageErrors }) => {
  await boot(page);
  await importFiles(page);
  await page.route(/^https:\/\/doi\.org\/10\.1287/, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/vnd.citationstyles.csl+json',
      body: JSON.stringify({
        DOI: '10.1287/orsc.1050.0133',
        title: 'Organizing and the Process of Sensemaking',
        author: [{ family: 'Weick', given: 'Karl E.' }],
        issued: { 'date-parts': [[2005]] },
        'container-title': 'Organization Science',
        publisher: 'INFORMS',
        page: '409-421',
      }),
    })
  );
  await openLibrary(page);
  await page.locator('[data-cat-id]', { hasText: 'Sensemaking' }).first().click();
  await page.locator('#lc-catalog-zone').focus();
  await page.keyboard.press('Control+l');
  const dlg = page.locator('#folio-identifier-lookup');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('#idl-input')).toHaveValue('10.1287/orsc.1050.0133');
  await expect(dlg.locator('#idl-kind')).toContainText('Recognised as DOI');
  await dlg.locator('#idl-go').click();
  const pub = dlg.locator('[data-idl-row="publisher"]');
  await expect(pub).toContainText('INFORMS');
  await pub.locator('input[value="found"]').check();
  await expect(dlg.locator('[data-idl-row="publisher"] input[value="found"]')).toBeChecked();
  await expect(dlg.locator('[data-idl-row="title"]')).toContainText('same');
  expectAccessible(await audit(page), 'Identifier lookup');
  await dlg.locator('#idl-apply').click();
  await expect(page.locator('#status-toast')).toContainText('Updated Publisher');

  // Offline (every other host is blocked by the fixture): the dialog says so and changes nothing.
  await page.locator('#lc-lookup-id').click();
  await page.locator('#idl-input').fill('978-0-262-03384-8');
  await expect(page.locator('#idl-kind')).toContainText('Recognised as ISBN 9780262033848');
  await page.locator('#idl-go').click();
  await expect(page.locator('#folio-identifier-lookup [role="alert"]')).toContainText('lookup failed');
  await page.locator('#idl-input').fill('not an id');
  await expect(page.locator('#idl-go')).toBeDisabled();
  expect(pageErrors).toEqual([]);
});

test('duplicates merge keeps one record with tags, fields and old citekey aliases', async ({ page, pageErrors }) => {
  await boot(page);
  await importFiles(page);
  // A second copy of the Weick paper without a DOI, so the import does not skip it.
  await page.locator('#hidden-file-picker').setInputFiles([
    { name: 'copy.ris', mimeType: 'text/plain', buffer: Buffer.from('TY  - JOUR\nTI  - Organizing and the process of sense-making.\nAU  - Weick, K\nPY  - 2005\nKW  - copy-tag\nER  - \n') },
  ]);
  await expect(page.locator('#status-toast')).toContainText('Imported 1 reference');
  await openLibrary(page);
  const rows = page.locator('[data-cat-id]', { hasText: /Organizing and the process of sense-?making/i });
  await expect(rows).toHaveCount(2);
  for (const id of await rows.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.catId!))) {
    await page.locator(`[data-cat-chk="${id}"]`).check();
  }
  await page.locator('#lc-merge-checked').click();
  const dlg = page.locator('#lc-dup-merge');
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('old keys saved as BibLaTeX');
  expectAccessible(await audit(page), 'Merge dialog');
  await dlg.locator('#dm-merge').click();
  await expect(page.locator('#status-toast')).toContainText('Merged 2 records');
  await expect(page.locator('[data-cat-id]', { hasText: /Organizing and the process of sense-?making/i })).toHaveCount(1);
  await expect(page.locator('#lc-listview')).toContainText('copy-tag');
  expect(pageErrors).toEqual([]);
});

/** A one-page PDF PDF.js can parse (same builder as classic.spec.ts). */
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

test('merging a reference with a PDF copy keeps the copy that has the file by default', async ({ page, pageErrors }, testInfo) => {
  await boot(page);
  await page.locator('#hidden-file-picker').setInputFiles([
    { name: 'ref.ris', mimeType: 'text/plain', buffer: Buffer.from('TY  - JOUR\nTI  - Field Notes On Trust\nAU  - Kim, Peter\nPY  - 2009\nKW  - ref-tag\nER  - \n') },
  ]);
  await expect(page.locator('#status-toast')).toContainText('Imported 1 reference');
  const file = testInfo.outputPath('Field_Notes_On_Trust.pdf');
  writeFileSync(file, makePdf('Trust repair field notes 4471'));
  await page.locator('#hidden-file-picker').setInputFiles(file);
  await expect(page.locator('[data-pdf-text-layer="1"]').first()).toContainText('Trust repair field notes 4471', { timeout: 15000 });
  await openLibrary(page);
  const rows = page.locator('[data-cat-id]', { hasText: /Field Notes On Trust/i });
  await expect(rows).toHaveCount(2);
  for (const id of await rows.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.catId!))) {
    await page.locator(`[data-cat-chk="${id}"]`).check();
  }
  await page.locator('#lc-merge-checked').click();
  const dlg = page.locator('#lc-dup-merge');
  await expect(dlg).toBeVisible();
  // The PDF copy is the default; the reference without a file is not.
  await expect(dlg.locator('label', { hasText: 'PDF' }).locator('input[name="dm-keep"]')).toBeChecked();
  await expect(dlg.locator('label', { hasText: 'no file' }).locator('input[name="dm-keep"]')).not.toBeChecked();
  // Choosing the reference instead moves the PDF onto it rather than losing it.
  await dlg.locator('label', { hasText: 'no file' }).locator('input[name="dm-keep"]').check();
  await expect(dlg).toContainText('the kept record has no file, so it takes the PDF');
  await expect(dlg.locator('[role="alert"]')).toHaveCount(0);
  expectAccessible(await audit(page), 'Merge dialog with a file');
  await dlg.locator('#dm-merge').click();
  await expect(page.locator('#status-toast')).toContainText('the file moved to the kept record');
  const left = page.locator('[data-cat-id]', { hasText: /Field Notes On Trust/i });
  await expect(left).toHaveCount(1);
  await expect(page.locator('#lc-listview')).toContainText('ref-tag');
  await left.first().dblclick();
  await expect(page.locator('[data-pdf-text-layer="1"]').first()).toContainText('Trust repair field notes 4471', { timeout: 15000 });
  expect(pageErrors).toEqual([]);
});

test('table view renders a window of rows for a large library and follows the scroll', async ({ page, pageErrors }) => {
  await boot(page);
  const big = Array.from({ length: 1200 }, (_, i) => `@article{bulk${i},\n  title = {Bulk paper number ${String(i).padStart(4, '0')}},\n  author = {Writer, Ann},\n  year = {2001},\n  doi = {10.9999/bulk.${i}}\n}`).join('\n');
  await page.locator('#hidden-file-picker').setInputFiles([{ name: 'big.bib', mimeType: 'text/plain', buffer: Buffer.from(big) }]);
  await expect(page.locator('#status-toast')).toContainText('Imported 1200 references', { timeout: 30000 });
  await openLibrary(page);
  await page.locator('#lc-view-menu').click();
  await page.locator('#lc-view-popover input[name="lcv-mode"][value="table"]').check();
  await page.locator('#lcv-close').click();
  const table = page.locator('table.q-lib-table');
  await expect(table).toBeVisible();
  const rendered = await table.locator('tr.q-lib-row').count();
  expect(rendered).toBeLessThanOrEqual(240);
  expect(Number(await table.getAttribute('aria-rowcount'))).toBeGreaterThanOrEqual(1201);
  const list = page.locator('#lc-listview');
  const pages = table.locator('[data-lib-sort="pages"]');
  await list.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
  await pages.focus();
  const left = await list.evaluate((el) => el.scrollLeft);
  await list.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect(page.locator('tr.q-lib-row').last()).toHaveAttribute('aria-rowindex', String(Number(await table.getAttribute('aria-rowcount'))));
  expect(await page.locator('tr.q-lib-row').count()).toBeLessThanOrEqual(240);
  await expect(pages).toBeFocused();
  await expect.poll(() => list.evaluate((el) => el.scrollLeft)).toBeCloseTo(left, 0);
  await expect(pages).toBeInViewport();
  expect(pageErrors).toEqual([]);
});

test('smart collections save facets and can be renamed; citekey patterns preview before applying', async ({ page, pageErrors }) => {
  await boot(page);
  await importFiles(page);
  await openLibrary(page);
  await page.locator('[data-lf-tab="tags"]').click();
  await page.locator('[data-exp-val="Theory"]').click();
  await page.locator('#lc-smart-manage').click();
  const mgr = page.locator('#lc-smart-manager');
  await expect(mgr).toContainText('tags: Theory');
  await mgr.locator('#sm-new-name').fill('Theory papers');
  await mgr.locator('#sm-save-new').click();
  const name = mgr.locator('[data-sm-name]').last();
  await expect(name).toHaveValue('Theory papers');
  await name.fill('Sensemaking theory');
  await name.press('Enter');
  await name.blur();
  await expect(page.locator('#status-toast')).toContainText('Renamed to "Sensemaking theory"');
  await mgr.locator('#sm-done').click();
  await page.locator('#lc-reset-all').click();
  await page.locator('[data-lc-smart]', { hasText: 'Sensemaking theory' }).click();
  await expect(page.locator('#lc-listview')).toContainText('Sensemaking');
  await expect(page.locator('#lc-listview')).not.toContainText('A Primer on Decision Making');

  await page.locator('#lc-batch-citekeys').click();
  const kp = page.locator('#lc-key-pattern');
  await expect(kp).toBeVisible();
  await kp.locator('#kp-pattern').fill('[auth:upper]_[year]_[yeer]');
  await kp.locator('#kp-pattern').press('Enter');
  await expect(kp.locator('[role="alert"]')).toContainText('[yeer]');
  await expect(kp.locator('#kp-apply')).toBeDisabled();
  await kp.locator('#kp-pattern').fill('[auth:upper]_[year]');
  await kp.locator('#kp-pattern').press('Enter');
  await expect(kp).toContainText('WEICK_2005');
  await kp.locator('#kp-apply').click();
  await expect(page.locator('#lc-listview')).toContainText('WEICK_2005');
  expect(pageErrors).toEqual([]);
});
