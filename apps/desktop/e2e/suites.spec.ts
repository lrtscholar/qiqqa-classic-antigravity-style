import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';

// [label, palette query, text the newly active tab must show]
const SURFACES: [string, string, RegExp][] = [
  ['Library', 'Open Active Research Library', /Library/],
  ['Obsidian vault', 'Obsidian', /Obsidian/],
  ['Notion databases', 'Notion', /Notion/],
  ['Anki FSRS', 'Anki', /Anki/],
  ['Writer Pro', 'Writer Pro', /Writer/],
  ['Calc statistics', 'Calc', /Calc/],
  ['PRISMA & StatCheck', 'PRISMA', /PRISMA/],
  ['3D shelf', '3D Paper Shelf', /3D|Shelf/],
  ['Citation Galaxy', 'Citation Galaxy', /Galaxy/],
  ['CPU embeddings', 'CPU Semantic', /CPU/],
  ['ABDC / Nature-Science pool', 'ABDC', /ABDC/],
  ['Synthesis Matrix', 'Synthesis Matrix', /Matrix/],
  ['Configuration', 'Configuration', /Configuration/],
  ['Submission Desk', 'Submission Desk', /Submission/],
  ['Open Discovery', 'Open Discovery', /Discovery/],
];

test('every suite renders accessibly at this persona viewport', async ({ page, pageErrors }) => {
  await boot(page);
  const problems: string[] = [];
  for (const [label, query, tabText] of SURFACES) {
    await runPaletteAction(page, query);
    await page.waitForTimeout(400);
    const activeTitles = (await page.locator('.dtl-tab.active').allTextContents()).join(' | ');
    if (!tabText.test(activeTitles)) problems.push(`${label}: palette opened "${activeTitles}" instead`);
    const r = await audit(page);
    if (r.fails) problems.push(`${label}: contrast ${JSON.stringify(r.failSamples)}`);
    if (r.clippedCount) problems.push(`${label}: clipped ${JSON.stringify(r.clipped)}`);
    if (r.hiddenClipCount) problems.push(`${label}: text cut off by a hidden-overflow container ${JSON.stringify(r.hiddenClips)}`);
    if (r.hOverflow) problems.push(`${label}: horizontal page overflow`);
    if (r.statusbarH > 36) problems.push(`${label}: status bar ${r.statusbarH}px`);
    if (r.svgOverlapCount) problems.push(`${label}: overlapping chart labels ${JSON.stringify(r.svgOverlaps)}`);
    if (r.nodeOverlapCount) problems.push(`${label}: overlapping chart nodes ${JSON.stringify(r.nodeOverlaps)}`);
    if (r.smallSvgTextCount) problems.push(`${label}: chart labels smaller than 11px ${JSON.stringify(r.smallSvgText)}`);
    if (r.textOverlapCount) problems.push(`${label}: text drawn over other text ${JSON.stringify(r.textOverlaps)}`);
    if (r.unnamedCount) problems.push(`${label}: controls without accessible names ${JSON.stringify(r.unnamedControls)}`);
    if (r.silentTruncationCount) problems.push(`${label}: truncated text without full-text tooltip ${JSON.stringify(r.silentTruncation)}`);
    // Re-audit with every scroll area scrolled to the bottom, so content below the fold is checked too.
    const scrolled = await page.evaluate(() => {
      let n = 0;
      for (const el of Array.from(document.querySelectorAll<HTMLElement>('#dtl-root *'))) {
        const cs = getComputedStyle(el);
        if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 40 && el.offsetParent) {
          el.dataset.auditScrollTop = String(el.scrollTop);
          el.scrollTop = el.scrollHeight;
          n++;
        }
      }
      return n;
    });
    if (scrolled) {
      await page.waitForTimeout(250);
      const rb = await audit(page);
      if (rb.fails) problems.push(`${label} (scrolled): contrast ${JSON.stringify(rb.failSamples)}`);
      if (rb.clippedCount) problems.push(`${label} (scrolled): clipped ${JSON.stringify(rb.clipped)}`);
      if (rb.smallSvgTextCount) problems.push(`${label} (scrolled): chart labels smaller than 11px ${JSON.stringify(rb.smallSvgText)}`);
      if (rb.svgOverlapCount) problems.push(`${label} (scrolled): overlapping chart labels ${JSON.stringify(rb.svgOverlaps)}`);
      if (rb.textOverlapCount) problems.push(`${label} (scrolled): text drawn over other text ${JSON.stringify(rb.textOverlaps)}`);
      if (rb.unnamedCount) problems.push(`${label} (scrolled): controls without accessible names ${JSON.stringify(rb.unnamedControls)}`);
      if (rb.silentTruncationCount) problems.push(`${label} (scrolled): truncated text without tooltip ${JSON.stringify(rb.silentTruncation)}`);
      await page.evaluate(() => {
        for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-audit-scroll-top]'))) {
          el.scrollTop = Number(el.dataset.auditScrollTop);
          delete el.dataset.auditScrollTop;
        }
      });
    }
    if (process.env.AUDIT_REPORT) console.log('AUDIT', label, JSON.stringify({ ph: r.placeholderOnly, phc: r.placeholderOnlyCount, aaa: r.aaa, fails: r.failSamples, nodes: r.nodeOverlaps, hclip: r.hiddenClips, small: r.smallSvgText, svg: r.svgOverlaps, text: r.textOverlaps, trunc: r.silentTruncation, tc: r.silentTruncationCount, unnamed: r.unnamedControls, uc: r.unnamedCount }));
  }
  expect(problems).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('daylight and nocturnal themes both pass contrast on Home and Library', async ({ page, pageErrors }) => {
  await boot(page);
  for (const themeId of ['looseleaf', 'qiqqa-blue', 'll-night-library', 'oled-midnight', 'hc-dark']) {
    await page.evaluate((t) => {
      const cur = JSON.parse(localStorage.getItem('folio_appearance_v7') || '{}');
      localStorage.setItem('folio_appearance_v7', JSON.stringify({ ...cur, themeId: t }));
    }, themeId);
    await page.reload();
    await page.waitForTimeout(500);
    expectAccessible(await audit(page), `Home · ${themeId}`);
    await runPaletteAction(page, 'Open Active Research Library');
    expectAccessible(await audit(page), `Library · ${themeId}`);
  }
  expect(pageErrors).toEqual([]);
});
