import { accessibilityProblems, audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';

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
  ['InCite', 'Open Qiqqa InCite Citation Manager', /InCite/],
  ['BibTeX Sniffer', 'Open Qiqqa BibTeX Sniffer Wizard', /Sniffer/],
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
    problems.push(...accessibilityProblems(r, label));
    // Markup that was escaped by mistake shows up as visible tags or entities.
    const leaked = await page.evaluate(() => {
      const text = (document.querySelector('#dtl-root') as HTMLElement | null)?.innerText ?? '';
      return text.match(/<\/?(?:div|span|svg|path|rect|circle|line|text|g|li|ul|td|tr|th|button|strong|em|p|br|h[1-6])(?=[\s>/])|&(?:lt|gt|amp|quot|#\d+);/)?.[0] ?? '';
    });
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

// One gallery theme per component skin (light and dark), so every skin's fills, stripes and patterns are audited.
const GALLERY_SKIN_SAMPLES = [
  'g-st-cream', 'g-st-blueprint', 'g-hd-paper-sketch', 'g-hd-chalkboard', 'g-hd-sticker', 'g-ed-latex', 'g-ed-zine',
  'g-dg-swiss', 'g-dg-vantage', 'g-ed-water-dark', 'g-dg-quest', 'g-dg-vinyl', 'g-nb-yellow', 'g-gd-riso',
  'g-td-clay-dough', 'g-td-soft-sculpt', 'g-td-neu-night', 'g-td-papercut', 'g-rd-aero', 'g-td-gel', 'g-rd-media',
  'g-rd-95', 'g-rd-workbench', 'g-rd-luna', 'g-rd-onebit', 'g-rt-phosphor', 'g-rt-console', 'g-rt-pixelquest',
  'g-sf-hud-cyan', 'g-sf-cyber-yellow',
];

test('gallery themes pass contrast on Home and Library for every component skin', async ({ page, pageErrors }) => {
  test.setTimeout(240_000);
  await boot(page);
  for (const themeId of GALLERY_SKIN_SAMPLES) {
    await page.evaluate((t) => {
      const cur = JSON.parse(localStorage.getItem('folio_appearance_v7') || '{}');
      localStorage.setItem('folio_appearance_v7', JSON.stringify({ ...cur, themeId: t }));
    }, themeId);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-q-theme', themeId);
    await page.waitForTimeout(300);
    expectAccessible(await audit(page), `Home · ${themeId}`);
    await runPaletteAction(page, 'Open Active Research Library');
    expectAccessible(await audit(page), `Library · ${themeId}`);
  }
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
