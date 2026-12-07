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
    if (r.hOverflow) problems.push(`${label}: horizontal page overflow`);
    if (r.statusbarH > 36) problems.push(`${label}: status bar ${r.statusbarH}px`);
    if (r.svgOverlapCount) problems.push(`${label}: overlapping chart labels ${JSON.stringify(r.svgOverlaps)}`);
    if (r.nodeOverlapCount) problems.push(`${label}: overlapping chart nodes ${JSON.stringify(r.nodeOverlaps)}`);
    if (r.textOverlapCount) problems.push(`${label}: text drawn over other text ${JSON.stringify(r.textOverlaps)}`);
    if (r.unnamedCount) problems.push(`${label}: controls without accessible names ${JSON.stringify(r.unnamedControls)}`);
    if (r.silentTruncationCount) problems.push(`${label}: truncated text without full-text tooltip ${JSON.stringify(r.silentTruncation)}`);
    if (process.env.AUDIT_REPORT) console.log('AUDIT', label, JSON.stringify({ aaa: r.aaa, fails: r.failSamples, nodes: r.nodeOverlaps, text: r.textOverlaps, trunc: r.silentTruncation, tc: r.silentTruncationCount, unnamed: r.unnamedControls, uc: r.unnamedCount }));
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
