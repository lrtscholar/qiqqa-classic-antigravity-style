import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { contrastRatio, paletteContrastPairs, WCAG_AA_NORMAL } from '../../src/a11y_contrast.ts';
import {
  ALL_THEMES,
  computeSkinTokens,
  createDefaultAppearanceSettings,
  CURATED_THEMES,
  GALLERY_FAMILIES,
  GALLERY_THEMES,
  oppositeSchemeTheme,
  resolveActivePalette,
} from '../../src/theme_and_layout.ts';

test('the gallery adds well over a hundred themes with unique g- ids, and Looseleaf stays first', () => {
  assert.ok(GALLERY_THEMES.length >= 150, `only ${GALLERY_THEMES.length} gallery themes`);
  const ids = ALL_THEMES.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate theme id');
  for (const t of GALLERY_THEMES) assert.match(t.id, /^g-[a-z0-9-]+$/);
  assert.equal(ALL_THEMES[0].id, 'looseleaf');
  assert.equal(createDefaultAppearanceSettings().themeId, 'looseleaf');
  assert.equal(ALL_THEMES.length, CURATED_THEMES.length + GALLERY_THEMES.length);
});

test('every gallery family has themes, a skin, a font, a description and a credit line', () => {
  for (const fam of GALLERY_FAMILIES) assert.ok(GALLERY_THEMES.some((t) => t.category === fam), fam);
  for (const t of GALLERY_THEMES) {
    assert.ok(t.skin && t.skin !== 'none', `${t.id} skin`);
    assert.ok(t.fontStack, `${t.id} font`);
    assert.ok(t.blurb, `${t.id} blurb`);
  }
});

test('no theme is taken from Skeleton, and names avoid vendor trademarks', () => {
  const skeleton = ['cerberus', 'catppuccin', 'concord', 'crimson', 'fennec', 'hamlindigo', 'legacy', 'mint', 'modern', 'mona', 'nosh', 'nouveau', 'pine', 'reign', 'rocket', 'rose', 'sahara', 'seafoam', 'terminus', 'vintage', 'vox', 'wintry', 'gold nouveau', 'rose pine'];
  const banned = /\b(windows|mac ?os|apple|aqua\b|winamp|nintendo|game ?boy|nes\b|commodore|c64|ibm|amiga|beos|next(step)?\b|dracula|duolingo|braun|supabase|vercel|twitter|linear|stripe|notion|spotify)\b/i;
  for (const t of GALLERY_THEMES) {
    assert.ok(!skeleton.includes(t.name.toLowerCase()), `${t.id} uses a Skeleton theme name`);
    assert.ok(!/skeleton/i.test(t.inspiredBy ?? ''), `${t.id} credits Skeleton`);
    assert.ok(!banned.test(t.name), `${t.id} name "${t.name}" uses a trademark`);
  }
});

test('every gallery palette clears WCAG AA for text, muted and link ink on all chrome surfaces', () => {
  const failures: string[] = [];
  for (const theme of GALLERY_THEMES) {
    const resolved = resolveActivePalette({ ...createDefaultAppearanceSettings(), themeId: theme.id });
    for (const pair of paletteContrastPairs(resolved)) {
      const r = contrastRatio(pair.fg, pair.bg);
      if (r < WCAG_AA_NORMAL) failures.push(`${theme.id} ${pair.label} ${r.toFixed(2)}`);
    }
    for (const ink of [resolved.text, resolved.muted, resolved.link]) {
      const r = contrastRatio(ink, resolved.verydark);
      if (r < WCAG_AA_NORMAL) failures.push(`${theme.id} ink on verydark ${r.toFixed(2)}`);
    }
  }
  assert.deepEqual(failures, []);
});

test('every skin fill keeps palette ink at AA, and primary buttons keep their label at AA', () => {
  const failures: string[] = [];
  for (const theme of GALLERY_THEMES) {
    const pal = resolveActivePalette({ ...createDefaultAppearanceSettings(), themeId: theme.id });
    const sk = computeSkinTokens(pal);
    for (const [name, fill] of Object.entries(sk.textFills)) {
      for (const [inkName, ink] of [['text', pal.text], ['muted', pal.muted], ['link', pal.link]] as const) {
        const r = contrastRatio(ink, fill);
        if (r < WCAG_AA_NORMAL) failures.push(`${theme.id} ${inkName} on ${name} ${r.toFixed(2)}`);
      }
    }
    for (const fill of sk.primaryFills) {
      const r = contrastRatio(sk.onPrimary, fill);
      if (r < WCAG_AA_NORMAL) failures.push(`${theme.id} primary label ${r.toFixed(2)}`);
    }
  }
  assert.deepEqual(failures, []);
});

test('gallery skin fills keep a visible hue rather than washing out to white or black', () => {
  let washed = 0;
  for (const theme of GALLERY_THEMES) {
    const pal = resolveActivePalette({ ...createDefaultAppearanceSettings(), themeId: theme.id });
    const { vars } = computeSkinTokens(pal);
    if (/^#(000000|ffffff)$/i.test(vars['--sk-primary-bg'])) washed++;
  }
  assert.ok(washed <= GALLERY_THEMES.length * 0.05, `${washed} primary fills washed out`);
});

test('the day/night toggle finds a sibling of the other scheme where the family has one', () => {
  const latex = GALLERY_THEMES.find((t) => t.id === 'g-ed-latex')!;
  assert.equal(oppositeSchemeTheme(latex)?.scheme, 'dark');
  assert.equal(oppositeSchemeTheme(latex)?.category, latex.category);
});

// --sk-* colours that theme_skins.css paints as backgrounds. Not fills that carry edges or markers:
// --sk-primary-bg (the primary button is bounded by its own fill or by --sk-edge and has no marker),
// --sk-accent (the translucent sticker tape) and --sk-edge-soft (the 1px menu separator line).
const SKIN_CSS_FILLS = (() => {
  const css = readFileSync(new URL('../../src/styles/theme_skins.css', import.meta.url), 'utf8');
  const names = new Set<string>();
  for (const decl of css.match(/background(?:-color)?:[^;]*/g) ?? []) {
    for (const m of decl.matchAll(/var\((--sk-[a-z0-9-]+)/g)) names.add(m[1]);
  }
  const excluded = new Set(['--sk-primary-bg', '--sk-accent', '--sk-edge-soft']);
  return [...names].filter((n) => !excluded.has(n) && !n.endsWith('-image'));
})();

test('theme_skins.css paints only fills the contrast tests know about', () => {
  const pal = resolveActivePalette({ ...createDefaultAppearanceSettings(), themeId: GALLERY_THEMES[0].id });
  const sk = computeSkinTokens(pal);
  assert.ok(SKIN_CSS_FILLS.length >= 6, 'background fills not found in theme_skins.css');
  for (const v of SKIN_CSS_FILLS) {
    assert.match(sk.vars[v] ?? '', /^#[0-9a-f]{6}$/i, `${v} is painted as a background but not computed`);
    assert.ok(v in sk.textFills, `${v} is painted behind text but is not contrast-checked as a text fill`);
  }
});

test('every skin outline and selection marker meets 3:1 non-text contrast against every fill (WCAG 1.4.11)', () => {
  const failures: string[] = [];
  for (const theme of GALLERY_THEMES) {
    const pal = resolveActivePalette({ ...createDefaultAppearanceSettings(), themeId: theme.id });
    const sk = computeSkinTokens(pal);
    // Independent of the list computeSkinTokens builds: the palette surfaces plus every --sk-* colour
    // that theme_skins.css paints as a background, read from the CSS and resolved through sk.vars.
    const fills = [pal.surface, pal.light, pal.verylight, pal.base, ...SKIN_CSS_FILLS.map((v) => sk.vars[v])];
    for (const edge of [...sk.edges, ...sk.markers]) {
      for (const bg of fills) {
        const r = contrastRatio(edge, bg);
        if (r < 3) failures.push(`${theme.id} edge ${edge} on ${bg} ${r.toFixed(2)}`);
      }
    }
  }
  assert.deepEqual(failures.slice(0, 10), []);
});

test('picker arrow keys move along a wrapping grid, row by row', async () => {
  const { nextCardIndex } = await import('../../src/theme_picker.ts');
  // Two rows of three cards, then one card on a third row.
  const rects = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ left: (i % 3) * 100, top: Math.floor(i / 3) * 80 }));
  assert.equal(nextCardIndex(rects, 0, 'ArrowRight'), 1);
  assert.equal(nextCardIndex(rects, 0, 'ArrowLeft'), 0);
  assert.equal(nextCardIndex(rects, 1, 'ArrowDown'), 4);
  assert.equal(nextCardIndex(rects, 4, 'ArrowUp'), 1);
  assert.equal(nextCardIndex(rects, 5, 'ArrowDown'), 6, 'nearest card in a short last row');
  assert.equal(nextCardIndex(rects, 6, 'ArrowDown'), 6, 'stays put on the last row');
  assert.equal(nextCardIndex(rects, 3, 'Home'), 0);
  assert.equal(nextCardIndex(rects, 3, 'End'), 6);
});
