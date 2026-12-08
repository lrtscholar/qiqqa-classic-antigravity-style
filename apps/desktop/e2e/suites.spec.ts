import { accessibilityProblems, audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';
import type { Page } from '@playwright/test';

// [label, palette query, text the newly active tab must show]
const SURFACES: [string, string, RegExp][] = [
  ['Library', 'Open Active Research Library', /Library/],
  ['Obsidian vault', 'Obsidian', /Obsidian/],
  ['Notion databases', 'Notion', /Notion/],
  ['Anki FSRS', 'Anki', /Anki/],
  ['Writer Pro', 'Writer Pro', /Writer/],
  ['Calc statistics', 'Calc', /Calc/],
  ['Impress slides', 'Impress Academic Slide Deck', /Impress|Slide/],
  ['PRISMA & StatCheck', 'PRISMA', /PRISMA/],
  ['3D shelf', '3D Paper Shelf', /3D|Shelf/],
  ['Citation Galaxy', 'Citation Galaxy', /Galaxy/],
  ['CPU embeddings', 'CPU Semantic', /CPU/],
  ['ABDC / Nature-Science pool', 'ABDC', /ABDC/],
  ['Synthesis Matrix', 'Synthesis Matrix', /Matrix/],
  ['Configuration', 'Configuration', /Configuration/],
  ['Submission Desk', 'Submission Desk', /Submission/],
  ['Open Discovery', 'Open Discovery', /Discovery/],
  ['InCite', 'Open Qiqqa InCite Citation Manager', /InCite/],
  ['BibTeX Sniffer', 'Open Qiqqa BibTeX Sniffer Wizard', /Sniffer/],
];

// Markup that was escaped by mistake shows up as visible tags or entities.
async function visibleMarkup(page: Page): Promise<string> {
  return page.evaluate(() => {
    const text = (document.querySelector('#dtl-root') as HTMLElement | null)?.innerText ?? '';
    return text.match(/<\/?(?:div|span|svg|path|rect|circle|line|text|g|li|ul|td|tr|th|button|strong|em|p|br|h[1-6])(?=[\s>/])|&(?:lt|gt|amp|quot|#\d+);/)?.[0] ?? '';
  });
}

test('every suite renders accessibly at this persona viewport', async ({ page, pageErrors }) => {
  await boot(page);
  const problems: string[] = [];
  for (const [label, query, tabText] of SURFACES) {
    await runPaletteAction(page, query);
    await page.waitForTimeout(400);
    const activeTitles = (await page.locator('.dtl-tab.active').allTextContents()).join(' | ');
    if (!tabText.test(activeTitles)) problems.push(`${label}: palette opened "${activeTitles}" instead`);
    const r = await audit(page);
    problems.push(...accessibilityProblems(r, label));
    const leaked = await visibleMarkup(page);
    if (leaked) problems.push(`${label}: escaped markup is visible as text ("${leaked}")`);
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
      problems.push(...accessibilityProblems(rb, `${label} (scrolled)`).filter((p) => !/status bar|scrolls horizontally/.test(p)));
      await page.evaluate(() => {
        for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-audit-scroll-top]'))) {
          el.scrollTop = Number(el.dataset.auditScrollTop);
          delete el.dataset.auditScrollTop;
        }
      });
    }
    if (process.env.AUDIT_REPORT) console.log('AUDIT', label, JSON.stringify({ ph: r.placeholderOnly, phc: r.placeholderOnlyCount, aaa: r.aaa, fails: r.failSamples, nodes: r.nodeOverlaps, hclip: r.hiddenClips, small: r.smallSvgText, svg: r.svgOverlaps, text: r.textOverlaps, trunc: r.silentTruncation, tc: r.silentTruncationCount, unnamed: r.unnamedControls, uc: r.unnamedCount, tgt: r.smallTargets, wrap: r.wrappedButtons, roles: r.badRoles, dup: r.dupIds, refs: r.brokenRefs, alt: r.imgNoAlt }));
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
    expect(await visibleMarkup(page), `Home · ${themeId}: escaped markup is visible as text`).toBe('');
    await runPaletteAction(page, 'Open Active Research Library');
    expectAccessible(await audit(page), `Library · ${themeId}`);
  }
  expect(pageErrors).toEqual([]);
});
